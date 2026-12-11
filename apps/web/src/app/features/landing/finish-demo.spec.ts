import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { literalValues } from '../../../styles/token-usage';
import { type Box, drawBoxes, translated } from '../../../test/drawn-boxes';
import { installTestScreen } from '../../../test/media-queries';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { Toaster } from '../../shared/ui/toast';
import { DemoCard, type Turn } from './demo-card';
import { FinishDemo } from './finish-demo';
import demoStyles from './finish-demo.scss' with { loader: 'text' };
import formStyles from './finish-form.scss' with { loader: 'text' };

const FRAME_MS = 20;
const PLAYED_MS = 15_000;

const PLACES: Readonly<Record<string, Box>> = {
  '.note-toggle': [0, 100, 200, 20],
  '[data-field="note"]': [0, 150, 200, 70],
  '[data-field="name"]': [0, 250, 200, 40],
  '[data-field="email"]': [0, 350, 200, 40],
  '.nav-button': [150, 450, 60, 40],
  '.channel:last-child': [180, 550, 40, 40],
};

@Component({
  imports: [DemoCard, FinishDemo],
  template: `<app-demo-card [turn]="turn()"><app-finish-demo /></app-demo-card>`,
})
class Host {
  readonly turn = signal<Turn>('rest');
}

