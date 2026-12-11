import type { ElementRef } from '@angular/core';
import {
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { CardLens } from './card-lens';
import { ClearCorners } from './clear-corners';
import { DatesDemo } from './dates-demo';
import { DemoCard, type Turn } from './demo-card';
import { DetailsDemo } from './details-demo';
import { Enters } from './entrance';
import { FinishDemo } from './finish-demo';
import { type Shot, px } from './lens-pose';
import { lessMotion } from './less-motion';
import { StepPill } from './step-pill';
import { Swell } from './swell';
import { Tallest } from './tallest';
import { LAST_COLUMN, TimesDemo } from './times-demo';
import {
  BAND_GONE_BY,
  OPENING_EASE,
  type Row,
  type RowScreen,
  type RowStep,
  TOUR_SCREENS,
  fadedAt,
  greenAt,
  momentAt,
  rowAt,
} from './tour-row';

const ASKS_FROM = 0.6;
const END_SLACK = 4;
const STACK = 5;

interface Step {
  readonly key: 'details' | 'dates' | 'times' | 'finish';
  readonly shot: Shot;
}

const STEPS: readonly Step[] = [
  {
    key: 'details',
    shot: {
      focus: '.question',
      nudge: { x: 0.015, y: 0.04 },
      at: 0.42,
      zoom: 1.12,
      tilt: { x: 30, y: -22, z: -31 },
      distance: 1.4,
    },
  },
  {
    key: 'dates',
    shot: {
      focus: '.weekdays',
      nudge: { x: 0.25, y: 0.17 },
      at: 0.4,
      zoom: 1.12,
      tilt: { x: 42, y: 14, z: -13 },
      distance: 1.3,
    },
  },
  {
    key: 'times',
    shot: {
      focus: LAST_COLUMN,
      nudge: { x: -0.05, y: 0.13 },
      at: 0.42,
      zoom: 1.2,
      tilt: { x: 40, y: -12, z: -24 },
      distance: 1.4,
    },
  },
  {
    key: 'finish',
    shot: {
      focus: '.nav-button, app-create-done .link',
      nudge: { x: -0.11, y: -0.1 },
      at: 0.44,
      zoom: 1.08,
      tilt: { x: 40, y: 20, z: -20 },
      distance: 1.3,
    },
  },
];

interface Opening {
  readonly key: string;
  readonly moves: readonly Animation[];
}

/**
 * How an event is made, step by step: the page's scroll brings each step's card into focus, where
 * it plays what a person would do on it.
 */
@Component({
  selector: 'app-tour',
  imports: [
    CardLens,
    ClearCorners,
    DatesDemo,
    DemoCard,
    DetailsDemo,
    Enters,
    FinishDemo,
    StepPill,
    TimesDemo,
    TranslocoPipe,
  ],
  styleUrl: './tour.scss',
  templateUrl: './tour.html',
})
export class Tour {
  private readonly greenness = signal<number>(0);
  /** How green the page's background is, from 0 to 1. */
  readonly green = this.greenness.asReadonly();

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly band = viewChild.required<ElementRef<HTMLElement>>('band');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly places = viewChildren<ElementRef<HTMLElement>>('step');
  private readonly lenses = viewChildren(CardLens);
  private readonly cards = viewChildren<ElementRef<HTMLElement>>('card');
  private readonly demos = viewChildren(DemoCard);
  private readonly swells = STEPS.map(() => new Swell());
  private readonly tallest = new Tallest();
  private frame: number | null = null;
  private opening: Opening = { key: '', moves: [] };

  protected readonly steps = STEPS;
  protected readonly dealtAt = [0.56, 0.5, 0.5, 0.56];
  protected readonly height = `${TOUR_SCREENS * 100}svh`;
  private readonly scrolledTo = signal<readonly Turn[]>(
    STEPS.map(() => 'rest'),
    { equal: (a, b) => a.join() === b.join() },
  );
  protected readonly paused = signal<boolean>(false);
  protected readonly turns = computed<readonly Turn[]>(() =>
    this.scrolledTo().map((turn) => (turn === 'play' && this.paused() ? 'pause' : turn)),
  );
  protected readonly asking = signal<number | null>(null);
  protected readonly current = signal<number>(0);
  protected readonly dotted = signal<boolean>(false);
  protected readonly pausable = signal<boolean>(false);

  constructor() {
    const listening = new AbortController();
    const observer = new ResizeObserver(this.placeSoon);
    afterNextRender(() => {
      const options = { passive: true, signal: listening.signal };
      window.addEventListener('scroll', this.placeSoon, options);
      window.addEventListener('resize', this.placeSoon, options);
      for (const { nativeElement } of [this.stage(), ...this.cards()]) {
        observer.observe(nativeElement);
      }
      this.place();
    });
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
      observer.disconnect();
      if (this.frame !== null) cancelAnimationFrame(this.frame);
    });
  }

  /** Glides the page to where the first step plays, at once with less motion. */
  start(): void {
    // A pixel in: a screen whose pixels are a fraction of these may stop short of where it plays.
    window.scrollTo({ top: this.top() + 1, behavior: lessMotion() ? 'instant' : 'smooth' });
    this.section().nativeElement.focus({ preventScroll: true });
  }

  // On the page. Whole, or its fraction could differ from one frame to the next.
  private top(): number {
    return Math.round(this.section().nativeElement.getBoundingClientRect().top + window.scrollY);
  }

  private readonly placeSoon = (): void => {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = null;
      this.place();
    });
  };

  private place(): void {
    const measured = this.measure();
    if (measured.cardWidth === 0) return;
    const screen = { ...measured, cardHeights: this.heightsFor(measured) };
    const top = this.top();
    const screens = (window.scrollY - top) / screen.height;
    const opening = top / screen.height;
    const moment = momentAt(screens, opening);
    const { open, focus } = moment;
    const turns = rowAt(screen, moment).steps.map(({ morph }) => turnAt(morph));
    const row = rowAt(screen, moment, this.swelled(turns));

    this.playOpening(focus === 0 ? screen : null, top);
    this.draw(row, measured, focus);
    const last = this.cards().at(-1)?.nativeElement.style;
    const faded = fadedAt(screens);
    if (last) last.opacity = String(Number((1 - faded).toFixed(3)));

    const nearest = Math.round(focus);
    const come = (1 - Math.abs(nearest - focus)) * open;
    this.scrolledTo.set(turns);
    this.asking.set(come > ASKS_FROM ? nearest : null);
    this.current.set(nearest);
    const left = (screens - (TOUR_SCREENS - 1)) * screen.height;
    this.dotted.set(open > 0.5 && left <= END_SLACK);
    this.pausable.set(open > 0.5 && faded < 1);
    this.greenness.set(Number(greenAt(screens, opening).toFixed(3)));
  }

  private heightsFor({ cardHeights, cardWidth }: RowScreen): readonly number[] {
    const demos = this.demos();
    const grown = cardHeights.map((height, card) => height + (demos[card]?.toGrow() ?? 0));
    const gliding = this.tallest.follow(grown, cardWidth, performance.now());
    if (lessMotion()) return this.tallest.most;
    if (gliding) this.placeSoon();
    return this.tallest.heights;
  }

  private swelled(turns: readonly Turn[]): number[] {
    if (lessMotion()) return turns.map(() => 1);
    const now = performance.now();
    const moving = this.swells.map((swell, step) => swell.follow(turns[step] === 'play', now));
    if (moving.includes(true)) this.placeSoon();
    return this.swells.map(({ at }) => at);
  }

  private measure(): RowScreen {
    const { clientWidth, clientHeight } = this.stage().nativeElement;
    const cards = this.cards().map(({ nativeElement }) => nativeElement);
    return {
      width: clientWidth,
      height: clientHeight,
      headingHeight: this.heading().nativeElement.offsetHeight,
      cardWidth: cards[0]?.offsetWidth ?? 0,
      cardTop: cards[0]?.offsetTop ?? 0,
      cardHeights: cards.map(({ offsetHeight }) => offsetHeight),
    };
  }

  private draw(row: Row, { cardWidth, cardHeights }: RowScreen, focus: number): void {
    const section = this.section().nativeElement.style;
    const lift = `${-Math.round(row.lift)}px`;
    if (section.marginTop !== lift) {
      section.marginTop = lift;
      // It has moved the tour.
      this.placeSoon();
    }
    this.heading().nativeElement.style.top = px(row.headingTop);
    const band = this.band().nativeElement.style;
    band.top = px(row.band.top);
    band.height = px(row.band.height);
    band.opacity = String(row.band.opacity);
    row.steps.forEach((step, index) => {
      const place = this.places()[index]?.nativeElement.style;
      if (place) {
        place.transform = placeOf(step);
        // Apart from the place, which the browser may be playing from the scroll.
        place.translate = px(step.push);
        place.opacity = String(Number(step.opacity.toFixed(3)));
        place.zIndex = String(Math.round((1 - Math.min(Math.abs(index - focus), 1)) * STACK));
      }
      this.lenses()[index]?.show({
        morph: step.morph,
        tile: step.tile,
        whole: step.whole,
        width: cardWidth,
        height: cardHeights[index] ?? 0,
      });
    });
  }

  /**
   * As the row opens its stage is still going up with the page, which the browser scrolls a frame
   * ahead of this script: steps that the script alone moves shake against it. A browser that can
   * play a move from the scroll plays the opening itself, over what `draw` writes.
   */
  private playOpening(screen: RowScreen | null, top: number): void {
    if (!('ScrollTimeline' in window)) return;
    const ends = screen && [0, 1].map((open) => rowAt(screen, { open, focus: 0 }));
    const places = ends?.map(({ steps }) => steps.map(placeOf)) ?? [];
    const key = screen === null ? '' : JSON.stringify([top, places]);
    if (key === this.opening.key) return;
    for (const move of this.opening.moves) move.cancel();
    this.opening = { key, moves: [] };
    if (key === '') return;
    const timing: KeyframeAnimationOptions = {
      timeline: new ScrollTimeline({ source: document.documentElement }),
      rangeEnd: `${top}px`,
      easing: OPENING_EASE,
      fill: 'both',
    };
    const [closed, opened] = places;
    this.opening = {
      key,
      moves: [
        ...this.places().map(({ nativeElement }, index) =>
          nativeElement.animate(
            { transform: [closed?.[index] ?? '', opened?.[index] ?? ''] },
            timing,
          ),
        ),
        this.band().nativeElement.animate(
          { opacity: [1, 0, 0], offset: [0, BAND_GONE_BY, 1] },
          timing,
        ),
      ],
    };
  }
}

function placeOf({ x, y }: RowStep): string {
  return `translate(${px(x)}, ${px(y)})`;
}

function turnAt(morph: number): Turn {
  if (morph === 1) return 'play';
  return morph === 0 ? 'rest' : 'pause';
}
