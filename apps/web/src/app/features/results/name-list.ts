import { Component, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ResultsOption } from '@qando/contracts';
import { Unfold } from '../../shared/ui/motion';

let nextListId = 0;

@Component({
  selector: 'app-name-list',
  imports: [TranslocoPipe, Unfold],
  styleUrl: './name-list.scss',
  host: { '[class]': 'look()' },
  templateUrl: './name-list.html',
})
export class NameList {
  readonly names = input.required<NonNullable<ResultsOption['names']>>();
  readonly look = input<'winner' | 'option'>('option');

  protected readonly open = signal(false);
  protected readonly listId = `results-names-${String((nextListId += 1))}`;
}
