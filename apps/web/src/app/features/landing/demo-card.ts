import type {
  ElementRef} from '@angular/core';
import {
  Component,
  DestroyRef,
  afterNextRender,
  afterRenderEffect,
  contentChild,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';

const START_MS = 150;
const LOOP_PAUSE_MS = 900;
const PRESS_MS = 140;
const REST_FADE_MS = 500;

/** What a wait of a run that was stopped rejects with. */
const STOPPED = Symbol('stopped');

/** `rest`: what the card shows as a tile. `pause`: as it is, on its way from or to a tile. */
export type Turn = 'play' | 'pause' | 'rest';

/** Where in an element's box, as shares of its width and height. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** What a demo's script can do; once the demo stops, whatever it waits for never comes. */
export interface Actor {
  wait(ms: number): Promise<void>;
  /** Gives `write` the text so far, a letter more each time, about `msPerLetter` apart. */
  type(text: string, write: (soFar: string) => void, msPerLetter: number): Promise<void>;
  moveTo(target: Element, spot?: Spot, ms?: number): Promise<void>;
  /** The pointer goes down and stays down, for a drag. */
  down(): Promise<void>;
  up(): Promise<void>;
  /** Moves to the target and presses it; what the press does is the script's own next line. */
  click(target: Element, spot?: Spot): Promise<void>;
}

/** What a `DemoCard` holds: a component that provides itself as this. */
export abstract class Demo {
  /** Puts what it shows back in its first state. */
  abstract reset(): void;
  /** Does what a person would do on it. */
  abstract play(actor: Actor): Promise<void>;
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
  template: `<div #face class="face" inert aria-hidden="true">
    <ng-content />
    <div #pointer class="pointer"></div>
  </div>`,
})
export class DemoCard {
  readonly turn = input.required<Turn>();

  private readonly demo = contentChild.required(Demo);
  private readonly face = viewChild.required<ElementRef<HTMLElement>>('face');
  private readonly pointer = viewChild.required<ElementRef<HTMLElement>>('pointer');
  private run: Run | null = null;
  private rested = true;

  constructor() {
    afterNextRender(() => {
      untracked(this.demo).reset();
      const card = this.face().nativeElement;
      this.pointer().nativeElement.style.transform = translate(
        card.offsetWidth * 0.72,
        card.offsetHeight + 30,
      );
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
    this.pointer().nativeElement.classList.remove('shown', 'down');
  }

  private rest(): void {
    if (this.rested) return;
    this.rested = true;
    const card = this.face().nativeElement;
    const before = card.cloneNode(true) as HTMLElement;
    before.classList.add('before');
    this.demo().reset();
    card.after(before);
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
    const card = this.face().nativeElement;
    const pointer = this.pointer().nativeElement;
    const wait = (ms: number): Promise<void> =>
      new Promise((resolve, reject) => {
        setTimeout(() => {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- it tells a stop from an error
          if (run.stopped) reject(STOPPED);
          else resolve();
        }, ms);
      });
    const moveTo = async (
      target: Element,
      spot: Spot = { x: 0.5, y: 0.5 },
      ms = 650,
    ): Promise<void> => {
      // The card may be drawn at another size: back to its own pixels.
      const box = card.getBoundingClientRect();
      const scale = box.width / card.offsetWidth || 1;
      const at = target.getBoundingClientRect();
      pointer.classList.add('shown');
      // The first is the move's, the second its fade's.
      pointer.style.transitionDuration = `${ms}ms, 250ms`;
      pointer.style.transform = translate(
        (at.left + at.width * spot.x - box.left) / scale,
        (at.top + at.height * spot.y - box.top) / scale,
      );
      await wait(ms);
    };
    const down = async (): Promise<void> => {
      pointer.classList.add('down');
      await wait(PRESS_MS);
    };
    const up = async (): Promise<void> => {
      pointer.classList.remove('down');
      await wait(PRESS_MS);
    };
    return {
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
      async click(target, spot) {
        await moveTo(target, spot);
        await down();
        await up();
      },
    };
  }
}

function translate(x: number, y: number): string {
  return `translate(${x}px, ${y}px)`;
}
