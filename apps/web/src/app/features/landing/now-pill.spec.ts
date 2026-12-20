import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { NowPill } from './now-pill';
import styles from './now-pill.scss' with { loader: 'text' };

describe('NowPill', () => {
  let fixture: ComponentFixture<NowPill>;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function render(now: Date): void {
    vi.setSystemTime(now);
    TestBed.configureTestingModule({ imports: [NowPill], providers: [provideI18n()] });
    fixture = TestBed.createComponent(NowPill);
    fixture.detectChanges();
  }

  function pill(): HTMLTimeElement {
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('time')!;
  }

  function said(names: 'full' | 'short' = 'full'): string {
    return pill().querySelector(`.${names}`)!.textContent.trim();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it("says the viewer's date and time, the names in full", () => {
    render(new Date(2026, 11, 9, 16, 35, 20));

    expect(said()).toBe('miércoles 9 diciembre - 16:35');
  });

  it('says it with the names short too, for a narrow screen', () => {
    render(new Date(2026, 8, 30, 23, 59, 20));

    expect(said('short')).toBe('mié 30 sept - 23:59');
  });

  it('gives the hour its two digits, of the twenty-four of the day', () => {
    render(new Date(2026, 0, 1, 0, 5));

    expect(said()).toBe('jueves 1 enero - 00:05');
  });

  it('says it to machines too, on the same clock', () => {
    render(new Date(2026, 0, 1, 0, 5));

    expect(pill().getAttribute('datetime')).toBe('2026-01-01T00:05');
  });

  it('changes as each minute starts', () => {
    render(new Date(2026, 11, 9, 16, 35, 20));

    vi.advanceTimersByTime(39_999);
    expect(said()).toBe('miércoles 9 diciembre - 16:35');
    vi.advanceTimersByTime(1);
    expect(said()).toBe('miércoles 9 diciembre - 16:36');
    vi.advanceTimersByTime(60_000);
    expect(said()).toBe('miércoles 9 diciembre - 16:37');
    expect(said('short')).toBe('mié 9 dic - 16:37');
    expect(pill().getAttribute('datetime')).toBe('2026-12-09T16:37');
  });

  it('waits for the next minute to start, not less', () => {
    render(new Date(2026, 11, 9, 16, 35, 20));

    vi.advanceTimersToNextTimer();

    expect(Date.now()).toBe(new Date(2026, 11, 9, 16, 36).getTime());
  });

  it('once gone, leaves no clock running', () => {
    render(new Date(2026, 11, 9, 16, 35));

    fixture.destroy();

    expect(vi.getTimerCount()).toBe(0);
  });
});
