import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';
import { gsap } from 'gsap';
import { MOTION_EASES } from '../../shared/ui/motion';
import { lessMotion } from './less-motion';

type Timeline = ReturnType<typeof gsap.timeline>;

interface Change {
  readonly from: gsap.TweenVars;
  readonly to: gsap.TweenVars;
}

export type EntranceMove = 'fade' | 'rise' | 'drop' | 'pop' | 'settle' | 'deal' | 'spread';

const FADE_S = 0.4;
// At the screen's edge, in degrees.
const DEALT_TURN = 14;
const { smooth, bouncy } = MOTION_EASES;

function changesOf(move: EntranceMove, piece: HTMLElement): readonly Change[] {
  switch (move) {
    case 'fade':
      return [];
    case 'rise':
      return [{ from: { y: 18 }, to: { y: 0, duration: 0.7, ease: smooth } }];
    case 'drop':
      return [{ from: { y: -10 }, to: { y: 0, duration: 0.6, ease: smooth } }];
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
    case 'deal': {
      const x = toMiddle(piece);
      const rotation = (-DEALT_TURN * x) / (window.innerWidth / 2);
      return [
        {
          from: { x, y: 18, scale: 0.88, rotation },
          to: { x: 0, y: 0, scale: 1, rotation: 0, duration: 0.8, ease: bouncy },
        },
      ];
    }
    case 'spread':
      return [
        {
          from: { x: toMiddle(piece), y: -28, scale: 0.6 },
          to: { x: 0, y: 0, scale: 1, duration: 0.8, ease: bouncy },
        },
      ];
  }
}

/** How far a piece's middle is from the screen's, across. */
function toMiddle(piece: HTMLElement): number {
  const { left, width } = piece.getBoundingClientRect();
  return window.innerWidth / 2 - (left + width / 2);
}

/**
 * Its pieces (`Enters`, `Letters`) come in once, when any of it is well into the screen. Until then
 * they are hidden to the eye alone: the keyboard and screen readers reach them.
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
    let opening = true;
    const observer = new IntersectionObserver(
      (entries) => {
        // "Back" may open the page at its middle, or its end: it has been seen already.
        const seenAlready = opening && window.scrollY > window.innerHeight / 2;
        opening = false;
        if (!seenAlready && !entries.some(({ isIntersecting }) => isIntersecting)) return;
        observer.disconnect();
        this.waiting = false;
        for (const part of this.parts) part(timeline);
        timeline.play();
        if (seenAlready) timeline.progress(1);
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

  private finishOnceGoneBy(timeline: Timeline): void {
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
  /** Its moment, as GSAP takes it: seconds from the start, or past all before it (`+=0.4`). */
  readonly at = input<number | string>(0);

  constructor() {
    const piece = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const joined = inject(Entrance, { optional: true })?.join((timeline) => {
      const move = gsap.timeline({
        onComplete: () => {
          gsap.set(piece, { clearProps: 'opacity,transform' });
        },
      });
      const duration = this.appEnters() === 'deal' ? FADE_S / 2 : FADE_S;
      move.to(piece, { opacity: 1, duration, ease: smooth }, 0);
      for (const { from, to } of changesOf(this.appEnters(), piece))
        move.fromTo(piece, from, to, 0);
      timeline.add(move, this.at());
    });
    if (joined) piece.style.opacity = '0';
  }
}
