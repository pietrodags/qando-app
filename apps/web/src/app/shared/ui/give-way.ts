import { type AnimationCallbackEvent, Directive, ElementRef, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Motion } from './motion';
import { glideToTop } from './page-glide';
import { cardOf } from './step-stack';

// Whole until what comes, which fades in over it by its own styles, is nearly so: the page behind
// both would show.
const FADE: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }];
const FADE_TIMING: KeyframeAnimationOptions = {
  duration: 500,
  easing: 'ease-in-out',
  fill: 'forwards',
};

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Which of the cards that give way in each box keeps its room now: the last to start. */
const keepers = new WeakMap<HTMLElement, object>();

/**
 * On what a card takes the place of, a branch of an `@if` or a `@switch`, in a box that holds
 * nothing else (`give-way.box`, in the page's stylesheet): it stays under the card as the card
 * comes, both gliding as one card from its height to the card's (`Motion.relay`), the page going
 * to its top meanwhile. The pieces of a card that arrives (`arrival.card`)
 * wait for its words to be covered. It leaves at once with nothing to give way to, as when the
 * page goes, or only a wait (`LoadingState`), which `PageScroll` takes the page back through.
 */
@Directive({ selector: '[appGiveWay]', host: { '(animate.leave)': 'leave($event)' } })
export class GiveWay {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly router = inject(Router);
  private readonly motion = inject(Motion);

  protected leave(event: AnimationCallbackEvent): void {
    const leaveNow = (): void => {
      event.animationComplete();
    };
    const { host } = this;
    const box = host.parentElement;
    const coming = box === null ? [] : this.coming(box);
    const [card] = coming;
    if (box === null || card === undefined) {
      leaveNow();
      return;
    }
    host.inert = true;
    // `inert` reaches neither a modal dialog, drawn over the page, nor, until the page is next
    // drawn, the focus: either would keep the focus from what comes (`PageFocus`).
    for (const dialog of host.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close();
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && host.contains(focused)) focused.blur();
    if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      glideToTop(undefined);
      leaveNow();
      return;
    }
    for (const each of coming) each.style.setProperty('--q-arrive-wait', 'var(--q-duration-quick)');
    // Its room kept until it goes, as its card glides to the other's height: a page made shorter
    // as it glides to its top would be cut there.
    const keeper = {};
    keepers.set(box, keeper);
    box.style.minHeight = `${String(box.getBoundingClientRect().height)}px`;
    this.motion.relay(cardOf(host), cardOf(card));
    // Angular takes what leaves off the page as soon as anything in it ends an animation.
    const unheard = (ended: Event): void => {
      ended.stopPropagation();
    };
    host.addEventListener('animationend', unheard, { capture: true });
    const fade = host.animate(FADE, FADE_TIMING);
    const glide = glideToTop(fade);
    const going = this.router.events.subscribe(() => {
      glide?.stop();
    });
    // A page made shorter before it is at its top would jump: the browser puts it at its new end.
    void Promise.allSettled([fade.finished, glide?.done]).then(() => {
      going.unsubscribe();
      // A card that came in its place may be giving way in its turn, with the room it keeps.
      if (keepers.get(box) === keeper) box.style.removeProperty('min-height');
      leaveNow();
    });
  }

  private coming(box: HTMLElement): HTMLElement[] {
    const inBox = [...box.children] as HTMLElement[];
    return inBox.filter(
      // What is inert leaves too: a page that goes takes both away.
      (other) => other !== this.host && !other.inert && !other.matches('app-loading-state'),
    );
  }
}
