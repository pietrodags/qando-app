import { Component, ViewEncapsulation, forwardRef, signal } from '@angular/core';
import { type DateRange, type DateSelection, NO_DATES } from '../create/date-selection';
import { WizardDates } from '../create/wizard-dates';
import { type Actor, Demo, type Slide } from './demo-card';
import { dayOf, demoMonth } from './demo-days';
import type { Spot } from './hand';
import { Take } from './take';

// Off the middle of what it presses, for its number or sign to show.
const ON_DAY: Spot = { x: 0.64, y: 0.72 };
const ON_SAVE: Spot = { x: 0.72, y: 0.78 };
const ON_SWITCH: Spot = { x: 0.5, y: 0.78 };

@Component({
  selector: 'app-dates-demo',
  imports: [Take, WizardDates],
  // Its styles take out parts of the step, and draw what the hand is over as under a mouse.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'dates-demo', '[class.offering]': 'offering()' },
  styleUrl: './dates-demo.scss',
  template: `<app-wizard-dates
      *appTake="take()"
      [backArrow]="false"
      [(selection)]="selection"
      [(month)]="month"
      [(phrase)]="phrase"
    />
    <div class="to-come"></div>`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => DatesDemo) }],
})
export class DatesDemo extends Demo {
  protected readonly take = signal<number>(0);
  protected readonly month = signal<string>(demoMonth());
  protected readonly selection = signal<DateSelection>(NO_DATES);
  protected readonly phrase = signal<string>('');
  /** The "+" of the range shows, as with a mouse over it. */
  protected readonly offering = signal<boolean>(false);

  override readonly slides = [
    this.slide('asks', () => this.alone()),
    this.slide('range', () => ({ ...this.alone(), ranges: [this.days(1, 1, 4)] }), true),
    this.slide('overlap', () => this.overlapped()),
    this.slide('hours', () => ({ ...this.overlapped(), timed: true })),
  ];

  override reset(): void {
    this.startFrom(() => NO_DATES);
  }

  override rest(): void {
    this.startFrom(() => ({ ...NO_DATES, ranges: [this.days(0, 3, 5)] }));
  }

  override async play(actor: Actor): Promise<void> {
    await actor.click(this.day(0, 2), ON_DAY);
    await actor.wait(140);
    await actor.click(this.day(0, 4), ON_DAY, 420);
    await actor.wait(160);
    await actor.say('range');
    await actor.drag(this.day(1, 1), this.day(1, 4), 900, ON_DAY);
    await actor.say('overlap');
    await this.save(actor);
    await actor.wait(200);
    await actor.drag(this.day(1, 3), this.day(1, 6), 780, ON_DAY);
    await actor.wait(200);
    await actor.say('hours');
    await actor.click(this.part('app-switch .track'), ON_SWITCH);
    await actor.wait(500);
  }

  private alone(): DateSelection {
    return { ...NO_DATES, singles: [this.dateOf(0, 2), this.dateOf(0, 4)] };
  }

  private overlapped(): DateSelection {
    return { ...this.alone(), ranges: [this.days(1, 3, 6)], saved: [this.days(1, 1, 4)] };
  }

  private slide(phrase: string, selection: () => DateSelection, offering = false): Slide {
    return {
      phrase,
      show: () => {
        this.startFrom(selection);
        this.offering.set(offering);
      },
    };
  }

  private startFrom(selection: () => DateSelection): void {
    this.offering.set(false);
    this.month.set(demoMonth());
    this.selection.set(selection());
    this.take.update((take) => take + 1);
  }

  private async save(actor: Actor): Promise<void> {
    // Again if the visitor, who has pressed the page meanwhile, has taken the "+" away.
    while (this.find('.save') !== null) {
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
  }

  private day(week: number, weekday: number): Element {
    return this.part(`[data-date="${this.dateOf(week, weekday)}"]`);
  }

  private days(week: number, from: number, to: number): DateRange {
    return { start: this.dateOf(week, from), end: this.dateOf(week, to) };
  }

  private dateOf(week: number, weekday: number): string {
    return dayOf(this.month(), week, weekday);
  }
}
