import {
  type AnimationCallbackEvent,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { keepOpen } from './keep-open';
import { holdLeave } from './motion';

/**
 * Open while it is in the page (the browser's modal `<dialog>`): `closed` asks the page to remove
 * it, and removing it says nothing.
 */
@Component({
  selector: 'app-dialog',
  imports: [TranslocoPipe],
  styleUrl: './dialog.scss',
  // The scrim is the dialog itself around the card: a tap on it lands on the dialog.
  host: { '(click)': 'closeOnScrim($event)', '(animate.leave)': 'stayUntilFaded($event)' },
  templateUrl: './dialog.html',
})
export class Dialog {
  /** What screen readers call it. */
  readonly label = input.required<string>();
  /** The action of a question, already translated; without it, the ✓ closes. */
  readonly confirmLabel = input<string>();
  readonly tone = input<DialogTone>('action');
  /**
   * The content brings its own answers, styled with the `answers` partial, and closes it
   * (`close()`): no ✓, no "Volver".
   */
  readonly ownAnswers = input(false);
  /** It stays open: neither the scrim, Escape, back on a phone nor its answers close it or act. */
  readonly held = input(false);
  /** The action of the question was chosen; `closed` follows. */
  readonly confirmed = output();
  readonly closed = output();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private faded: Promise<unknown> = Promise.resolve();

  /**
   * Just opened, it takes no tap: the second tap of a double tap on what opened it would land on an
   * answer or on the scrim. `data-waiting` on the open `<dialog>` holds its buttons and its
   * content's (the global styles); a swipe still scrolls and the keyboard is not held.
   */
  protected readonly waiting = signal(true);

  constructor() {
    // In the write phase, before the page's reads: what it measures inside is already laid out.
    afterNextRender({
      write: () => {
        this.dialog().nativeElement.showModal();
        // Not cleared if it goes sooner: the signal is then read by nothing.
        setTimeout(() => {
          this.waiting.set(false);
        }, WAIT_MS);
      },
    });
    afterRenderEffect({
      write: (onCleanup) => {
        if (this.held()) onCleanup(keepOpen(this.dialog().nativeElement));
      },
    });
    inject(DestroyRef).onDestroy(() => {
      // Taken away open. Still on the page while a page's leave holds it, or what holds it, it
      // fades; already off it, it is gone.
      if (this.dialog().nativeElement.isConnected) this.leave();
    });
  }

  /** Unless it is held; `closed` follows. */
  close(): void {
    if (!this.held()) this.leave();
  }

  protected confirm(): void {
    if (this.held()) return;
    this.confirmed.emit();
    this.close();
  }

  protected closeOnScrim(event: Event): void {
    if (event.target === this.dialog().nativeElement && !this.waiting()) this.close();
  }

  /**
   * Escape, or back on a phone: the browser asks before it closes the dialog, and then closes it
   * itself only if it is still open. Held, `keepOpen` leaves it only back in a Chrome before 134.
   */
  protected cancelled(event: Event): void {
    if (this.held()) event.preventDefault();
    else this.leave();
  }

  /**
   * Holds `host`, which Angular is taking off the page with this dialog in it, there until the
   * dialog has faded out. A component whose own view holds the dialog hands its host's leave here:
   * Angular looks for no leave inside a component it takes away.
   */
  stayUntilFaded(event: AnimationCallbackEvent, host: HTMLElement = this.host): void {
    const letGo = holdLeave(host);
    void this.faded.then(() => {
      letGo();
      event.animationComplete();
    });
  }

  /**
   * Closed at once, the page is the person's again (the focus back where it was, `closed`
   * queued), and it stays drawn over it as a popover, out of reach, while it fades out.
   */
  private leave(): void {
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) return;
    // Read first: marked leaving, its scrim's fade in ends; closed, it has no scrim.
    dialog.style.setProperty('--scrim-from', getComputedStyle(dialog, '::backdrop').opacity);
    // Drawn while it closes: undrawn even between two of these lines, as when the focus goes back,
    // its scrolled parts would lose their place.
    dialog.classList.add('leaving');
    dialog.close();
    dialog.popover = 'manual';
    dialog.inert = true;
    dialog.showPopover();
    this.faded = Promise.allSettled(dialog.getAnimations().map(({ finished }) => finished));
  }
}

/** Longer than between the taps of a double tap. */
const WAIT_MS = 400;

/**
 * The colour of a question's action: `action`, green, the usual; `danger`, red, for one that
 * cannot be undone (cancelling an event); `plain`, the darkest text, for one that is neither.
 */
export type DialogTone = 'action' | 'danger' | 'plain';
