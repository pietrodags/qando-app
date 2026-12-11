import { type AnimationCallbackEvent, Directive, ElementRef, inject } from '@angular/core';
import { glideToTop } from './page-glide';

// What comes fades in meanwhile, by its own styles, in `--q-step-duration`: both must not be
// see-through at once, or the page behind them shows.
const FADE: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }];
const FADE_TIMING: KeyframeAnimationOptions = {
  duration: 500,
  easing: 'ease-in-out',
  fill: 'forwards',
};

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * On what a card takes the place of, the branches of an `@if` in a box that holds nothing else
 * (`give-way.box`, in the page's stylesheet): it stays under the card as the card comes, the page
 * going to its top meanwhile. With nothing coming, as when the page goes, it leaves at once.
 */
@Directive({ selector: '[appGiveWay]', host: { '(animate.leave)': 'leave($event)' } })
export class GiveWay {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected leave(event: AnimationCallbackEvent): void {
    const leaveNow = (): void => {
      event.animationComplete();
    };
    if (this.host.parentElement?.childElementCount === 1) {
      leaveNow();
      return;
    }
    this.host.inert = true;
    // Angular takes what leaves off the page as soon as anything in it ends an animation.
    this.host.addEventListener(
      'animationend',
      (ended) => {
        ended.stopPropagation();
      },
      { capture: true },
    );
    // `inert` takes the focus away only as the page is next drawn: too late for the card's heading
    // to take it (`PageFocus`).
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && this.host.contains(focused)) focused.blur();
    const fade = window.matchMedia(REDUCED_MOTION_QUERY).matches
      ? undefined
      : this.host.animate(FADE, FADE_TIMING);
    const glide = glideToTop(fade);
    if (fade === undefined) leaveNow();
    // A page made shorter before it is at its top would be scrolled there by the browser, at once.
    else void Promise.allSettled([fade.finished, glide?.done]).then(leaveNow);
  }
}
