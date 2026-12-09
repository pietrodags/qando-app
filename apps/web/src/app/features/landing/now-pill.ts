import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

const MINUTE_MS = 60_000;

@Component({
  selector: 'app-now-pill',
  imports: [TranslocoPipe],
  styleUrl: './now-pill.scss',
  template: `<time [attr.datetime]="machine()">{{ 'landing.now' | transloco: words() }}</time>`,
})
export class NowPill {
  private readonly locale = inject(TranslocoService).getActiveLang();
  private readonly now = signal<Date>(new Date());

  protected readonly words = computed<Record<string, string>>(() => {
    const part = (options: Intl.DateTimeFormatOptions): string =>
      new Intl.DateTimeFormat(this.locale, options).format(this.now());
    return {
      weekday: part({ weekday: 'long' }),
      day: part({ day: 'numeric' }),
      month: part({ month: 'long' }),
      time: part({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    };
  });
  protected readonly machine = computed<string>(() => {
    const now = this.now();
    const two = (value: number): string => String(value).padStart(2, '0');
    const date = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-');
    return `${date}T${two(now.getHours())}:${two(now.getMinutes())}`;
  });

  constructor() {
    let next: ReturnType<typeof setTimeout>;
    const waitForNextMinute = (): void => {
      next = setTimeout(
        () => {
          this.now.set(new Date());
          waitForNextMinute();
        },
        MINUTE_MS - (Date.now() % MINUTE_MS),
      );
    };
    waitForNextMinute();
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(next);
    });
  }
}
