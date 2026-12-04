import { Component, inject, input, linkedSignal, type Signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ResultsOption } from '@qando/contracts';
import { NameList } from './name-list';
import { OptionLabels } from './option-labels';

const ANSWERS = ['preferred', 'available', 'unavailable'] as const;

type Answer = (typeof ANSWERS)[number];

interface Charted {
  readonly winners: readonly ResultsOption[];
  readonly alternatives: readonly ResultsOption[];
}

interface Bar {
  readonly result: ResultsOption;
  readonly firstAlternative: boolean;
  /** The answers this bar shows since the last change and not before it: they grow in. */
  readonly entering: ReadonlySet<Answer>;
}

@Component({
  selector: 'app-results-chart',
  imports: [NameList, TranslocoPipe],
  styleUrl: './results-chart.scss',
  templateUrl: './results-chart.html',
})
export class ResultsChart {
  readonly winners = input.required<readonly ResultsOption[]>();
  readonly alternatives = input.required<readonly ResultsOption[]>();
  readonly voters = input.required<number>();

  protected readonly labels = inject(OptionLabels);
  protected readonly answers = ANSWERS;
  /**
   * One list, so a date that moves between winners and alternatives keeps its bar and its open
   * list.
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

  protected share(count: number): string {
    return String(count / this.voters());
  }
}
