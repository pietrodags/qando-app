import { Component, ViewEncapsulation, forwardRef, linkedSignal, signal } from '@angular/core';
import { columnsOnScreen } from '../create/column-strip';
import { type DateSelection, NO_DATES } from '../create/date-selection';
import type { DayTimes } from '../create/day-times';
import { WizardTimes } from '../create/wizard-times';
import { type Actor, Demo } from './demo-card';
import { dayOf, demoMonth } from './demo-days';
import type { Spot } from './hand';
import { Take } from './take';

const MIDDLE: Spot = { x: 0.5, y: 0.5 };
const ON_PILL: Spot = { x: 0.4, y: 0.5 };

const MS_PER_HOUR = 260;
// In columns.
const SLIDE = 0.7;

/** Each one's week in the month and day in the week, as `dayOf` takes them. */
const DAYS = [
  [0, 2],
  [0, 4],
  [2, 2],
  [2, 4],
] as const;

const AT_TEN: DayTimes = { marked: [{ kind: 'single', at: '10:00' }], saved: [] };

/**
 * The wizard's step of the hours, with four days: hours pressed, ranges dragged over each other,
 * and times moved by quarters.
 */
@Component({
  selector: 'app-times-demo',
  imports: [Take, WizardTimes],
  // Its styles take out parts of the step, and draw what the hand is over as under a mouse.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'times-demo' },
  styleUrl: './times-demo.scss',
  template: `<app-wizard-times *appTake="take()" [(selection)]="selection" [(place)]="place" />`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => TimesDemo) }],
})
export class TimesDemo extends Demo {
  private readonly onScreen = columnsOnScreen();
  private readonly resting = signal<boolean>(true);
  protected readonly take = signal<number>(0);
  protected readonly place = linkedSignal<number, number>({
    source: () => this.take(),
    computation: () => 0,
  });
  protected readonly selection = linkedSignal<DateSelection>(() => {
    this.take();
    const month = demoMonth();
    const singles = DAYS.map(([week, weekday]) => dayOf(month, week, weekday));
    // Its tile looks at the last column on screen.
    const last = this.resting() ? singles[this.onScreen() - 1] : undefined;
    return { ...NO_DATES, timed: true, singles, times: last ? { [last]: AT_TEN } : {} };
  });

  override reset(): void {
    this.start(false);
  }

  override rest(): void {
    this.start(true);
  }

  override async play(actor: Actor): Promise<void> {
    for (const hour of [9, 11]) {
      await actor.click(this.hour(0, hour));
      await actor.wait(160);
    }

    await this.bring(actor, 1);
    await this.drag(actor, 1, 10, 13);
    await this.save(actor, 1, 13);
    await this.drag(actor, 1, 12, 15);

    await this.bring(actor, 2);
    await actor.click(this.hour(2, 12));
    await actor.wait(120);
    await this.save(actor, 2, 12);
    await actor.click(this.hour(2, 12));
    await actor.wait(120);
    await this.later(actor, 2, 12);
    await this.later(actor, 2, 12);

    await this.bring(actor, 3);
    await this.drag(actor, 3, 13, 16);
    await this.save(actor, 3, 16);
    await this.edit(actor, 3);
    await this.later(actor, 3, 13);
    await this.edit(actor, 3);
    await this.later(actor, 3, 13);
  }

  private start(resting: boolean): void {
    this.resting.set(resting);
    this.take.update((take) => take + 1);
  }

  /** Brings a day's column on screen. */
  private async bring(actor: Actor, column: number): Promise<void> {
    while (this.part(columnOf(column)).inert) {
      if (actor.touch) await this.slide(actor);
      else await actor.click(this.part('app-column-arrow:last-child .arrow'), MIDDLE, 480);
      await actor.wait(320);
    }
  }

  private async slide(actor: Actor): Promise<void> {
    const last = this.place() + this.onScreen() - 1;
    const header = this.part(`${columnOf(last)} app-column-header`);
    await actor.moveTo(header, MIDDLE, 480);
    await actor.down();
    // Over the window on the columns, which stays: the header goes with the finger.
    const columns = this.part('.window');
    const window = columns.getBoundingClientRect();
    const { left, top, width, height } = header.getBoundingClientRect();
    const spot = {
      x: (left + width / 2 - window.left) / window.width - SLIDE / this.onScreen(),
      y: (top + height / 2 - window.top) / window.height,
    };
    await actor.moveTo(columns, spot, 420);
    await actor.up();
  }

  private async drag(actor: Actor, column: number, from: number, to: number): Promise<void> {
    const ms = MS_PER_HOUR * (to - from);
    await actor.drag(this.hour(column, from), this.hour(column, to), ms);
    await actor.wait(180);
  }

  /** Saves the time that ends at an hour. */
  private async save(actor: Actor, column: number, hour: number): Promise<void> {
    const plus = `${rowOf(column, hour)} .save`;
    // Again if the visitor, who has pressed the page meanwhile, has taken the "+" away.
    while (this.find(plus) !== null) {
      if (actor.touch) {
        await actor.click(this.part('.adder'), MIDDLE, 500);
        await actor.wait(260);
      } else {
        // No "+" under a mouse still on the hour where it made the time.
        await actor.moveTo(this.hour(column, hour - 1), MIDDLE, 260);
        await actor.wait(300);
      }
      await actor.click(this.part(plus), MIDDLE, 420);
    }
    await actor.wait(200);
  }

  /** Edits a day's saved time, unless it is being edited: a press of the visitor's ends an edit. */
  private async edit(actor: Actor, column: number): Promise<void> {
    while (this.find(`${columnOf(column)} .row.edited`) === null) {
      await actor.click(this.part(`${columnOf(column)} .pill-view`), ON_PILL, 520);
      await actor.wait(200);
    }
  }

  private async later(actor: Actor, column: number, hour: number): Promise<void> {
    await actor.click(this.part(`${rowOf(column, hour)} .later`), MIDDLE, 380);
    await actor.wait(140);
  }

  private hour(column: number, hour: number): Element {
    return this.part(`${rowOf(column, hour)} .time`);
  }
}

/** All from 0. */
function columnOf(column: number): string {
  return `.column:nth-child(${column + 1})`;
}

function rowOf(column: number, hour: number): string {
  return `${columnOf(column)} .row:nth-child(${hour + 1})`;
}
