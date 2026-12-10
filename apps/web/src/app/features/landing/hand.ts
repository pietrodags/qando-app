import { ElementRef, Injectable, inject } from '@angular/core';
import { TOUCH_QUERY } from '../../shared/ui/screen-matches';

/** Longer than crossing the gap between two hours of a range, or a day on the way to its "+". */
const LINGER_MS = 200;

/** Where in an element's box, as shares of its width and height. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** On the screen, in pixels. */
interface Point {
  readonly x: number;
  readonly y: number;
}

interface Goal {
  readonly target: Element;
  readonly spot: Spot;
}

/**
 * The hand that uses what is in a card for its visitor to see: it moves the card's drawn pointer,
 * and tells what is under it what a mouse would. It finds that by the boxes on the screen: the
 * card is inert, and the browser sees nothing in it. Only for the card that provides it, whose
 * `.face` holds the `.pointer`.
 */
@Injectable()
export class Hand {
  /** The document for what is in the card: it hears this pointer and not the visitor's. */
  readonly page = new CardPage((point) => this.under(point));

  private readonly card = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /**
   * The visitor has no mouse: the hand hovers nothing. Its drags are a mouse's all the same: a
   * finger's begins with a long press, which would make the visitor's phone vibrate.
   */
  readonly touch = window.matchMedia(TOUCH_QUERY).matches;
  private goal: Goal | null = null;
  private at: Point = { x: 0, y: 0 };
  private over: readonly Element[] = [];
  private offSince: number | null = null;
  private pressed: Element | null = null;
  private frame: number | null = null;
  // Looked for once: at each frame every element of the card is told from them.
  private foundFace: HTMLElement | null = null;
  private foundPointer: HTMLElement | null = null;

  /** Puts the pointer, unseen, where its first move starts from. */
  park(): void {
    const { offsetWidth, offsetHeight } = this.face;
    this.draw(offsetWidth * 0.72, offsetHeight + 30);
  }

  /** Sets off to the target, over `ms`; `arrive` ends the move. */
  moveTo(target: Element, spot: Spot, ms: number): void {
    // The card may be drawn at another size: back to its own pixels.
    const box = this.face.getBoundingClientRect();
    const scale = box.width / this.face.offsetWidth || 1;
    const { x, y } = pointOf({ target, spot });
    this.pointer.classList.add('shown');
    // The first is the move's, the second its fade's.
    this.pointer.style.transitionDuration = `${ms}ms, 250ms`;
    this.draw((x - box.left) / scale, (y - box.top) / scale);
    this.goal = { target, spot };
    this.frame ??= requestAnimationFrame(this.follow);
  }

  /** At the end of its move, also when no frame was drawn on the way. */
  arrive(): void {
    this.stopFollowing();
    if (!this.goal) return;
    const at = pointOf(this.goal);
    this.goal = null;
    this.moved(at);
  }

  press(): void {
    this.pointer.classList.add('down');
    this.pressed = this.under(this.at);
    this.tell(this.pressed, 'pointerdown');
    this.touched(this.pressed, 'touchstart');
  }

  release(): void {
    this.pointer.classList.remove('down');
    const pressed = this.pressed;
    const under = this.under(this.at);
    this.pressed = null;
    this.tell(under, 'pointerup');
    this.tell(this.page, 'pointerup');
    this.touched(pressed, 'touchend');
    this.tell(holderOfBoth(pressed, under), 'click');
  }

  withdraw(): void {
    this.stopFollowing();
    this.goal = null;
    this.pointer.classList.remove('shown', 'down');
    if (this.pressed) {
      this.tell(this.pressed, 'pointercancel');
      this.tell(this.page, 'pointercancel');
      this.touched(this.pressed, 'touchcancel');
      this.pressed = null;
    }
    this.hover(null);
  }

  private get face(): HTMLElement {
    this.foundFace ??= this.card.querySelector<HTMLElement>('.face');
    return this.foundFace ?? this.card;
  }

  private get pointer(): HTMLElement {
    this.foundPointer ??= this.card.querySelector<HTMLElement>('.pointer');
    return this.foundPointer ?? this.card;
  }

