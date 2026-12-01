import { Component, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ResultsOption } from '@qando/contracts';
import { NameList } from './name-list';
import { OptionLabels } from './option-labels';

/** The three answers, in the order the bars draw them. */
const ANSWERS = ['preferred', 'available', 'unavailable'] as const;

/** One bar of the chart, and whether the alternatives' heading goes over it. */
interface Bar {
  readonly result: ResultsOption;
  readonly firstAlternative: boolean;
}

/**
 * The chart of the results: a legend of the three answers, then one bar per winner and, under
 * their own heading, one per alternative. Each bar counts who preferred, could and could not come,
 * each answer as wide as its share of the voters; an answer nobody gave is left out. Options
 * with names (named events) offer their list under the bar. Each bar is its date's: as the
 * results change on screen, a date keeps its bar and its open list wherever it moves.
 */
@Component({
  selector: 'app-results-chart',
  imports: [NameList, TranslocoPipe],
  host: { '[class.drawn]': 'drawn()' },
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
  /** Drawn once: from then on, an answer given for the first time grows into its bar. */
  protected readonly drawn = signal(false);
  /** The winners' bars, then the alternatives', in one list so a date moving between them keeps its bar. */
  protected readonly bars = computed<readonly Bar[]>(() => [
    ...this.winners().map((result) => ({ result, firstAlternative: false })),
    ...this.alternatives().map((result, index) => ({ result, firstAlternative: index === 0 })),
  ]);

  constructor() {
    afterNextRender(() => {
      this.drawn.set(true);
    });
  }

  /** "0.25": the share of the voters who gave a count, of the bar's full width. */
  protected share(count: number): string {
    return String(count / this.voters());
  }
}
