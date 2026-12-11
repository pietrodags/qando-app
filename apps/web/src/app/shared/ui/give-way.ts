import { type AnimationCallbackEvent, Directive, ElementRef, inject } from '@angular/core';
import { glideToTop } from './page-glide';

// Whole until what comes, which fades in over it by its own styles, is nearly so: the page behind
// both would show.
const FADE: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }];
const FADE_TIMING: KeyframeAnimationOptions = {
  duration: 500,
  easing: 'ease-in-out',
  fill: 'forwards',
};

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * On what a card takes the place of, a branch of an `@if` or a `@switch`, in a box that holds
 * nothing else (`give-way.box`, in the page's stylesheet): it stays under the card as the card
 * comes, the page going to its top meanwhile. The pieces of a card that arrives (`arrival.card`)
 * wait for its words to be covered. With nothing coming, as when the page goes, it leaves at once.
 */
@Directive({ selector: '[appGiveWay]', host: { '(animate.leave)': 'leave($event)' } })
export class GiveWay {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected leave(event: AnimationCallbackEvent): void {
    const leaveNow = (): void => {
      event.animationComplete();
    };
    const { host } = this;
    const coming = [...(host.parentElement?.children ?? [])].filter((child) => child !== host);
    if (coming.length === 0) {
      leaveNow();
      return;
    }
    host.inert = true;
    // `inert` takes the focus away only as the page is next drawn: too late for what comes to take
    // it (`PageFocus`).
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && host.contains(focused)) focused.blur();
    if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      glideToTop(undefined);
      leaveNow();
      return;
    }
    for (const card of coming) {
      (card as HTMLElement).style.setProperty('--arrive-wait', 'var(--q-duration-quick)');
    }
    // Angular takes what leaves off the page as soon as anything in it ends an animation.
    const unheard = (ended: Event): void => {
      ended.stopPropagation();
    };
    host.addEventListener('animationend', unheard, { capture: true });
    const fade = host.animate(FADE, FADE_TIMING);
    const glide = glideToTop(fade);
    // A page made shorter before it is at its top would jump: the browser puts it at its new end.
    void Promise.allSettled([fade.finished, glide?.done]).then(leaveNow);
  }
}
