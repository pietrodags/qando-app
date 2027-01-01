import { Component, inject, input, linkedSignal, type Signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ResultsOption } from '@qando/contracts/results';
import { ComeAndGo, Reorder } from '../../shared/ui/motion';
import { NameList } from './name-list';
import { OptionLabels } from './option-labels';

const ANSWERS = ['preferred', 'available', 'unavailable'] as const;

type Answer = (typeof ANSWERS)[number];

interface Charted {
  readonly winners: readonly ResultsOption[];
  readonly alternatives: readonly ResultsOption[];
}

interface Bar {
  readonly kind: 'bar';
  readonly key: string;
  readonly result: ResultsOption;
  readonly entering: ReadonlySet<Answer>;
}

interface AlternativesTitle {
  readonly kind: 'alternatives';
  readonly key: 'alternatives';
  readonly count: number;
}

type Row = Bar | AlternativesTitle;

@Component({
  selector: 'app-results-chart',
  imports: [ComeAndGo, NameList, Reorder, TranslocoPipe],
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
   * list; the alternatives' title in it, to come and go as a bar does.
   */
  // Typed on the property, so the template reads this type whatever its initializer infers.
  protected readonly rows: Signal<readonly Row[]> = linkedSignal<Charted, readonly Row[]>({
    source: () => ({ winners: this.winners(), alternatives: this.alternatives() }),
    computation: ({ winners, alternatives }, previous) => {
      const before = new Map(
        previous?.value.flatMap((row) =>
          row.kind === 'bar' ? [[row.key, row.result] as const] : [],
        ),
      );
      const bar = (result: ResultsOption): Bar => {
        const was = before.get(result.option.id);
        const entering = ANSWERS.filter(
          (answer) => previous !== undefined && result[answer] > 0 && !(was?.[answer] ?? 0),
        );
        return { kind: 'bar', key: result.option.id, result, entering: new Set(entering) };
      };
      const title: AlternativesTitle[] =
        alternatives.length > 0
          ? [{ kind: 'alternatives', key: 'alternatives', count: alternatives.length }]
          : [];
      return [...winners.map(bar), ...title, ...alternatives.map(bar)];
    },
  });

  protected share(count: number): string {
    return String(count / this.voters());
  }
}
