import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { DemoCard, type Turn } from './demo-card';
import { DetailsDemo } from './details-demo';
import styles from './details-demo.scss' with { loader: 'text' };

@Component({
  imports: [DemoCard, DetailsDemo],
  template: `<app-demo-card [turn]="turn()"><app-details-demo /></app-demo-card>`,
})
class Host {
  readonly turn = signal<Turn>('rest');
}

const PRESSED = 150 + 650 + 280;

describe('DetailsDemo', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    installTestScreen();
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function element(selector: string): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector(selector)!;
  }

  function title(): string | null {
    return element('.typed').textContent;
  }

  async function play(ms: number): Promise<void> {
    fixture.componentInstance.turn.set('play');
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('starts with the title of an event written', () => {
    expect(element('.question').textContent).toBe('¿Qué organizamos?');
    expect(title()).toBe('Escapada a la nieve');
    expect(element('.field').classList).not.toContain('focused');
  });

  it('presses the field, near its end', async () => {
    vi.spyOn(element('.field'), 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 200, 50),
    );
    await play(PRESSED - 1);
    expect(element('.pointer').style.transform).toBe('translate(180px, 130px)');
    expect(element('.field').classList).not.toContain('focused');

    await play(1);
    expect(element('.field').classList).toContain('focused');
  });

  it('rubs the title out letter by letter and types another', async () => {
    await play(PRESSED);
    expect(title()).toBe('Escapada a la niev');
    await play(21);
    expect(title()).toBe('Escapada a la niev');
    await play(1);
    expect(title()).toBe('Escapada a la nie');
    await play(22 * 17);
    expect(title()).toBe('');
    await play(22);
    expect(title()).toBe('R');
    await play(60);
    expect(title()).toBe('Re');
    await play(60 * 20);
    expect(title()).toBe('Reunión de presupuesto');
    await play(60 + 849);
    expect(title()).toBe('Reunión de presupuesto');
    await play(1);
    expect(title()).toBe('Reunión de presupuest');
  });

  it('types one title after another, round again after the last', async () => {
    await play(PRESSED);
    const seen: string[] = [];
    for (let at = 0; at < 25_000; at += 20) {
      await play(20);
      const now = title() ?? '';
      if (now.length > 12 && seen.at(-1) !== now) seen.push(now);
    }

    const whole = seen.filter((text, index) => {
      const [before, after] = [seen[index - 1], seen[index + 1]];
      return before && after && before.length < text.length && after.length < text.length;
    });
    expect([...new Set(whole)]).toEqual([
      'Reunión de presupuesto',
      'Cumpleaños de Lucía',
      'Entrevistas de diseño',
      'Partido de pádel',
      'Comité de dirección',
      'Escapada a la nieve',
    ]);
  });

  it('passes one title after another with less motion, the field as it was', async () => {
    installTestScreen({ '(prefers-reduced-motion: reduce)': true });
    const seen = new Set<string | null>();
    const card = fixture.debugElement.query(By.directive(DemoCard)).componentInstance as DemoCard;

    for (let slide = 0; slide < 7; slide++) {
      await play(slide === 0 ? 0 : 3000);
      seen.add(title());
      expect(card.says()).toBe('asks');
      expect(element('.field').classList).not.toContain('focused');
    }

    expect([...seen]).toEqual([
      'Escapada a la nieve',
      'Reunión de presupuesto',
      'Cumpleaños de Lucía',
      'Entrevistas de diseño',
      'Partido de pádel',
      'Comité de dirección',
    ]);
    expect(title()).toBe('Escapada a la nieve');
  });

  it('goes back to its first title at rest', async () => {
    await play(PRESSED + 800);

    fixture.componentInstance.turn.set('rest');
    fixture.detectChanges();
    fixture.detectChanges();

    expect(title()).toBe('Escapada a la nieve');
    expect(element('.field').classList).not.toContain('focused');
  });
});