describe('FinishDemo', () => {
  let fixture: ComponentFixture<Host>;
  let card: DemoCard;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T12:00') });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    drawBoxes((element) => {
      if (element.matches('.pointer')) return translated(element);
      return Object.entries(PLACES).find(([part]) => element.matches(part))?.[1] ?? [-1, -1];
    });
    installTestScreen();
    TestBed.configureTestingModule({ providers: [provideI18n(), provideRouter([])] });
    show();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function show(): void {
    fixture = TestBed.createComponent(Host);
    card = fixture.debugElement.query(By.directive(DemoCard)).componentInstance as DemoCard;
    fixture.detectChanges();
    fixture.detectChanges();
  }

  function find(selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(selector);
  }

  function text(selector: string): string | undefined {
    return find(selector)?.textContent.trim();
  }

  function says(): string {
    return TestBed.inject(TranslocoService).translate(`landing.tour.steps.finish.${card.says()}`);
  }

  function chosen(): string[] {
    const selects = (fixture.nativeElement as HTMLElement).querySelectorAll('select');
    return [...selects].map(({ selectedOptions }) => selectedOptions[0]?.text.trim() ?? '');
  }

  async function play(until: () => boolean): Promise<void> {
    fixture.componentInstance.turn.set('play');
    for (let passed = 0; passed < PLAYED_MS; passed += FRAME_MS) {
      fixture.detectChanges();
      if (until()) return;
      await vi.advanceTimersByTimeAsync(FRAME_MS);
    }
    throw new Error('It never got there');
  }

  it.each([
    ['form', formStyles],
    ['demo', demoStyles],
  ])('styles its %s only with design tokens', (_, styles) => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('starts as the last step does: a deadline in a week, the note folded, the fields empty', () => {
    expect(text('.label')).toBe('¿Hasta cuándo quieres que voten los participantes?');
    expect(chosen()).toEqual(['4', 'enero', '2027']);
    expect(find('.note-toggle')?.getAttribute('aria-expanded')).toBe('false');
    expect(find('[data-field="note"]')).toBeNull();
    expect(text('[data-field="name"]')).toBe('');
    expect(text('[data-field="email"]')).toBe('tu@email.com');
    expect(find('.spinner')).toBeNull();
    expect(find('.blinking')).toBeNull();
  });

  it('unfolds the note and writes it, with the count of its letters', async () => {
    await play(() => find('[data-field="note"]') !== null);
    expect(find('.note-toggle')?.getAttribute('aria-expanded')).toBe('true');
    expect(text('.count')).toBe('0/150');

    await play(() => text('[data-field="note"]') === '¡Puntuales, por favor!');
    expect(text('.count')).toBe('22/150');
  });

  it.each([
    ['note', '¡Puntuales, por favor!'],
    ['name', 'Marta'],
    ['email', 'marta@example.com'],
  ])(
    'lights the field of the %s, with a caret in it alone, as it is written',
    async (field, whole) => {
      const box = `[data-field="${field}"]`;
      await play(() => text(box) === whole.slice(0, 2));

      const lit = (fixture.nativeElement as HTMLElement).querySelectorAll('.writing');
      expect([...lit]).toEqual([find(box)]);
      const carets = (fixture.nativeElement as HTMLElement).querySelectorAll('.blinking');
      expect([...carets].map((caret) => caret.closest('.writing'))).toEqual([find(box)]);
      await play(() => text(box) === whole);
    },
  );

  it('says how much taller the note will make it, until it does', async () => {
    const demo = fixture.debugElement.query(By.directive(FinishDemo))
      .componentInstance as FinishDemo;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches('.note-to-come') ? 130 : 0;
    });
    expect(demo.toGrow()).toBe(130);

    await play(() => find('[data-field="note"]') !== null);
    expect(demo.toGrow()).toBe(0);
    await play(() => find('app-create-done') !== null);
    expect(demo.toGrow()).toBe(0);
  });

  it('sends what is written, waiting with the fields off', async () => {
    await play(() => find('.spinner') !== null);

    expect(text('[data-field="note"]')).toBe('¡Puntuales, por favor!');
    expect(text('[data-field="name"]')).toBe('Marta');
    expect(text('[data-field="email"]')).toBe('marta@example.com');
    expect(find('.finish')?.classList).toContain('busy');
    expect((find('.fields') as HTMLFieldSetElement).disabled).toBe(true);
    expect(find('.writing')).toBeNull();
  });

  it('gives the whole card to "¡Hecho!", with the link and the day the voting ends', async () => {
    await play(() => find('app-create-done') !== null);

    expect(find('.finish')).toBeNull();
    expect(text('.title')).toBe('¡Hecho!');
    expect(text('.link')).toMatch(/\/vote\/[\w-]{22}$/);
    expect(text('.results strong')).toBe('lunes, 4 de enero de 2027');
    expect(find('.face')?.classList).toContain('bare');
  });

  it('says in the card that the link is copied, and leaves the clipboard of the visitor alone', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await play(() => text('.toast') === 'Enlace copiado');

    expect(writeText).not.toHaveBeenCalled();
    expect(TestBed.inject(Toaster).message()).toBeNull();
  });

  it('says what its hand does, before it does it', async () => {
    expect(says()).toBe('Añade un comentario');

    await play(() => says() !== 'Añade un comentario');
    expect(says()).toBe('Pon tu nombre y tu email');
    expect(text('[data-field="note"]')).toBe('¡Puntuales, por favor!');
    expect(text('[data-field="name"]')).toBe('');

    await play(() => says() !== 'Pon tu nombre y tu email');
    fixture.detectChanges();
    expect(says()).toBe('Comparte el enlace');
    expect(text('.title')).toBe('¡Hecho!');
    expect(find('.toast')).toBeNull();
  });

  it('starts again from the empty form', async () => {
    await play(() => find('.toast') !== null);
    await play(() => find('.finish') !== null);

    expect(find('app-create-done')).toBeNull();
    expect(find('.toast')).toBeNull();
    expect(find('.face')?.classList).not.toContain('bare');
    expect(find('[data-field="note"]')).toBeNull();
    expect(text('[data-field="name"]')).toBe('');
    expect(find('.busy')).toBeNull();
  });

  it('is the empty form again at rest', async () => {
    await play(() => text('[data-field="name"]') === 'Marta');
    const unfolded = find('.finish');

    fixture.componentInstance.turn.set('rest');
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Another, or its note would fold before the visitor.
    expect(find('.finish')).not.toBe(unfolded);
    expect(find('[data-field="note"]')).toBeNull();
    expect(text('[data-field="name"]')).toBe('');
    expect(text('[data-field="email"]')).toBe('tu@email.com');
    expect(find('.blinking')).toBeNull();
  });

  it('shows the link with less motion, as it never plays', () => {
    fixture.destroy();
    installTestScreen({ '(prefers-reduced-motion: reduce)': true });
    show();

    expect(text('.title')).toBe('¡Hecho!');
    expect(find('.finish')).toBeNull();
    expect(find('.face')?.classList).toContain('bare');
    expect(find('.toast')).toBeNull();
    expect(says()).toBe('Comparte el enlace');
  });
});
