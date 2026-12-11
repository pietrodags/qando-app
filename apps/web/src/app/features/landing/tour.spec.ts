import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { type TestScreen, installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { restoreWindow, setWindow } from '../../../test/window-values';
import { CardLens } from './card-lens';
import { DemoCard } from './demo-card';
import { Tour } from './tour';
import {
  type Row,
  type RowScreen,
  TILE_RATIO,
  TOUR_SCREENS,
  greenAt,
  momentAt,
  rowAt,
} from './tour-row';
import { Swell } from './swell';
import styles from './tour.scss' with { loader: 'text' };

const SCREEN: RowScreen = {
  width: 1440,
  height: 900,
  headingHeight: 40,
  cardWidth: 630,
  cardTop: 60,
  cardHeights: [300, 301, 302, 303],
};
const TOP = 800;
const HOLD = 0.45;
const MOVE = 0.75;

interface Played {
  readonly element: Element;
  readonly keyframes: PropertyIndexedKeyframes;
  readonly options: KeyframeAnimationOptions;
  readonly cancel: () => void;
}

describe('Tour', () => {
  let screen: TestScreen;
  let clock: MotionClock;
  let observer: TestResizeObserver;
  let fixture: ComponentFixture<Tour>;
  let size: RowScreen;
  let top: number;
  let placings: number;
  let toGrow: number;

  beforeEach(() => {
    screen = installTestScreen();
    clock = installMotionClock();
    observer = installResizeObserver();
    TestBed.configureTestingModule({ providers: [provideI18n(), provideRouter([])] });
    vi.useFakeTimers();
    size = SCREEN;
    top = TOP;
    placings = 0;
    toGrow = 0;
    setWindow('scrollY', 0);
    Element.prototype.animate = () => ({ finished: new Promise(() => undefined) }) as never;
    const lay = (
      property: 'clientWidth' | 'clientHeight' | 'offsetWidth' | 'offsetHeight' | 'offsetTop',
      of: (element: HTMLElement) => number,
    ): void => {
      const owner = property.startsWith('client') ? Element : HTMLElement;
      vi.spyOn(owner.prototype as HTMLElement, property, 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return of(this);
      });
    };
    const isCard = (element: HTMLElement): boolean => cards().includes(element);
    lay('clientWidth', (element) => {
      if (!element.matches('.stage')) return 0;
      placings++;
      return size.width;
    });
    lay('clientHeight', (element) => (element.matches('.stage') ? size.height : 0));
    lay('offsetWidth', (element) => (isCard(element) ? size.cardWidth : 0));
    lay('offsetTop', (element) => (isCard(element) ? size.cardTop : 0));
    lay('offsetHeight', (element) => {
      if (element.matches('h2')) return size.headingHeight;
      if (element.matches('.to-come')) return toGrow;
      return isCard(element) ? size.cardHeights[cards().indexOf(element)]! : 0;
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, top - window.scrollY, 0, 0),
    );
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
    Reflect.deleteProperty(window, 'ScrollTimeline');
    Reflect.deleteProperty(Element.prototype, 'animate');
    restoreWindow();
    observer.uninstall();
    clock.uninstall();
  });

  function show(): void {
    fixture = TestBed.createComponent(Tour);
    fixture.detectChanges();
    frame();
  }

  function frame(): void {
    vi.advanceTimersToNextFrame();
    fixture.detectChanges();
  }

  function scroll(screens: number): void {
    setWindow('scrollY', top + screens * size.height);
    window.dispatchEvent(new Event('scroll'));
    frame();
  }

  function row(screens: number, swelled?: readonly number[]): Row {
    return rowAt(size, momentAt(screens, top / size.height), swelled);
  }

  function tour(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function one(selector: string): HTMLElement {
    return tour().querySelector(selector)!;
  }

  function all(selector: string): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(selector)];
  }

  function cards(): HTMLElement[] {
    return all('.step > div');
  }

  function turns(): string[] {
    return fixture.debugElement
      .queryAll(By.directive(DemoCard))
      .map((card) => (card.componentInstance as DemoCard).turn());
  }

  function pills(): string[] {
    return all('app-step-pill').map((pill) => pill.textContent);
  }

  function places(): string[] {
    return all('.step').map(({ style }) => style.transform);
  }

  function isReal(lens: HTMLElement): boolean {
    return lens.classList.contains('real');
  }

  function boxes() {
    return all('app-card-lens').map((lens, step) => {
      const height = size.cardHeights[step]!;
      if (isReal(lens)) {
        const { transform } = lens.querySelector<HTMLElement>('.posed')!.style;
        const scale = transform === '' ? 1 : Number(/^scale\((.+)\)$/.exec(transform)![1]);
        return { width: size.cardWidth * scale, height: height * scale };
      }
      const value = (name: string): number => parseFloat(lens.style.getPropertyValue(name));
      return { width: value('--lens-w'), height: height - value('--lens-bottom') };
    });
  }

  function boxesOf({ steps }: Row) {
    return steps.map(({ morph, tile, whole }, step) => ({
      width: expect.closeTo(tile + (size.cardWidth * whole - tile) * morph, 1) as number,
      height: expect.closeTo(
        tile * TILE_RATIO + (size.cardHeights[step]! * whole - tile * TILE_RATIO) * morph,
        1,
      ) as number,
    }));
  }

  function pushes(): number[] {
    return all('.step').map(({ style }) => parseFloat(style.translate));
  }

  function pushesOf({ steps }: Row): number[] {
    return steps.map(({ push }) => Number(push.toFixed(2)));
  }

  function placesOf({ steps }: Row): string[] {
    return steps.map(({ x, y }) => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`);
  }

  it('styles itself only with design tokens', () => {
    show();

    expect(literalValues(styles)).toEqual([]);
  });

  it('says what it is and what each step asks for, its pills for the eyes alone', () => {
    show();

    const heading = one('h2');
    expect(heading.textContent.trim()).toBe('Un evento en cuatro pasos');
    expect(one('section').getAttribute('aria-labelledby')).toBe(heading.id);
    expect(
      all('h3 .visually-hidden').map((name) => name.textContent.replace(/\s+/g, ' ').trim()),
    ).toEqual([
      'paso 1: Ponle nombre',
      'paso 2: Propón los días',
      'paso 3: Afina las horas',
      'paso 4: Comparte el enlace',
    ]);
    expect(all('h3 > app-step-pill').map((pill) => pill.ariaHidden)).toEqual(Array(4).fill('true'));
    expect(one('.dots').ariaHidden).toBe('true');
  });

  it('is as tall as its steps take to go by', () => {
    show();

    expect(one('section').style.height).toBe(`${TOUR_SCREENS * 100}svh`);
  });

  it('starts as a row of four tiles under its heading, on a band', () => {
    show();

    const { headingTop, band, lift } = row(-TOP / 900);
    expect(places()).toEqual(placesOf(row(-TOP / 900)));
    expect(parseFloat(one('h2').style.top)).toBeCloseTo(headingTop);
    expect(parseFloat(one('.band').style.top)).toBeCloseTo(band.top);
    expect(parseFloat(one('.band').style.height)).toBeCloseTo(band.height);
    expect(one('.band').style.opacity).toBe('1');
    expect(one('section').style.marginTop).toBe(`-${Math.round(lift)}px`);
    expect(boxes()).toEqual(boxesOf(row(-TOP / 900)));
    expect(turns()).toEqual(['rest', 'rest', 'rest', 'rest']);
    expect(pills()).toEqual(['paso 1', 'paso 2', 'paso 3', 'paso 4']);
    expect(one('.dots').classList.contains('shown')).toBe(false);
  });

  it('looks in each tile at its own detail of its step', () => {
    const lay = (property: 'offsetLeft' | 'offsetTop', value: number): void => {
      vi.spyOn(HTMLElement.prototype, property, 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.matches('.question, .weekdays, app-column-header, .nav-button') ? value : 0;
      });
    };
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.closest('.posed');
    });
    lay('offsetLeft', 300);
    lay('offsetTop', 40);

    show();

    // Each looks aside of its own.
    expect(all('.posed').map(({ style }) => style.transformOrigin)).toEqual([
      '309.45px 65.20px',
      '457.50px 147.10px',
      '268.50px 121.90px',
      '230.70px -23.00px',
    ]);
  });

  it('looks at the link of the last step where that is what it shows', async () => {
    screen.set('(prefers-reduced-motion: reduce)', true);
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.closest('.posed');
    });
    const aside = (): string => all('.posed').at(-1)!.style.transformOrigin;
    const leave = (): void => {
      scroll(3 * (HOLD + MOVE) - MOVE / 2);
    };
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches('app-create-done .link') ? 300 : 0;
    });
    show();
    scroll(3 * (HOLD + MOVE));
    size = { ...SCREEN, cardHeights: [300, 301, 302, 400] };
    leave();
    const atNothing = parseFloat(aside());

    scroll(3 * (HOLD + MOVE));
    await vi.advanceTimersByTimeAsync(6000);
    fixture.detectChanges();
    size = { ...SCREEN, cardHeights: [300, 301, 302, 500] };
    leave();

    expect(one('app-create-done')).not.toBeNull();
    expect(parseFloat(aside()) - atNothing).toBeCloseTo(300);
  });

  it('follows its own move over what comes before it', () => {
    fixture = TestBed.createComponent(Tour);
    fixture.detectChanges();
    top = TOP - 29;

    frame();

    expect(places()).toEqual(placesOf(row(-top / 900)));
  });

  it('opens on its first step as the page scrolls down to it', () => {
    show();

    scroll(-0.4);

    expect(places()).toEqual(placesOf(row(-0.4)));
    expect(one('.band').style.opacity).toBe(String(row(-0.4).band.opacity));
    expect(boxes()).toEqual(boxesOf(row(-0.4)));
    expect(turns()).toEqual(['pause', 'rest', 'rest', 'rest']);
  });

  it('plays the card in focus, under what its step asks for', () => {
    show();

    scroll(0);

    expect(turns()).toEqual(['play', 'rest', 'rest', 'rest']);
    clock.advance(700);
    expect(pills()).toEqual(['Ponle nombre', 'paso 2', 'paso 3', 'paso 4']);
  });

  it('says on the pill of the step what the hand does', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    show();

    scroll(3 * (HOLD + MOVE));
    clock.advance(700);
    expect(pills()).toEqual(['paso 1', 'paso 2', 'paso 3', 'Añade un comentario']);

    await vi.advanceTimersByTimeAsync(4500);
    fixture.detectChanges();
    clock.advance(700);
    expect(pills()).toEqual(['paso 1', 'paso 2', 'paso 3', 'Pon tu nombre y tu email']);
  });

  it('says on the pill what the slide of the step shows, with less motion', async () => {
    screen.set('(prefers-reduced-motion: reduce)', true);
    show();

    scroll(3 * (HOLD + MOVE));
    expect(pills()).toEqual(['paso 1', 'paso 2', 'paso 3', 'Añade un comentario']);

    await vi.advanceTimersByTimeAsync(3000);
    fixture.detectChanges();
    expect(pills()).toEqual(['paso 1', 'paso 2', 'paso 3', 'Pon tu nombre y tu email']);
  });

  describe('its pause', () => {
    function button(): HTMLButtonElement {
      return tour().querySelector('button.pause')!;
    }

    function press(): void {
      button().click();
      fixture.detectChanges();
    }

    it('stops the card in focus where it is, at its size, until it is pressed again', () => {
      show();
      scroll(0);
      vi.advanceTimersByTime(3000);
      const before = boxes();
      expect(button().ariaLabel).toBe('Pausar la demostración');

      press();
      vi.advanceTimersByTime(3000);
      expect(turns()).toEqual(['pause', 'rest', 'rest', 'rest']);
      expect(button().ariaLabel).toBe('Reanudar la demostración');
      expect(boxes()).toEqual(before);

      press();
      expect(turns()).toEqual(['play', 'rest', 'rest', 'rest']);
      expect(button().ariaLabel).toBe('Pausar la demostración');
    });

    it('holds for the steps that come into focus next', () => {
      show();
      scroll(0);
      press();

      scroll(HOLD + MOVE);

      expect(turns()).toEqual(['rest', 'pause', 'rest', 'rest']);
    });

    it('shows what it will do, pause or play', () => {
      show();
      const drawn = (): string => button().querySelector('svg')!.innerHTML;
      const pause = drawn();

      press();
      expect(drawn()).not.toBe(pause);
      press();
      expect(drawn()).toBe(pause);
    });

    it('is there once the row has opened', () => {
      show();
      expect(button().classList).not.toContain('shown');

      scroll(0);

      expect(button().classList).toContain('shown');
    });

    it('stays while the last card is in sight, as it leaves with the page', () => {
      show();

      scroll(TOUR_SCREENS - 1 + 0.87);
      expect(button().classList).toContain('shown');

      scroll(TOUR_SCREENS - 1 + 0.88);
      expect(button().classList).not.toContain('shown');
    });
  });

  it('grows the card that plays with a bounce, the others making room for it', () => {
    show();
    scroll(0);
    const playing = new Swell();
    playing.follow(true, 0);

    for (const at of [16, 32, 48]) {
      frame();
      playing.follow(true, at);
      expect(boxes()).toEqual(boxesOf(row(0, [playing.at, 0, 0, 0])));
      expect(pushes()).toEqual(pushesOf(row(0, [playing.at, 0, 0, 0])));
    }
  });

  it('is placed no more once nothing moves', () => {
    show();
    scroll(0);

    vi.advanceTimersByTime(3000);
    expect(all('.posed')[0]!.style.transform).toBe('');
    expect(boxes()[0]).toEqual({ width: 630, height: 300 });
    expect(pushes()).toEqual(pushesOf(row(0, [1, 0, 0, 0])));
    placings = 0;
    vi.advanceTimersByTime(3000);

    expect(placings).toBe(0);
  });

  it('shows its four steps, then the one in focus alone', () => {
    const opacities = () => all('.step').map(({ style }) => style.opacity);
    show();
    expect(opacities()).toEqual(['1', '1', '1', '1']);

    scroll(0);
    expect(opacities()).toEqual(['1', '0', '0', '0']);

    scroll(HOLD + MOVE);
    expect(opacities()).toEqual(['0', '1', '0', '0']);

    scroll(TOUR_SCREENS);
    expect(opacities()).toEqual(['0', '0', '0', '1']);
  });

  it.each([
    ['', false],
    [', with less motion too', true],
  ])('places a card from the start for what it will grow as it plays%s', (_, reduced) => {
    screen.set('(prefers-reduced-motion: reduce)', reduced);
    toGrow = 300;
    show();

    scroll(3 * (HOLD + MOVE));
    vi.advanceTimersByTime(3000);

    const grown = { ...SCREEN, cardHeights: [300, 301, 302, 603] };
    const moment = momentAt(3 * (HOLD + MOVE), TOP / size.height);
    expect(places()).toEqual(placesOf(rowAt(grown, moment, [0, 0, 0, 1])));
  });

  describe('with a card that grows as it plays', () => {
    const SHORT = { ...SCREEN, cardHeights: [600, 301, 302, 303] };
    const TALL = { ...SCREEN, cardHeights: [900, 301, 302, 303] };

    function become(screen: RowScreen): void {
      size = screen;
      observer.draw();
      frame();
    }

    // The card's place is its tallest's, and it is drawn as tall as it is.
    function expectPlacedBy(screen: RowScreen): void {
      const tallest = rowAt(screen, momentAt(0, top / size.height), [1, 0, 0, 0]);
      expect(places()).toEqual(placesOf(tallest));
      expect(boxes()).toEqual(boxesOf(tallest));
    }

    beforeEach(() => {
      size = SHORT;
      show();
      scroll(0);
      vi.advanceTimersByTime(3000);
      expectPlacedBy(SHORT);
    });

    it('takes it to where it fits, gliding', () => {
      const before = places()[0];

      become(TALL);
      expect(places()[0]).toBe(before);
      frame();
      expect([before, placesOf(rowAt(TALL, momentAt(0, 1)))[0]]).not.toContain(places()[0]);

      vi.advanceTimersByTime(3000);
      expectPlacedBy(TALL);
      placings = 0;
      vi.advanceTimersByTime(3000);
      expect(placings).toBe(0);
    });

    it('leaves it there when it shrinks back', () => {
      become(TALL);
      vi.advanceTimersByTime(3000);

      become(SHORT);
      vi.advanceTimersByTime(3000);

      expectPlacedBy(TALL);
    });

    it('places it anew when the cards get another width', () => {
      become(TALL);
      vi.advanceTimersByTime(3000);
      const narrow = { ...SHORT, cardWidth: 500 };

      become(narrow);

      expectPlacedBy(narrow);
    });

    it('takes it there at once with less motion, and leaves it there too', () => {
      screen.set('(prefers-reduced-motion: reduce)', true);

      become(TALL);
      expectPlacedBy(TALL);
      placings = 0;
      become(SHORT);
      expectPlacedBy(TALL);
      vi.advanceTimersByTime(500);
      expect(placings).toBe(1);
    });
  });

  it.each([
    [2, { '(max-width: 319.98px)': true }],
    [3, {}],
    [4, { '(min-width: 650px)': true }],
  ])(
    'looks at the last of the %i columns of hours on screen at rest, also when others are',
    (count, queries) => {
      installTestScreen(queries);
      show();
      const columns = all('app-times-demo .column');

      for (const [place, column] of columns.entries()) {
        column.toggleAttribute('inert', place < columns.length - count);
      }

      const lens = fixture.debugElement.queryAll(By.directive(CardLens))[2]!;
      const { focus } = (lens.componentInstance as CardLens).shot();
      expect((lens.nativeElement as HTMLElement).querySelector(focus)).toBe(
        columns[count - 1]!.querySelector('app-column-header'),
      );
    },
  );

  it('shrinks a card that stops playing', () => {
    show();
    scroll(0);
    vi.advanceTimersByTime(3000);

    scroll(HOLD + MOVE / 2);
    vi.advanceTimersByTime(3000);

    expect(boxes()).toEqual(boxesOf(row(HOLD + MOVE / 2)));
    expect(pushes()).toEqual([0, 0, 0, 0]);
  });

  it('has its cards at their own size all along with less motion', () => {
    screen.set('(prefers-reduced-motion: reduce)', true);
    show();

    scroll(-0.4);
    expect(boxes()).toEqual(boxesOf(row(-0.4, [1, 1, 1, 1])));
    expect(pushes()).toEqual(pushesOf(row(-0.4, [1, 1, 1, 1])));
    scroll(0);
    expect(boxes()).toEqual(boxesOf(row(0, [1, 1, 1, 1])));
    expect(boxes()[0]!.width).toBe(630);
    placings = 0;
    vi.advanceTimersByTime(3000);
    expect(placings).toBe(0);
  });

  it('goes from one step to the next', () => {
    show();

    scroll(HOLD + MOVE / 2);
    expect(turns()).toEqual(['pause', 'pause', 'rest', 'rest']);
    expect(pills()).toEqual(['paso 1', 'paso 2', 'paso 3', 'paso 4']);

    scroll(HOLD + MOVE);
    expect(places()).toEqual(placesOf(row(HOLD + MOVE)));
    expect(turns()).toEqual(['rest', 'play', 'rest', 'rest']);
    expect(all('.step').map(({ style }) => style.zIndex)).toEqual(['0', '5', '0', '0']);

    scroll(3 * (HOLD + MOVE));
    expect(turns()).toEqual(['rest', 'rest', 'rest', 'play']);
  });

  it("turns a step's pill as its card comes close to the focus", () => {
    show();
    // Opening over 800 px: how far it has opened is `t²(3 - 2t)`.
    scroll((-0.44 * TOP) / 900);
    expect(pills()[0]).toBe('paso 1');

    scroll((-0.43 * TOP) / 900);
    clock.advance(700);
    expect(pills()[0]).toBe('Ponle nombre');
  });

  it('says with dots which step it is at, while it stays on the screen', () => {
    show();
    const dots = (): string =>
      all('.dot')
        .map((dot) => (dot.classList.contains('current') ? 'o' : '.'))
        .join('');
    const shown = (): boolean => one('.dots').classList.contains('shown');

    scroll((-0.5 * TOP) / 900);
    expect(shown()).toBe(false);
    scroll((-0.49 * TOP) / 900);
    expect(shown()).toBe(true);
    expect(dots()).toBe('o...');
    scroll(HOLD + MOVE * 0.49);
    expect(dots()).toBe('o...');
    scroll(HOLD + MOVE * 0.51);
    expect(dots()).toBe('.o..');

    scroll(TOUR_SCREENS - 1);
    expect(dots()).toBe('...o');
    expect(shown()).toBe(true);
    scroll(TOUR_SCREENS - 1 + 4 / 900);
    expect(shown()).toBe(true);
    scroll(TOUR_SCREENS - 1 + 5 / 900);
    expect(shown()).toBe(false);
    expect(dots()).toBe('...o');
  });

  it('fades its last card out as it leaves with the page', () => {
    const opacity = (): number => Number(cards()[3]!.style.opacity);
    show();
    expect(opacity()).toBe(1);

    scroll(TOUR_SCREENS - 1 + 0.6);
    expect(opacity()).toBe(1);
    scroll(TOUR_SCREENS - 1 + 0.74);
    expect(opacity()).toBe(0.5);
    scroll(TOUR_SCREENS - 1 + 0.88);
    expect(opacity()).toBe(0);

    scroll(TOUR_SCREENS - 1);
    expect(opacity()).toBe(1);
  });

  it('is placed again when the screen changes', () => {
    show();
    size = { ...SCREEN, width: 800 };

    window.dispatchEvent(new Event('resize'));
    frame();

    expect(places()).toEqual(placesOf(row(-TOP / 900)));
  });

  it.each(['.stage', '.step > div'])('is placed again when its %s changes', (selector) => {
    const observed = vi.spyOn(window.ResizeObserver.prototype, 'observe');
    show();
    expect(observed).toHaveBeenCalledWith(one(selector));
    size = { ...SCREEN, cardHeights: [400, 400, 400, 900] };

    observer.draw();
    frame();

    expect(boxes()).toEqual(boxesOf(row(-TOP / 900)));
  });

  it('is placed once a frame, however much it scrolls', () => {
    show();
    placings = 0;

    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));
    frame();

    expect(placings).toBe(1);
  });

  it('waits to be placed until its cards are laid out', () => {
    size = { ...SCREEN, cardWidth: 0 };
    show();
    expect(places()).toEqual(['', '', '', '']);
    expect(boxes()[0]!.width).toBeNaN();

    size = SCREEN;
    observer.draw();
    frame();

    expect(places()).toEqual(placesOf(row(-TOP / 900)));
  });

  it('follows nothing once it goes', () => {
    const asked = vi.spyOn(window, 'requestAnimationFrame');
    const forgotten = vi.spyOn(window, 'cancelAnimationFrame');
    const observed = vi.spyOn(window.ResizeObserver.prototype, 'observe');
    const disconnected = vi.spyOn(window.ResizeObserver.prototype, 'disconnect');
    show();
    window.dispatchEvent(new Event('scroll'));
    const frame = asked.mock.results.at(-1)!.value as number;
    fixture.destroy();
    placings = 0;

    vi.advanceTimersToNextFrame();
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersToNextFrame();

    expect(placings).toBe(0);
    expect(forgotten).toHaveBeenCalledWith(frame);
    const observers = observed.mock.contexts.filter((_, call) =>
      observed.mock.calls[call]![0].matches('.stage'),
    );
    for (const each of observers) expect(disconnected.mock.contexts).toContain(each);
  });

  it('says how green the page is by how far it has come', () => {
    show();
    expect(fixture.componentInstance.green()).toBe(0);

    scroll(-0.3);
    expect(fixture.componentInstance.green()).toBeCloseTo(greenAt(-0.3, TOP / 900));
    scroll(0);
    expect(fixture.componentInstance.green()).toBe(1);
  });

  it('starts where its first card plays, gliding there, with the focus', () => {
    show();
    const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const focused = vi.spyOn(HTMLElement.prototype, 'focus');
    top = TOP + 0.4;
    setWindow('scrollY', 100);

    fixture.componentInstance.start();

    expect(scrolled.mock.calls).toEqual([[{ top: TOP + 1, behavior: 'smooth' }]]);
    expect(document.activeElement).toBe(one('section'));
    expect(focused).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('starts at once with less motion', () => {
    screen.set('(prefers-reduced-motion: reduce)', true);
    show();
    const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    fixture.componentInstance.start();

    expect(scrolled.mock.calls).toEqual([[{ top: TOP + 1, behavior: 'instant' }]]);
  });

  describe('in a browser that plays moves from the scroll', () => {
    let played: Played[];

    beforeEach(() => {
      played = [];
      class TestTimeline {
        readonly source: unknown;

        constructor(options: ScrollTimelineOptions) {
          this.source = options.source;
        }
      }
      Object.assign(window, { ScrollTimeline: TestTimeline });
      Element.prototype.animate = function (
        this: Element,
        keyframes: PropertyIndexedKeyframes,
        options: KeyframeAnimationOptions,
      ): Animation {
        const cancel = vi.fn<() => void>();
        played.push({ element: this, keyframes, options, cancel });
        const animation: Partial<Animation> = { cancel };
        return animation as Animation;
      };
    });

    it('leaves the opening to the browser, from the top of the page to its own', () => {
      show();

      const from = rowAt(size, { open: 0, focus: 0 });
      const to = rowAt(size, { open: 1, focus: 0 });
      expect(played.map(({ element }) => element)).toEqual([...all('.step'), one('.band')]);
      expect(played.map(({ keyframes }) => keyframes)).toEqual([
        ...placesOf(from).map((place, step) => ({ transform: [place, placesOf(to)[step]] })),
        { opacity: [1, 0, 0], offset: [0, 0.7, 1] },
      ]);
      for (const { options } of played) {
        expect(options).toMatchObject({
          timeline: { source: document.documentElement },
          rangeEnd: '800px',
          easing: 'cubic-bezier(0.33333, 0, 0.66667, 1)',
          fill: 'both',
        });
      }
    });

    it('does not start it again as the page scrolls', () => {
      show();

      scroll(-0.5);
      scroll(0);

      expect(played).toHaveLength(5);
      expect(played[0]!.cancel).not.toHaveBeenCalled();
    });

    it('starts it again when its ends change', () => {
      show();
      size = { ...SCREEN, width: 800 };

      window.dispatchEvent(new Event('resize'));
      frame();

      expect(played).toHaveLength(10);
      for (const { cancel } of played.slice(0, 5)) expect(cancel).toHaveBeenCalledOnce();
      for (const { cancel } of played.slice(5)) expect(cancel).not.toHaveBeenCalled();
    });

    it('takes the steps back once the first one leaves the focus, until it is there again', () => {
      show();

      scroll(HOLD + 0.1);
      expect(played).toHaveLength(5);
      for (const { cancel } of played) expect(cancel).toHaveBeenCalledOnce();

      scroll(HOLD);
      expect(played).toHaveLength(10);
    });
  });
});
