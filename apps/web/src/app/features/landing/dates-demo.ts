import {
  Component,
  ElementRef,
  ViewEncapsulation,
  forwardRef,
  inject,
  signal,
} from '@angular/core';
import { type DateSelection, NO_DATES } from '../create/date-selection';
import { WizardDates } from '../create/wizard-dates';
import { type Actor, Demo } from './demo-card';
import { dayOf, demoMonth } from './demo-days';
import type { Spot } from './hand';
import { Take } from './take';

// Off the middle of what it presses, for its number or sign to show.
const ON_DAY: Spot = { x: 0.64, y: 0.72 };
const ON_SAVE: Spot = { x: 0.72, y: 0.78 };
const ON_SWITCH: Spot = { x: 0.5, y: 0.78 };

/** The wizard's step of the days: some days pressed, two ranges dragged over each other. */
@Component({
  selector: 'app-dates-demo',
  imports: [Take, WizardDates],
  // Its styles take out parts of the step, and draw what the hand is over as under a mouse.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'dates-demo' },
  styleUrl: './dates-demo.scss',
  template: `<app-wizard-dates
    *appTake="take()"
    [backArrow]="false"
    [(selection)]="selection"
    [(month)]="month"
    [(phrase)]="phrase"
  />`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => DatesDemo) }],
})
export class DatesDemo extends Demo {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly take = signal<number>(0);
  protected readonly month = signal<string>(demoMonth());
  protected readonly selection = signal<DateSelection>(NO_DATES);
  protected readonly phrase = signal<string>('');

  override reset(): void {
    this.startFrom(NO_DATES);
  }

  override rest(): void {
    const range = { start: this.dateOf(0, 3), end: this.dateOf(0, 5) };
    this.startFrom({ ...NO_DATES, ranges: [range] });
  }

  override async play(actor: Actor): Promise<void> {
    await actor.click(this.day(0, 2), ON_DAY);
    await actor.wait(140);
    await actor.click(this.day(0, 4), ON_DAY, 420);
    await actor.wait(160);
    await actor.drag(this.day(1, 1), this.day(1, 4), 900, ON_DAY);
    await this.save(actor);
    await actor.wait(200);
    await actor.drag(this.day(1, 3), this.day(1, 6), 780, ON_DAY);
    await actor.wait(200);
    await actor.click(this.part('app-switch .track'), ON_SWITCH);
    await actor.wait(500);
  }

  private startFrom(selection: DateSelection): void {
    this.month.set(demoMonth());
    this.selection.set(selection);
    this.take.update((take) => take + 1);
  }

  private async save(actor: Actor): Promise<void> {
    if (actor.touch) {
      await actor.click(this.part('.adder'));
      await actor.wait(260);
    } else {
      // No "+" under a mouse still on the day where it let the range go.
      await actor.moveTo(this.day(1, 3), { ...ON_DAY, x: 0.74 }, 280);
      await actor.wait(160);
    }
    await actor.click(this.part('.save'), ON_SAVE, 320);
  }

  private day(week: number, weekday: number): Element {
    return this.part(`[data-date="${this.dateOf(week, weekday)}"]`);
  }

  private dateOf(week: number, weekday: number): string {
    return dayOf(this.month(), week, weekday);
  }

  private part(selector: string): Element {
    const part = this.host.querySelector(selector);
    if (part === null) throw new Error(`The demo of the days has no ${selector}`);
    return part;
  }
}
