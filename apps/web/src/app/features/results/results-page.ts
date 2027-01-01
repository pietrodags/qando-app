import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { type Results, type ResultsOption, resultsEndpoint } from '@qando/contracts/results';
import { apiError } from '../../core/api/api-resource';
import { liveApiResource } from '../../core/api/live-api-resource';
import { Arrival } from '../../shared/ui/arrival';
import { BackLink, backTrail } from '../../shared/ui/back-link';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { ComeAndGo, Grow, Swap, Unfold } from '../../shared/ui/motion';
import { NotFoundCard } from '../../shared/ui/not-found-card';
import { ShareLinks } from '../../shared/ui/share-links';
import { zoneCity } from '../vote/display';
import { VoteEnded } from '../vote/vote-ended';
import { NameList } from './name-list';
import { OptionLabels } from './option-labels';
import { ResultsChart } from './results-chart';

const SENTENCES: Record<Results['outcome'], string> = {
  'no-votes': 'results.sentence.noVotes',
  'nobody-can-attend': 'results.sentence.nobodyCanAttend',
  one: 'results.sentence.one',
  two: 'results.sentence.two',
  three: 'results.sentence.three',
  several: 'results.sentence.several',
  all: 'results.sentence.all',
};

const READ_AGAIN_EVERY_MS = 5_000;

interface WinnerList {
  readonly id: string;
  readonly names: NonNullable<ResultsOption['names']>;
}

interface Listed {
  readonly winners: readonly ResultsOption[];
  readonly zone: string | null;
  /** Tracked by its date: an open list closes when another date wins. */
  readonly names: WinnerList | null;
  readonly tieHint: boolean;
}

interface Charted {
  readonly winners: readonly ResultsOption[];
  readonly alternatives: readonly ResultsOption[];
  readonly voters: number;
}

interface Counter {
  readonly label: string;
  readonly count: number;
}

@Component({
  selector: 'app-results-page',
  imports: [
    Arrival,
    BackLink,
    ComeAndGo,
    ErrorState,
    Grow,
    LoadingState,
    NameList,
    NotFoundCard,
    ResultsChart,
    ShareLinks,
    Swap,
    TranslocoPipe,
    Unfold,
    VoteEnded,
  ],
  styleUrl: './results-page.scss',
  templateUrl: './results-page.html',
})
export class ResultsPage {
  /** The route's parameter of this name. */
  readonly resultsId = input.required<string>();
  protected readonly trail = backTrail();

  private readonly transloco = inject(TranslocoService);
  protected readonly labels = inject(OptionLabels);

  protected readonly paused = signal(false);
  protected readonly results = liveApiResource(
    resultsEndpoint,
    () => ({ resultsId: this.resultsId() }),
    { everyMs: READ_AGAIN_EVERY_MS, paused: this.paused },
  );
  private readonly updates = linkedSignal<Results | undefined, number>({
    source: () => (this.results.hasValue() ? this.results.value() : undefined),
    computation: (shown, previous) =>
      shown !== undefined && previous?.source !== undefined ? previous.value + 1 : 0,
  });
  /** A list of one, for the template's `@for` to draw a new line at each change. */
  protected readonly said = computed<readonly number[]>(() => {
    const count = this.updates();
    return count > 0 ? [count] : [];
  });

  /**
   * Also a malformed link (400) and the event's participation link (403), which opens no results.
   */
  protected readonly notFound = computed<boolean>(() => {
    const status = apiError(resultsEndpoint, this.results.error())?.status;
    return status === 404 || status === 400 || status === 403;
  });
  protected readonly cancelledTitle = computed<string | null>(() => {
    const error = apiError(resultsEndpoint, this.results.error());
    return error?.status === 410 ? error.body.error.title : null;
  });

  protected readonly sentence = computed<string>(() => {
    if (!this.results.hasValue()) return '';
    const { outcome, winners, confirmedOption } = this.results.value();
    if (outcome !== 'one') return SENTENCES[outcome];
    // Once a date is confirmed, the winner is only the most voted: the decision is above it.
    const plural = winners[0]?.option.dates.kind === 'range' ? 'Group' : '';
    const voted = confirmedOption === null ? '' : 'MostVoted';
    return `results.sentence.one${plural}${voted}`;
  });
  /**
   * All the winners' part draws, in one value: kept as the part folds, it folds as it was drawn.
   */
  protected readonly listed = computed<Listed | null>(() => {
    if (!this.results.hasValue()) return null;
    const { winnersListed, winners } = this.results.value();
    if (!winnersListed) return null;
    const [winner] = winners;
    return {
      winners,
      zone: this.zone(),
      names:
        winners.length === 1 && winner?.names !== undefined
          ? { id: winner.option.id, names: winner.names }
          : null,
      tieHint: winners.length > 1 && winners.some(({ names }) => names !== undefined),
    };
  });
  /**
   * The times are the event's, never converted: their zone is named when a date the page names in
   * full (a listed winner, the confirmed one) has one.
   */
  protected readonly zone = computed<string | null>(() => {
    if (!this.results.hasValue()) return null;
    const { timeZone, winnersListed, winners, confirmedOption } = this.results.value();
    const named = [...(winnersListed ? winners.map(({ option }) => option) : []), confirmedOption];
    return named.some((option) => option !== null && option.time !== null)
      ? zoneCity(timeZone)
      : null;
  });
  protected readonly counters = computed<readonly Counter[]>(() => {
    if (!this.results.hasValue()) return [];
    const { voters, attending, notAttending } = this.results.value();
    return [
      { label: 'results.voters', count: voters },
      { label: 'results.attending', count: attending },
      { label: 'results.notAttending', count: notAttending },
    ];
  });
  /** In one value: kept as the chart folds, it folds as it was drawn. */
  protected readonly chart = computed<Charted | null>(() => {
    if (!this.results.hasValue()) return null;
    const { outcome, winners, alternatives, voters } = this.results.value();
    return outcome === 'no-votes' || outcome === 'nobody-can-attend'
      ? null
      : { winners, alternatives, voters };
  });

  /** The results link itself, without anything the address may carry after it. */
  protected readonly shareUrl = computed<string>(
    () => `${location.origin}/results/${this.resultsId()}`,
  );
  protected readonly shareText = computed<string>(() => {
    if (!this.results.hasValue()) return '';
    const { title, outcome, winners, confirmedOption } = this.results.value();
    const decided = confirmedOption ?? (outcome === 'one' ? winners[0]?.option : undefined);
    return decided === undefined
      ? this.transloco.translate('results.shareText.default', { title })
      : this.transloco.translate('results.shareText.decided', {
          title,
          date: this.labels.plain(decided),
        });
  });
}
