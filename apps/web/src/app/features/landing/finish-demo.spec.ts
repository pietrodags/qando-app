import { Component, type Type, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { literalValues } from '../../../styles/token-usage';
import { type Box, drawBoxes, translated } from '../../../test/drawn-boxes';
import { installTestScreen } from '../../../test/media-queries';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { Toaster } from '../../shared/ui/toast';
import { CardLens } from './card-lens';
import { DemoCard, type Turn } from './demo-card';
import { FinishDemo } from './finish-demo';
import demoStyles from './finish-demo.scss' with { loader: 'text' };
import formStyles from './finish-form.scss' with { loader: 'text' };
import type { Shot } from './lens-pose';

const FRAME_MS = 20;
const PLAYED_MS = 25_000;

const PLACES: Readonly<Record<string, Box>> = {
  '.day': [0, 0, 50, 20],
  '[data-day="6"]': [0, 60, 50, 10],
  '.info': [150, 30, 20, 10],
  '.way:nth-of-type(1)': [0, 80, 60, 10],
  '.way:nth-of-type(3)': [140, 80, 60, 10],
  '.note-toggle': [0, 100, 200, 20],
  '[data-field="note"]': [0, 150, 200, 70],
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

@Component({
  imports: [CardLens, DemoCard, FinishDemo],
  template: `<app-card-lens [shot]="shot">
    <app-demo-card [turn]="turn()"><app-finish-demo /></app-demo-card>
  </app-card-lens>`,
})
class LensHost extends Host {
  readonly shot: Shot = { focus: '', at: 0, zoom: 1, tilt: { x: 0, y: 0, z: 0 }, distance: 1 };
}

describe('FinishDemo', () => {
  let fixture: ComponentFixture<Host>;
  let card: DemoCard;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T12:00') });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // Looked for once: the hand asks for every element's at each frame.
    const boxes = new WeakMap<Element, Box>();
    drawBoxes((element) => {
      if (element.classList.contains('pointer')) return translated(element);
      const box =
        boxes.get(element) ??
        Object.entries(PLACES).find(([part]) => element.matches(part))?.[1] ??
        ([-1, -1] as const);
      boxes.set(element, box);
      return box;
    });
    installTestScreen();
    TestBed.configureTestingModule({ providers: [provideI18n(), provideRouter([])] });
    show();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function show(host: Type<Host> = Host): void {
    fixture = TestBed.createComponent(host);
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

  function asked(): string | undefined {
    return text('app-voter-identity-field .asks .shown');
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

  it('starts as the last step does: a deadline in a week, the voters’ names asked, the note folded, the fields empty', () => {
    expect(text('.label')).toBe('¿Hasta cuándo quieres que voten los participantes?');
    expect(chosen()).toEqual(['4', 'enero', '2027']);
    expect(find('.days')).toBeNull();
    expect(find('.note-toggle')?.getAttribute('aria-expanded')).toBe('false');
    expect(find('[data-field="note"]')).toBeNull();
    expect(text('[data-field="email"]')).toBe('tu@email.com');
    expect(find('.spinner')).toBeNull();
    expect(find('.blinking')).toBeNull();
    expect(find('app-finish-form')?.classList).not.toContain('after-done');
    expect(text('app-voter-identity-field .chosen')).toBe('Con nombre');
    expect(find('app-voter-identity-field .asks')).toBeNull();
  });

  it('chooses another day for the deadline, in a list of those around it', async () => {
    await play(() => find('.days') !== null);
    const days = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.days li')];
    expect(days.map((day) => day.textContent.trim())).toEqual(['3', '4', '5', '6', '7']);
    expect(text('.days .chosen')).toBe('4');
    expect(chosen()).toEqual(['4', 'enero', '2027']);

    await play(() => find('.days') === null);
    expect(chosen()).toEqual(['6', 'enero', '2027']);
  });

  it('goes through the three ways to vote with what each asks for in sight, and folds it before the note', async () => {
    const told: string[] = [];
    await play(() => {
      const words = asked();
      if (words !== undefined && told.at(-1) !== words) told.push(words);
      return find('[data-field="note"]') !== null;
    });

    expect(told).toEqual([
      'Escriben su nombre y votan.',
      'Votan directamente, sin dar ningún dato.',
      'Escriben su nombre y su email, y lo confirman con un código.',
    ]);
    expect(text('app-voter-identity-field .chosen')).toBe('Con nombre y email');
    expect(find('.info')?.getAttribute('aria-expanded')).toBe('false');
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

  it('says from the start how much taller "¡Hecho!" will be, for the form not to shrink as it comes', async () => {
    const heights = { '.face': 400, '.to-come': 130, '.card-to-come': 650 };
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return Object.entries(heights).find(([selector]) => this.matches(selector))?.[1] ?? 0;
    });
    expect(card.toGrow()).toBe(250);

    heights['.card-to-come'] = 500;
    expect(card.toGrow()).toBe(130);

    heights['.card-to-come'] = 650;
    heights['.face'] = 650;
    await play(() => find('app-create-done:not(.card-to-come)') !== null);
    expect(card.toGrow()).toBe(0);
    expect(find('.card-to-come')).toBeNull();
  });

  it('says how much taller the note will make it, until it does', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches('.to-come') ? 130 : 0;
    });
    expect(card.toGrow()).toBe(130);

    await play(() => find('[data-field="note"]') !== null);
    expect(card.toGrow()).toBe(0);
    await play(() => find('app-create-done:not(.card-to-come)') !== null);
    expect(card.toGrow()).toBe(0);
  });

  it('sends what is written, waiting with the fields off', async () => {
    await play(() => find('.spinner') !== null);

    expect(text('[data-field="note"]')).toBe('¡Puntuales, por favor!');
    expect(text('[data-field="email"]')).toBe('marta@example.com');
    expect(find('.finish')?.classList).toContain('busy');
    expect((find('.fields') as HTMLFieldSetElement).disabled).toBe(true);
    expect(find('.writing')).toBeNull();
  });

  it('gives the whole card to "¡Hecho!", with the link and the day chosen for the voting to end', async () => {
    await play(() => find('app-create-done:not(.card-to-come)') !== null);

    expect(find('.finish')).toBeNull();
    expect(text('.title')).toBe('¡Hecho!');
    expect(text('.link')).toMatch(/\/vote\/[\w-]{22}$/);
    expect(text('.results strong')).toBe('miércoles, 6 de enero de 2027');
    expect(find('.face')?.classList).toContain('bare');
  });

  it('fades from the form to "¡Hecho!" soon after it is sent, its pointer gone', async () => {
    const fade = vi.fn(() => ({ finished: new Promise(() => undefined) }));
    Object.assign(HTMLElement.prototype, { animate: fade });
    fixture.destroy();
    show(LensHost);

    await play(() => find('.spinner') !== null);
    const sent = performance.now();
    await play(() => find('app-create-done:not(.card-to-come)') !== null);

    expect(performance.now() - sent).toBeLessThanOrEqual(340);
    expect(find('.before .finish')?.classList).toContain('busy');
    expect(fade).toHaveBeenCalledExactlyOnceWith(
      { opacity: [1, 0] },
      { duration: 300, easing: 'ease-in-out' },
    );
    expect(find('.pointer')?.classList).not.toContain('shown');
  });

  it('says in the card that the link is copied, and leaves the clipboard of the visitor alone', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await play(() => text('.toast') === 'Enlace copiado');

    expect(writeText).not.toHaveBeenCalled();
    expect(TestBed.inject(Toaster).message()).toBeNull();
  });

  it('says what its hand does, before it does it', async () => {
    expect(says()).toBe('Elige hasta cuándo votan');

    await play(() => says() !== 'Elige hasta cuándo votan');
    expect(says()).toBe('Elige agilidad o control');
    expect(chosen()).toEqual(['6', 'enero', '2027']);
    expect(asked()).toBeUndefined();

    await play(() => says() !== 'Elige agilidad o control');
    expect(says()).toBe('Añade un comentario');
    expect(text('app-voter-identity-field .chosen')).toBe('Con nombre y email');
    expect(find('[data-field="note"]')).toBeNull();

    await play(() => says() !== 'Añade un comentario');
    expect(says()).toBe('Pon tu email');
    expect(text('[data-field="note"]')).toBe('¡Puntuales, por favor!');

    await play(() => says() !== 'Pon tu email');
    fixture.detectChanges();
    expect(says()).toBe('Comparte el enlace');
    expect(text('.title')).toBe('¡Hecho!');
    expect(find('.toast')).toBeNull();
  });

  it('starts again from the empty form', async () => {
    await play(() => find('.toast') !== null);
    await play(() => find('.finish') !== null);

    expect(find('app-create-done:not(.card-to-come)')).toBeNull();
    expect(find('.toast')).toBeNull();
    expect(find('.face')?.classList).not.toContain('bare');
    expect(find('[data-field="note"]')).toBeNull();
    expect(find('.busy')).toBeNull();
    expect(chosen()).toEqual(['4', 'enero', '2027']);
    expect(text('app-voter-identity-field .chosen')).toBe('Con nombre');
    expect(find('app-finish-form')?.classList).toContain('after-done');
  });

  it('is the empty form again at rest', async () => {
    await play(() => text('[data-field="email"]') === 'marta@example.com');
    const unfolded = find('.finish');

    fixture.componentInstance.turn.set('rest');
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Another, or its note would fold before the visitor.
    expect(find('.finish')).not.toBe(unfolded);
    expect(find('[data-field="note"]')).toBeNull();
    expect(text('[data-field="email"]')).toBe('tu@email.com');
    expect(find('.blinking')).toBeNull();
  });

  it('tells the same with less motion, in slides', async () => {
    installTestScreen({ '(prefers-reduced-motion: reduce)': true });
    fixture.componentInstance.turn.set('play');
    const passed: unknown[] = [];
    for (let slide = 0; slide < 8; slide++) {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(1500);
      fixture.detectChanges();
      passed.push({
        says: says(),
        day: chosen()[0],
        list: text('.days .chosen'),
        way: text('app-voter-identity-field .chosen'),
        asked: asked(),
        note: text('[data-field="note"]'),
        email: text('[data-field="email"]'),
        done: text('app-create-done:not(.card-to-come) .title'),
      });
      await vi.advanceTimersByTimeAsync(1500);
    }

    const blank = {
      day: '6',
      list: undefined,
      way: 'Con nombre',
      asked: undefined,
      note: undefined,
      email: 'tu@email.com',
      done: undefined,
    };
    const deadline = { ...blank, says: 'Elige hasta cuándo votan', list: '6' };
    const voters = { ...blank, says: 'Elige agilidad o control' };
    const noted = { ...blank, way: 'Con nombre y email', note: '¡Puntuales, por favor!' };
    expect(passed).toEqual([
      deadline,
      { ...voters, asked: 'Escriben su nombre y votan.' },
      { ...voters, way: 'Anónimo', asked: 'Votan directamente, sin dar ningún dato.' },
      {
        ...voters,
        way: 'Con nombre y email',
        asked: 'Escriben su nombre y su email, y lo confirman con un código.',
      },
      { ...noted, says: 'Añade un comentario' },
      { ...noted, says: 'Pon tu email', email: 'marta@example.com' },
      {
        says: 'Comparte el enlace',
        day: undefined,
        list: undefined,
        way: undefined,
        asked: undefined,
        note: undefined,
        email: undefined,
        done: '¡Hecho!',
      },
      deadline,
    ]);
    expect(find('.busy')).toBeNull();
    expect(find('.blinking')).toBeNull();
  });

  it('ends the voting, with less motion too, on the day chosen', async () => {
    installTestScreen({ '(prefers-reduced-motion: reduce)': true });

    await play(() => find('app-create-done:not(.card-to-come)') !== null);

    expect(text('.results strong')).toBe('miércoles, 6 de enero de 2027');
  });
});
