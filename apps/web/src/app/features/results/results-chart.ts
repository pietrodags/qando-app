import { Component, inject, input, linkedSignal, type Signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ResultsOption } from '@qando/contracts';
import { NameList } from './name-list';
import { OptionLabels } from './option-labels';

/** The three answers, in the order the bars draw them. */
const ANSWERS = ['preferred', 'available', 'unavailable'] as const;

type Answer = (typeof ANSWERS)[number];

/** The bars' results as the page gives them. */
interface Charted {
  readonly winners: readonly ResultsOption[];
  readonly alternatives: readonly ResultsOption[];
}

/** One bar of the chart, whether the alternatives' heading goes over it, and its new answers. */
interface Bar {
  readonly result: ResultsOption;
  readonly firstAlternative: boolean;
  /** The answers this bar shows since the last change and not before it: they grow in. */
  readonly entering: ReadonlySet<Answer>;
}

/**
 * The chart of the results: a legend of the three answers, then one bar per winner and, under
 * their own heading, one per alternative. Each bar counts who preferred, could and could not come,
 * each answer as wide as its share of the voters; an answer nobody gave is left out. Options
 * with names (named events) offer their list under the bar. Each bar is its date's: as the
 * results change on screen, a date keeps its bar and its open list wherever it moves, and an
 * answer its bar shows for the first time grows in (none as the chart is first drawn).
 */
@Component({
  selector: 'app-results-chart',
  imports: [NameList, TranslocoPipe],
  styleUrl: './results-chart.scss',
  templateUrl: './results-chart.html',
})
export class ResultsChart {
  readonly winners = input.required<readonly ResultsOption[]>();
  readonly alternatives = input.required<readonly ResultsOption[]>();
  /** Everyone who voted: the full width of a bar. */
  readonly voters = input.required<number>();

  protected readonly labels = inject(OptionLabels);
  protected readonly answers = ANSWERS;
  /**
   * The winners' bars, then the alternatives', in one list so a date moving between them keeps
   * its bar; each with the answers it shows since the last change, against the bars before it.
   */
  // Typed on the property, so the template reads this type whatever its initializer infers.
  protected readonly bars: Signal<readonly Bar[]> = linkedSignal<Charted, readonly Bar[]>({
    source: () => ({ winners: this.winners(), alternatives: this.alternatives() }),
    computation: ({ winners, alternatives }, previous) => {
      const before = new Map(previous?.value.map(({ result }) => [result.option.id, result]));
      const bar = (result: ResultsOption, firstAlternative: boolean): Bar => {
        const was = before.get(result.option.id);
        const entering = ANSWERS.filter(
          (answer) => previous !== undefined && result[answer] > 0 && !(was?.[answer] ?? 0),
        );
        return { result, firstAlternative, entering: new Set(entering) };
      };
      return [
        ...winners.map((result) => bar(result, false)),
        ...alternatives.map((result, index) => bar(result, index === 0)),
      ];
    },
  });

  /** "0.25": the share of the voters who gave a count, of the bar's full width. */
  protected share(count: number): string {
    return String(count / this.voters());
  }
}
