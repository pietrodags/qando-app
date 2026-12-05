import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  type WritableSignal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { latestOptionDate } from '@qando/domain';
import { type CalendarWords, calendarWords } from '../../shared/ui/calendar-words';
import { NO_DATES } from './date-selection';
import { type DatePart, type DaySpan, monthGrid, withPart } from './month-grid';
import { today } from './today';

interface DateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

interface MonthChoice {
  readonly month: number;
  readonly name: string;
}

@Component({
  selector: 'app-deadline-field',
  imports: [NgTemplateOutlet, TranslocoPipe],
  styleUrl: './deadline-field.scss',
  templateUrl: './deadline-field.html',
})
export class DeadlineField {
  /** The deadline, as `YYYY-MM-DD`. */
  readonly value = model.required<string>();
  /** The ID of what names the three selects together. */
  readonly labelledBy = input.required<string>();
  /** The zone whose clocks say what today is; the person's own without one. */
  readonly timeZone = input<string>();

  protected readonly words: CalendarWords = calendarWords(inject(TranslocoService).getActiveLang());

  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  private readonly firstDay: WritableSignal<string> = linkedSignal<string | undefined, string>({
    source: () => this.timeZone(),
    computation: (zone) => today(zone),
  });
  /** What the selects offer: from today, or from a deadline left behind by midnight. */
  private readonly span = computed<DaySpan>(() => {
    const now = this.firstDay();
    return { first: this.value() < now ? this.value() : now, last: latestOptionDate(now) };
  });

  protected readonly chosen = computed<DateParts>(() => partsOf(this.value()));
  protected readonly years = computed<number[]>(() =>
    between(partsOf(this.span().first).year, partsOf(this.span().last).year),
  );
  protected readonly months = computed<MonthChoice[]>(() => {
    const { year } = this.chosen();
    const first = partsOf(this.span().first);
    const last = partsOf(this.span().last);
    return between(year === first.year ? first.month : 1, year === last.year ? last.month : 12).map(
      (month) => ({ month, name: this.words.monthName(`${String(year)}-${twoDigits(month)}`) }),
    );
  });
  protected readonly days = computed<number[]>(() =>
    monthGrid(this.value().slice(0, 7), this.span(), NO_DATES)
      .days.filter(({ state }) => state !== 'off')
      .map(({ day }) => day),
  );

  protected choose(part: DatePart, picked: string): void {
    this.rereadToday();
    // From today, not from `span()`, which may start at a deadline left behind by midnight.
    const first = this.firstDay();
    this.value.set(
      withPart(this.value(), part, Number(picked), { first, last: latestOptionDate(first) }),
    );
  }

  /** Without this, a page left open past midnight would go on offering yesterday. */
  protected rereadToday(): void {
    this.firstDay.set(today(this.timeZone()));
  }
}

function partsOf(date: string): DateParts {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

function between(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}
