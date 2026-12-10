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
import { Hand, type Spot } from './hand';

const START_MS = 150;
const LOOP_PAUSE_MS = 900;
const PRESS_MS = 140;
const REST_FADE_MS = 500;

const STOPPED = Symbol('stopped');

/** `rest`: what the card shows as a tile. `pause`: as it is, on its way from or to a tile. */
export type Turn = 'play' | 'pause' | 'rest';

/** What a demo's script can do; once the demo stops, whatever it waits for rejects and ends it. */
export interface Actor {
  wait(ms: number): Promise<void>;
  type(text: string, write: (soFar: string) => void, msPerLetter: number): Promise<void>;
  readonly touch: boolean;
  moveTo(target: Element, spot?: Spot, ms?: number): Promise<void>;
  down(): Promise<void>;
  up(): Promise<void>;
  click(target: Element, spot?: Spot, ms?: number): Promise<void>;
  drag(from: Element, to: Element, ms: number, spot?: Spot): Promise<void>;
}

/** What a `DemoCard` holds: a component that provides itself as this. */
export abstract class Demo {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Whether what it shows is a card itself, which takes the place of the one that holds it. */
  readonly ownCard: Signal<boolean> = signal(false).asReadonly();

  /** As each play starts. */
  abstract reset(): void;
  /** As the card's tile shows it, and as it stays with less motion. */
  rest(): void {
    this.reset();
  }
  abstract play(actor: Actor): Promise<void>;
  /** How much taller than now the card will be as it plays, in pixels. */
  toGrow(): number {
    return 0;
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
 * person would use it, with a drawn pointer. With less motion it never plays.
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
  private readonly hand = inject(Hand);
  private run: Run | null = null;
  private rested = true;

  constructor() {
    afterNextRender(() => {
      untracked(this.demo).rest();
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

  private play(): void {
    if (this.run !== null) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const run = { stopped: false };
    this.run = run;
    this.rested = false;
    void this.loop(run);
  }

  private stop(): void {
    if (this.run === null) return;
    this.run.stopped = true;
    this.run = null;
    this.hand.withdraw();
  }

  private rest(): void {
    if (this.rested) return;
    this.rested = true;
    const card = this.face().nativeElement;
    const before = card.cloneNode(true) as HTMLElement;
    before.classList.add('before');
    card.after(before);
    scrollAlike(card, before);
    this.demo().rest();
    const fade = before.animate(
      { opacity: [1, 0] },
      { duration: REST_FADE_MS, easing: 'ease-in-out' },
    );
    const gone = (): void => {
      before.remove();
    };
    fade.finished.then(gone, gone);
  }

  private async loop(run: Run): Promise<void> {
    const actor = this.actorOf(run);
    const demo = this.demo();
    try {
      for (;;) {
        demo.reset();
        await actor.wait(START_MS);
        await demo.play(actor);
        await actor.wait(LOOP_PAUSE_MS);
      }
    } catch (error) {
      if (error !== STOPPED) throw error;
    }
  }

  private actorOf(run: Run): Actor {
    const hand = this.hand;
    const wait = (ms: number): Promise<void> =>
      new Promise((resolve, reject) => {
        setTimeout(() => {
          if (run.stopped) {
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            reject(STOPPED);
          } else resolve();
        }, ms);
      });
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

/** A copy of an element on the page starts with nothing scrolled. */
function scrollAlike(element: Element, copy: Element): void {
  const copies = copy.querySelectorAll('*');
  for (const [place, { scrollTop }] of element.querySelectorAll('*').entries()) {
    copies.item(place).scrollTop = scrollTop;
  }
}