  private draw(x: number, y: number): void {
    this.pointer.style.transform = `translate(${x}px, ${y}px)`;
  }

  private readonly follow = (): void => {
    // Its dot is drawn around it: its box is the point itself, wherever it is on its way.
    const { left, top } = this.pointer.getBoundingClientRect();
    this.moved({ x: left, y: top });
    this.frame = requestAnimationFrame(this.follow);
  };

  private stopFollowing(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  private moved(at: Point): void {
    this.at = at;
    if (!this.touch) this.hover(this.under(at));
    this.tell(this.page, 'pointermove');
    this.touched(this.pressed, 'touchmove');
  }

  private hover(innermost: Element | null): void {
    const over: Element[] = [];
    for (let at = innermost; at !== null && at !== this.face; at = at.parentElement) {
      if (this.answers(at)) over.push(at);
    }
    const left = this.over.filter((element) => !over.includes(element));
    const entered = over.filter((element) => !this.over.includes(element)).reverse();
    if (left.length > 0 && this.lingers(over)) return;
    this.offSince = null;
    this.over = over;
    for (const element of left) {
      element.classList.remove('pointed');
      this.tell(element, 'pointerleave');
    }
    for (const element of entered) {
      element.classList.add('pointed');
      this.tell(element, 'pointerenter');
    }
  }

  /** Off a range and on it again at once, it would dim and light it: it flickers. */
  private lingers(over: readonly Element[]): boolean {
    if (!this.passing || over.some((element) => element === this.goal?.target)) return false;
    const now = performance.now();
    this.offSince ??= now;
    return now - this.offSince < LINGER_MS;
  }

  /** Not what it only passes over on its way: lit one after another, they look like a flicker. */
  private answers(element: Element): boolean {
    return (
      !this.passing || this.over.includes(element) || element.contains(this.goal?.target ?? null)
    );
  }

  private get passing(): boolean {
    return this.goal !== null && this.pressed === null;
  }

  private under(point: Point): Element | null {
    const elements = Array.from(this.face.querySelectorAll('*')).reverse();
    return elements.find((element) => this.shows(element, point)) ?? null;
  }

  private shows(element: Element, point: Point): boolean {
    if (element === this.pointer || !holds(element, point)) return false;
    const { visibility, pointerEvents } = getComputedStyle(element);
    if (visibility === 'hidden' || pointerEvents === 'none') return false;
    for (let at = element.parentElement; at !== null && at !== this.face; at = at.parentElement) {
      if (getComputedStyle(at).overflow !== 'visible' && !holds(at, point)) return false;
    }
    return true;
  }

  private tell(target: EventTarget | null, type: string): void {
    const { x, y } = this.at;
    target?.dispatchEvent(
      new PointerEvent(type, {
        bubbles: !/enter|leave/.test(type),
        cancelable: true,
        pointerType: 'mouse',
        isPrimary: true,
        buttons: this.pressed ? 1 : 0,
        detail: type === 'click' ? 1 : 0,
        clientX: x,
        clientY: y,
      }),
    );
  }

  private touched(target: Element | null, type: string): void {
    if (!this.touch || target === null) return;
    const { x, y } = this.at;
    const touches = type === 'touchend' ? [] : [{ clientX: x, clientY: y }];
    target.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches }),
    );
  }
}

class CardPage extends EventTarget {
  readonly body = document.body;

  constructor(private readonly under: (point: Point) => Element | null) {
    super();
  }

  elementFromPoint(x: number, y: number): Element | null {
    return this.under({ x, y });
  }
}

function holderOfBoth(one: Element | null, other: Element | null): Element | null {
  let holder = one;
  while (holder !== null && !holder.contains(other)) holder = holder.parentElement;
  return holder;
}

function pointOf({ target, spot }: Goal): Point {
  const { left, top, width, height } = target.getBoundingClientRect();
  return { x: left + width * spot.x, y: top + height * spot.y };
}

function holds(element: Element, { x, y }: Point): boolean {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return left <= x && x <= right && top <= y && y <= bottom;
}
