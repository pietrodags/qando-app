import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';
import { gsap } from 'gsap';
import { lessMotion } from './less-motion';

type Timeline = ReturnType<typeof gsap.timeline>;

/** One change of a piece on its way in. */
interface Change {
  readonly from: gsap.TweenVars;
  readonly to: gsap.TweenVars & { readonly duration: number };
}

export type EntranceMove =
  | 'fade'
  | 'rise'
  | 'drop'
  | 'pop'
  | 'settle'
  | 'swing-left'
  | 'swing-right'
  /** Out of the middle of the screen, to where it goes. */
  | 'spread';

const FADE_S = 0.4;
const SMOOTH = 'power2.out';
const BOUNCY = 'back.out(1.39)';

function changesOf(move: EntranceMove, piece: HTMLElement): readonly Change[] {
  switch (move) {
    case 'fade':
      return [];
    case 'rise':
      return [{ from: { y: 18 }, to: { y: 0, duration: 0.7, ease: SMOOTH } }];
    case 'drop':
      return [{ from: { y: -10 }, to: { y: 0, duration: 0.6, ease: SMOOTH } }];
    case 'pop':
      return [
        { from: { scale: 0.3 }, to: { scale: 1, duration: 0.9, ease: 'elastic.out(1, 0.55)' } },
      ];
    case 'settle':
      return [
        {
          from: { y: 14, scale: 0.85 },
          to: { y: 0, scale: 1, duration: 0.9, ease: 'elastic.out(1, 0.6)' },
        },
      ];
    case 'swing-left':
      return swing(9);
    case 'swing-right':
      return swing(-9);
    case 'spread': {
      const { left, width } = piece.getBoundingClientRect();
      return [
        {
          from: { x: window.innerWidth / 2 - (left + width / 2), y: -28, scale: 0.6 },
          to: { x: 0, y: 0, scale: 1, duration: 0.8, ease: BOUNCY },
        },
      ];
    }
  }
}

function swing(degrees: number): readonly Change[] {
  return [
    { from: { y: -36 }, to: { y: 0, duration: 0.5, ease: BOUNCY } },
    {
      from: { rotation: degrees },
      to: { rotation: 0, duration: 2, ease: 'elastic.out(1, 0.3)' },
    },
  ];
}

/**
 * Its pieces (`Enters`, `Letters`) come in one after the other, once, when its top is well into the
 * screen. Until then they are hidden to the eye alone: the keyboard and screen readers reach them.
 */
@Directive({ selector: '[appEntrance]' })
export class Entrance {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly parts: ((timeline: Timeline) => void)[] = [];
  private waiting = !lessMotion();

  constructor() {
    if (!this.waiting) return;
    const timeline = gsap.timeline({
      paused: true,
      onUpdate: () => {
        this.finishOnceGoneBy(timeline);
      },
    });
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        observer.disconnect();
        this.waiting = false;
        for (const part of this.parts) part(timeline);
        timeline.play();
      },
      { rootMargin: '0px 0px -12% 0px' },
    );
    afterNextRender(() => {
      observer.observe(this.host);
    });
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      timeline.kill();
    });
  }

  /**
   * Whether `part` takes part: it adds its moves to the timeline as it starts. If not (with less
   * motion, or once it has started), what it would bring in has to show already.
   */
  join(part: (timeline: Timeline) => void): boolean {
    if (this.waiting) this.parts.push(part);
    return this.waiting;
  }

  /** Who is taken further down the page (by "back", a link) does not wait for what plays above. */
  private finishOnceGoneBy(timeline: Timeline): void {
    if (timeline.progress() === 1) return;
    if (this.host.getBoundingClientRect().top < -window.innerHeight / 2) timeline.progress(1);
  }
}

/**
 * A piece that comes in with its `Entrance`, the nearest one around it: with none, it is simply
 * there. It takes the `transform` and the `opacity` of its element for itself meanwhile.
 */
@Directive({ selector: '[appEnters]' })
export class Enters {
  readonly appEnters = input.required<EntranceMove>();
  /** Its moment, in seconds from the start of the entrance. */
  readonly at = input<number>(0);

  constructor() {
    const piece = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const joined = inject(Entrance, { optional: true })?.join((timeline) => {
      const at = this.at();
      const changes = changesOf(this.appEnters(), piece);
      timeline.to(piece, { opacity: 1, duration: FADE_S, ease: SMOOTH }, at);
      for (const { from, to } of changes) timeline.fromTo(piece, from, to, at);
      const lasts = Math.max(FADE_S, ...changes.map(({ to }) => to.duration));
      timeline.set(piece, { clearProps: 'opacity,transform' }, at + lasts);
    });
    if (joined) piece.style.opacity = '0';
  }
}
