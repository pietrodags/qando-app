import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  type Signal,
  afterNextRender,
  afterRenderEffect,
  contentChild,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { HOLD_MS } from '../../shared/ui/long-press';
import { Motion } from '../../shared/ui/motion';
import { CardLens } from './card-lens';
import { Hand, type Spot } from './hand';
import { lessMotion } from './less-motion';

const START_MS = 150;
const LOOP_PAUSE_MS = 900;
const PRESS_MS = 140;
const SAID_MS = 2200;
const SLIDE_MS = 3000;

const STOPPED = Symbol('stopped');

/** `rest`: what the card shows as a tile. `pause`: as it is. */
export type Turn = 'play' | 'pause' | 'rest';

/** What a demo's script can do; once the demo stops, whatever it waits for rejects and ends it. */
export interface Actor {
  wait(ms: number): Promise<void>;
  /**
   * Tells what the hand does next, by its name among the phrases of its step in the catalogue,
   * once the last one has been there long enough to be read.
   */
  say(phrase: string): Promise<void>;
  type(text: string, write: (soFar: string) => void, msPerLetter: number): Promise<void>;
  readonly touch: boolean;
  moveTo(target: Element, spot?: Spot, ms?: number): Promise<void>;
  down(): Promise<void>;
  up(): Promise<void>;
  click(target: Element, spot?: Spot, ms?: number): Promise<void>;
  drag(from: Element, to: Element, ms: number, spot?: Spot): Promise<void>;
  /** Makes a change that shows something else whole: it fades to it, the hand gone. */
  fadeTo(change: () => void, ms?: number): void;
}

export interface Slide {
  /** As for `Actor.say`. */
  readonly phrase: string;
  show(): void;
}

/** What a `DemoCard` holds: a component that provides itself as this. */
export abstract class Demo {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Whether what it shows is a card itself, which takes the place of the one that holds it. */
  readonly ownCard: Signal<boolean> = signal(false).asReadonly();

  /** As each play starts. */
  abstract reset(): void;
  /** As the card's tile shows it. */
  rest(): void {
    this.reset();
  }
  abstract play(actor: Actor): Promise<void>;
  /** What it tells, in stills that pass one after another: its play with less motion. */
  abstract readonly slides: readonly Slide[];
  /** What is told of its hand until it `say`s another. */
  firstPhrase(): string {
    return 'asks';
  }

  protected part(selector: string): HTMLElement {
    const part = this.find(selector);
    if (part === null) throw new Error(`The demo has no ${selector}`);
    return part;
  }

  protected find(selector: string): HTMLElement | null {
    return this.host.querySelector<HTMLElement>(selector);
  }
}

interface Run {
  stopped: boolean;
}

/**
 * A card of the app, with a `Demo` in it that plays again and again while it has its turn, as a
 * person would use it, with a drawn pointer. With less motion it passes the demo's slides instead.
 */
@Component({
  selector: 'app-demo-card',
  styleUrl: './demo-card.scss',
  // The app's own handlers of a press anywhere on the page are the visitor's, not the demo's.
  template: `<div
    #face
    class="face"
    [class.bare]="demo().ownCard()"
    inert
    aria-hidden="true"
    (pointerdown)="$event.stopPropagation()"
    (pointerup)="$event.stopPropagation()"
    (pointercancel)="$event.stopPropagation()"
    (click)="$event.stopPropagation()"
    (touchstart)="$event.stopPropagation()"
    (touchmove)="$event.stopPropagation()"
    (touchend)="$event.stopPropagation()"
    (touchcancel)="$event.stopPropagation()"
  >
    <ng-content />
    <div class="pointer"></div>
  </div>`,
  providers: [Hand, { provide: DOCUMENT, useFactory: () => inject(Hand).page }],
})
export class DemoCard {
  readonly turn = input.required<Turn>();

  protected readonly demo = contentChild.required(Demo);
  private readonly face = viewChild.required<ElementRef<HTMLElement>>('face');
  private readonly motion = inject(Motion);
  private readonly hand = inject(Hand);
  private readonly lens = inject(CardLens, { optional: true });
  private run: Run | null = null;
  private rested = true;
  private readonly phrase = signal<string>('asks');
  private saidAt = 0;
  readonly says = this.phrase.asReadonly();

