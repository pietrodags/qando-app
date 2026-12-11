import {
  Component,
  ElementRef,
  Injector,
  type Signal,
  type WritableSignal,
  afterNextRender,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { DateSelection } from './date-selection';
import { PlusButton } from './plus-button';

/**
 * Goes in the step that holds the `HourColumn`s: their "+" (`.save`) are looked for in the element
 * the row is in.
 */
@Component({
  selector: 'app-save-offer',
  imports: [PlusButton, TranslocoPipe],
  styleUrl: './save-offer.scss',
  host: {
    class: 'tools',
    '(document:keydown.escape)': 'letGo()',
    '(document:click)': 'clicked($event)',
  },
  template: `
    <div class="middle"><ng-content /></div>
    @if (savable()) {
      <app-plus-button
        [label]="'create.times.showSave' | transloco"
        [pressed]="adding()"
        (toggled)="toggle()"
      />
    }
  `,
})
export class SaveOffer {
  /**
   * The step gives the signal itself, read at each change: a press that changes the times on its
   * way down (the end of an edit) has changed them before the button hears it, and the "+" it asks
   * for stay. Not required: the step asks whether the "+" are shown before it has given it.
   */
  readonly times = input<Signal<DateSelection>>();
  /** Some day on screen has a marked time: there is a "+" to show. */
  readonly savable = input.required<boolean>();

  private readonly adding: WritableSignal<boolean> = linkedSignal<
    DateSelection | undefined,
    boolean
  >({
    source: () => this.times()?.(),
    computation: () => false,
  });
  /** The "+" of every marked time on screen are shown. */
  readonly shown: Signal<boolean> = this.adding.asReadonly();

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected toggle(): void {
    if (this.adding()) {
      this.letGo();
      return;
    }
    this.adding.set(true);
    this.focusOnceDrawn('.save.offered');
  }

  protected letGo(): void {
    if (!this.adding()) return;
    this.adding.set(false);
    this.focusOnceDrawn('app-plus-button button');
  }

  protected clicked(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest('.save, app-plus-button')) this.adding.set(false);
  }

  private focusOnceDrawn(selector: string): void {
    afterNextRender(
      () => {
        this.host.parentElement?.querySelector<HTMLElement>(selector)?.focus();
      },
      { injector: this.injector },
    );
  }
}
