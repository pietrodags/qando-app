import {
  Component,
  Injector,
  ViewEncapsulation,
  afterNextRender,
  forwardRef,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { columnsOnScreen } from '../create/column-strip';
import { type DateSelection, NO_DATES } from '../create/date-selection';
import { type DayTimes, NO_TIMES } from '../create/day-times';
import { WizardTimes } from '../create/wizard-times';
import { type Actor, Demo, type Slide } from './demo-card';
import { dayOf, demoMonth } from './demo-days';
import type { Spot } from './hand';
import { Take } from './take';

/** The header that the demo's tile looks at: of the last column on screen at rest. */
export const LAST_COLUMN = `
  [data-columns='2'] .column:nth-child(2) app-column-header,
  [data-columns='3'] .column:nth-child(3) app-column-header,
  [data-columns='4'] .column:nth-child(4) app-column-header
`;

const MIDDLE: Spot = { x: 0.5, y: 0.5 };
const ON_PILL: Spot = { x: 0.4, y: 0.5 };

const MS_PER_HOUR = 260;
// In columns.
const SLIDE = 0.7;

const DAYS = [
  [0, 2],
  [0, 4],
  [2, 2],
  [2, 4],
] as const;

const MORNING: DayTimes = {
  marked: [
    { kind: 'single', at: '09:00' },
    { kind: 'single', at: '11:00' },
  ],
  saved: [],
};
const OVERLAPPED: DayTimes = {
  marked: [{ kind: 'range', start: '12:00', end: '15:00' }],
  saved: [{ kind: 'range', start: '10:00', end: '13:00' }],
};
const NOON: DayTimes = { marked: [], saved: [{ kind: 'single', at: '12:00' }] };
const HALF_PAST: DayTimes = { ...NOON, marked: [{ kind: 'single', at: '12:30' }] };
const AFTERNOON: DayTimes = {
  marked: [],
  saved: [{ kind: 'range', start: '13:00', end: '16:00' }],
};

const AT_TEN: DayTimes = { marked: [{ kind: 'single', at: '10:00' }], saved: [] };

@Component({
  selector: 'app-times-demo',
  imports: [Take, WizardTimes],
  // Its styles take out parts of the step, and draw what the hand is over as under a mouse.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'times-demo', '[attr.data-columns]': 'onScreen()' },
  styleUrl: './times-demo.scss',
  template: `<app-wizard-times *appTake="take()" [(selection)]="selection" [(place)]="place" />
    <div class="to-come"></div>`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => TimesDemo) }],
})
export class TimesDemo extends Demo {
  private readonly injector = inject(Injector);
  protected readonly onScreen = columnsOnScreen();
  /** By its days, in order; `null` for what its tile shows. */
  private readonly times = signal<readonly DayTimes[] | null>(null);
  protected readonly take = signal<number>(0);
  protected readonly place = linkedSignal<number, number>({
    source: () => this.take(),
    computation: () => 0,
  });
  protected readonly selection = linkedSignal<DateSelection>(() => {
    this.take();
    const month = demoMonth();
    const singles = DAYS.map(([week, weekday]) => dayOf(month, week, weekday));
    const shown = this.times() ?? this.timesOfTile();
    const times = Object.fromEntries(
      singles.flatMap((day, column) => {
        const ofDay = shown[column];
        return ofDay ? [[day, ofDay]] : [];
      }),
    );
    return { ...NO_DATES, timed: true, singles, times };
  });

  override readonly slides = [
    this.slide('asks', [MORNING]),
    this.slide('eachDay', [MORNING, OVERLAPPED, NOON]),
    this.slide('quarters', [MORNING, OVERLAPPED, HALF_PAST]),
    this.slide('edit', [MORNING, OVERLAPPED, HALF_PAST, AFTERNOON], () => {
      this.find(`${columnOf(3)} .pill-view`)?.click();
    }),
  ];

  override reset(): void {
    this.start([]);
  }

  override rest(): void {
    this.start(null);
  }

  override async play(actor: Actor): Promise<void> {
    for (const hour of [9, 11]) {
      await actor.click(this.hour(0, hour));
      await actor.wait(160);
    }

    await actor.say('eachDay');
    await this.bring(actor, 1);
    await this.drag(actor, 1, 10, 13);
    await this.save(actor, 1, 13);
    await this.drag(actor, 1, 12, 15);

    await this.bring(actor, 2);
    await actor.click(this.hour(2, 12));
    await actor.wait(120);
    await this.save(actor, 2, 12);
    await actor.say('quarters');
    await actor.click(this.hour(2, 12));
    await actor.wait(120);
    await this.later(actor, 2, 12);
    await this.later(actor, 2, 12);

    await this.bring(actor, 3);
    await this.drag(actor, 3, 13, 16);
    await this.save(actor, 3, 16);
    await actor.say('edit');
    await actor.click(this.part(`${columnOf(3)} .pill-view`), ON_PILL, 520);
    await actor.wait(200);
    await this.later(actor, 3, 13);
    await this.later(actor, 3, 13);
  }

  /** It looks at the last column on screen. */
  private timesOfTile(): readonly DayTimes[] {
    return [...Array<DayTimes>(this.onScreen() - 1).fill(NO_TIMES), AT_TEN];
  }

  private start(times: readonly DayTimes[] | null): void {
    this.times.set(times);
    this.take.update((take) => take + 1);
  }

  private slide(
    phrase: string,
    times: readonly DayTimes[],
    then: () => void = () => undefined,
  ): Slide {
    return {
      phrase,
      show: () => {
        this.start(times);
        this.place.set(Math.max(0, times.length - this.onScreen()));
        afterNextRender(then, { injector: this.injector });
      },
    };
  }

  private async bring(actor: Actor, column: number): Promise<void> {
    while (this.part(columnOf(column)).inert) {
      if (actor.touch) await this.bringSliding(actor);
      else await actor.click(this.part('app-column-arrow:last-child .arrow'), MIDDLE, 480);
      await actor.wait(320);
    }
  }

  private async bringSliding(actor: Actor): Promise<void> {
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

  private async later(actor: Actor, column: number, hour: number): Promise<void> {
    await actor.click(this.part(`${rowOf(column, hour)} .later`), MIDDLE, 380);
    await actor.wait(140);
  }

  private hour(column: number, hour: number): Element {
    return this.part(`${rowOf(column, hour)} .time`);
  }
}

function columnOf(column: number): string {
  return `.column:nth-child(${column + 1})`;
}

function rowOf(column: number, hour: number): string {
  return `${columnOf(column)} .row:nth-child(${hour + 1})`;
}