  constructor() {
    afterNextRender(() => {
      untracked(() => {
        this.showAtRest();
      });
      this.hand.park();
    });
    afterRenderEffect(() => {
      const turn = this.turn();
      untracked(() => {
        if (turn === 'play') this.play();
        else this.stop();
        if (turn === 'rest') this.rest();
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.stop();
    });
  }

  /**
   * How much taller than now it will be as its demo plays, in pixels: once still, and with what is
   * yet to come, which the demo keeps the size of in an unseen box: `.to-come` in the card, or
   * `.card-to-come`, a card that takes its place.
   */
  toGrow(): number {
    const face = this.face().nativeElement;
    const toCome = face.querySelector<HTMLElement>('.to-come');
    const cardToCome = face.querySelector<HTMLElement>('.card-to-come');
    const own = this.motion.growth(face) + (toCome?.offsetHeight ?? 0);
    return cardToCome ? Math.max(own, cardToCome.offsetHeight - face.offsetHeight) : own;
  }

  private play(): void {
    if (this.run !== null) return;
    const run = { stopped: false };
    this.run = run;
    const playing = lessMotion() ? this.passSlides(run) : this.loop(run);
    playing.catch((error: unknown) => {
      if (error !== STOPPED) throw error;
    });
  }

  private stop(): void {
    if (this.run === null) return;
    this.run.stopped = true;
    this.run = null;
    this.hand.withdraw();
    const face = this.face().nativeElement;
    for (const animation of face.getAnimations({ subtree: true })) {
      if (animation.effect?.getTiming().iterations === Infinity) animation.pause();
    }
  }

  private rest(): void {
    if (this.rested) return;
    this.rested = true;
    this.fadeTo(() => {
      this.showAtRest();
    });
  }

  private fadeTo(change: () => void, ms?: number): void {
    this.hand.withdraw();
    if (this.lens) this.lens.dissolve(change, ms);
    else change();
  }

  private showAtRest(): void {
    const demo = this.demo();
    demo.rest();
    this.say(demo.firstPhrase());
  }

  private say(phrase: string): void {
    this.phrase.set(phrase);
    this.saidAt = performance.now();
  }

  private async loop(run: Run): Promise<void> {
    const actor = this.actorOf(run);
    const demo = this.demo();
    for (;;) {
      if (this.rested) demo.reset();
      else {
        this.fadeTo(() => {
          demo.reset();
        });
      }
      this.rested = false;
      this.say(demo.firstPhrase());
      await actor.wait(START_MS);
      await demo.play(actor);
      this.hand.withdraw();
      await actor.wait(LOOP_PAUSE_MS);
    }
  }

  private async passSlides(run: Run): Promise<void> {
    const { slides } = this.demo();
    if (slides.length === 0) return;
    this.rested = false;
    for (;;) {
      for (const slide of slides) {
        this.fadeTo(() => {
          slide.show();
        });
        this.say(slide.phrase);
        await this.wait(run, SLIDE_MS);
      }
    }
  }

  private wait(run: Run, ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (run.stopped) {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
          reject(STOPPED);
        } else resolve();
      }, ms);
    });
  }

  private actorOf(run: Run): Actor {
    const hand = this.hand;
    const wait = (ms: number): Promise<void> => this.wait(run, ms);
    const moveTo = async (
      target: Element,
      spot: Spot = { x: 0.5, y: 0.5 },
      ms = 650,
    ): Promise<void> => {
      hand.moveTo(target, spot, ms);
      await wait(ms);
      hand.arrive();
    };
    const down = async (): Promise<void> => {
      hand.press();
      await wait(PRESS_MS);
    };
    const up = async (): Promise<void> => {
      hand.release();
      await wait(PRESS_MS);
    };
    return {
      touch: hand.touch,
      wait,
      fadeTo: (change, ms) => {
        this.fadeTo(change, ms);
      },
      say: async (phrase) => {
        await wait(this.saidAt + SAID_MS - performance.now());
        this.say(phrase);
      },
      moveTo,
      down,
      up,
      async type(text, write, msPerLetter) {
        for (let letters = 1; letters <= text.length; letters++) {
          write(text.slice(0, letters));
          await wait(msPerLetter * (0.6 + Math.random() * 0.8));
        }
      },
      async click(target, spot, ms) {
        await moveTo(target, spot, ms);
        await down();
        await up();
      },
      async drag(from, to, ms, spot) {
        await moveTo(from, spot, 480);
        await down();
        if (hand.touch) await wait(HOLD_MS);
        await moveTo(to, spot, ms);
        await wait(PRESS_MS);
        await up();
      },
    };
  }
}
