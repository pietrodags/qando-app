import { Component, DOCUMENT, DestroyRef, Service, computed, inject, signal } from '@angular/core';

const SHOWN_MS = 2000;
/** Time to read a message with something to do about it and reach its button. */
const OFFERED_MS = 8000;
const WAIT_MS = 100;

export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

interface Shown {
  readonly text: string;
  readonly action: ToastAction | null;
  readonly ms: number;
}

@Service()
export class Toaster {
  readonly #shown = signal<Shown | null>(null);
  readonly message = computed<string | null>(() => this.#shown()?.text ?? null);
  readonly action = computed<ToastAction | null>(() => this.#shown()?.action ?? null);
  readonly #resting = new Set<'pointer' | 'focus'>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #document = inject(DOCUMENT);

  constructor() {
    // While the page is out of sight (a press opened another tab in front, as Discord's icon does)
    // a message stays, and its whole time again once the page is back: nobody has seen it yet.
    const sight = (): void => {
      this.#time();
    };
    this.#document.addEventListener('visibilitychange', sight);
    inject(DestroyRef).onDestroy(() => {
      this.#document.removeEventListener('visibilitychange', sight);
    });
  }

  /** `message` already translated; it replaces one still shown. */
  show(message: string): void {
    this.#put({ text: message, action: null, ms: SHOWN_MS });
  }

  /**
   * `message` and the button's words already translated. A press on the button takes the message
   * away and then does it. Answers how to take the message away before: it does nothing once the
   * message is gone or another is in its place.
   */
  offer(message: string, action: ToastAction): () => void {
    const withdraw = (): void => {
      if (this.#shown() === shown) this.#put(null);
    };
    const run = (): void => {
      withdraw();
      action.run();
    };
    const shown: Shown = { text: message, action: { label: action.label, run }, ms: OFFERED_MS };
    this.#put(shown);
    return withdraw;
  }

  /**
   * The message stays while the mouse or the focus rests on it, and its whole time again once
   * neither does.
   */
  rest(what: 'pointer' | 'focus', resting: boolean): void {
    if (resting) this.#resting.add(what);
    else this.#resting.delete(what);
    this.#time();
  }

  /**
   * A message takes the place of another where that one was, under the mouse if it was there, and
   * its button is the button that one had, with the focus if it had it. What goes takes with it
   * what rested on it, and nothing tells of that: the whole message, or the button of one whose
   * place a message without a button takes.
   */
  #put(shown: Shown | null): void {
    this.#shown.set(shown);
    if (shown === null) this.#resting.clear();
    else if (shown.action === null) this.#resting.delete('focus');
    this.#time();
  }

  #time(): void {
    clearTimeout(this.#timer);
    const shown = this.#shown();
    if (shown === null || this.#resting.size > 0 || this.#document.visibilityState === 'hidden') {
      return;
    }
    this.#count(shown.ms);
  }

  /**
   * By short waits: a page that freezes (the landing as it is first drawn, on a slow device) takes
   * one of them, not the whole time of a message nobody could see.
   */
  #count(left: number): void {
    this.#timer = setTimeout(() => {
      if (left > WAIT_MS) this.#count(left - WAIT_MS);
      else this.#shown.set(null);
    }, WAIT_MS);
  }
}

/** The app shell has the page's: only what provides a `Toaster` of its own needs another. */
@Component({
  selector: 'app-toast',
  styleUrl: './toast.scss',
  template: `
    <div role="status">
      @if (toaster.message(); as message) {
        <p
          class="toast"
          (pointerenter)="toaster.rest('pointer', true)"
          (pointerleave)="toaster.rest('pointer', false)"
          (focusin)="toaster.rest('focus', true)"
          (focusout)="toaster.rest('focus', false)"
        >
          <span class="words">{{ message }}</span>
          @if (toaster.action(); as action) {
            <button type="button" class="action" (click)="action.run()">{{ action.label }}</button>
          }
        </p>
      }
    </div>
  `,
})
export class Toast {
  protected readonly toaster = inject(Toaster);
}
