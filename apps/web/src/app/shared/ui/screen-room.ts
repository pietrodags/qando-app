import {
  DestroyRef,
  type Signal,
  afterNextRender,
  afterRenderEffect,
  inject,
  signal,
} from '@angular/core';
import { Motion } from './motion';
import { StepStack } from './step-stack';

/** CSS selectors of the parts of a step that its room is measured with. */
interface Parts {
  /** Inside `host`; they start at the same height. */
  readonly boxes: string;
  /** What ends the step, below the boxes: inside `host` or around it (the card the step is in). */
  readonly end: string;
  /**
   * Boxes under the boxes whose height, the tallest one's, is left out of what goes below them, as
   * if they were not there, for the page to show them only where the room has some to spare.
   */
  readonly aside?: string;
}

const BOTTOM_ROOM_PX = 10;

/**
 * What the browser's numbers for a box that moves (a card sliding in) may miss a length by: far
 * less than a pixel's 64th, the least the browser lays a box out by.
 */
const NOISE_PX = 0.01;

/**
 * The height, in pixels, that the boxes of a step may take for what ends the step (its buttons) to
 * end above the bottom of the screen with the page scrolled to its top and, in a `StepStack`'s
 * card, the stack still (the steps above folded into their tabs, the card grown from its tab), and
 * every box gliding in the step, or in the card that ends it, still (`Motion`): a card that comes
 * in while the step before it still folds, that grows back from its tab, or whose box glides from
 * the part that was there, gets at once the room it keeps. `null` while `active()` is false or
 * until the parts are first on the page; then kept while they are off it, as for a step moving out
 * of its stack's card, which is what ends it, so that what it holds keeps its shape as it goes.
 * Measured again when a signal read by `active` changes and when the window, the host, anything it
 * is in or the page changes size; the boxes' own height never changes the room they have, so the
 * measure settles. Must be called in an injection context.
 */
export function screenRoom(
  host: HTMLElement,
  parts: Parts,
  active: () => boolean,
): Signal<number | null> {
  const room = signal<number | null>(null);
  const stack = inject(StepStack, { optional: true });
  const motion = inject(Motion);
  const screenHeight = signal(window.innerHeight);
  const layoutChanges = signal(0);

  const resized = (): void => {
    screenHeight.set(window.innerHeight);
  };
  window.addEventListener('resize', resized);
  const observer =
    'ResizeObserver' in window
      ? new ResizeObserver(() => {
          layoutChanges.update((count) => count + 1);
        })
      : undefined;
  // Once on the page: only then is the host inside what holds it. All of it is watched: a late font
  // or a step that folds above this one moves the boxes and changes the size of something there,
  // not always the host's.
  afterNextRender(() => {
    for (let at: Element | null = host; at; at = at.parentElement) observer?.observe(at);
  });
  inject(DestroyRef).onDestroy(() => {
    window.removeEventListener('resize', resized);
    observer?.disconnect();
  });

  // Read last in the render, once what moves parts on the page (a part that goes taken out of the
  // flow) has run: the room is the one the page keeps, given in the same render.
  afterRenderEffect({
    read: () => {
      layoutChanges();
      const screen = screenHeight();
      if (!active()) {
        room.set(null);
        return;
      }
      const measure = (): number | null => roomFor(host, parts, motion, screen);
      const measured = stack ? stack.still(host, measure) : measure();
      if (measured !== null) room.set(measured);
    },
  });
  return room.asReadonly();
}

function roomFor(host: HTMLElement, parts: Parts, motion: Motion, screen: number): number | null {
  const end = host.querySelector(parts.end) ?? host.closest(parts.end);
  if (end === null) return null;
  // A box gliding around the boxes moves what ends the step, not the boxes.
  return motion.still(end.contains(host) ? end : host, () => {
    const boxes = Array.from(host.querySelectorAll(parts.boxes), (box) =>
      box.getBoundingClientRect(),
    );
    const [first] = boxes;
    if (first === undefined) return null;
    const aside = parts.aside === undefined ? [] : Array.from(host.querySelectorAll(parts.aside));
    const asideHeight = Math.max(0, ...aside.map((box) => box.getBoundingClientRect().height));
    const below =
      end.getBoundingClientRect().bottom -
      Math.max(...boxes.map(({ bottom }) => bottom)) -
      asideHeight;
    const top = pageTop(host) + first.top - host.getBoundingClientRect().top;
    return Math.floor(screen - BOTTOM_ROOM_PX - top - below + NOISE_PX);
  });
}

/** How far down the page an element starts, whatever moves it while a step slides in. */
function pageTop(element: HTMLElement): number {
  let top = 0;
  for (let at: Element | null = element; at instanceof HTMLElement; at = at.offsetParent) {
    top += at.offsetTop;
  }
  return top;
}
