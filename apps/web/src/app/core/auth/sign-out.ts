import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { Toaster } from '../../shared/ui/toast';
import { Session } from './session';

export interface HalfDonePage {
  /** Asked before the session ends: what the page shows may go with it. */
  halfDone(): boolean;
  /**
   * The session has ended, and the focus goes with the account menu as it is next drawn: the page
   * then takes it, unless the person has put it elsewhere meanwhile.
   */
  signedOut(): void;
}

/** Ends the session on request, telling the person how it went. */
@Service()
export class SignOut {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  private readonly asked = signal<Promise<boolean> | null>(null);
  /** Meanwhile the session stands: what is sent is still the account's. */
  readonly onItsWay = computed<boolean>(() => this.asked() !== null);
  /** The innermost first: a page may show another inside. */
  private pages: readonly HalfDonePage[] = [];

  /**
   * Called in the page's constructor: the account menu leaves the person on it while it has
   * something half done.
   */
  stayOn(page: HalfDonePage): void {
    this.pages = [page, ...this.pages];
    inject(DestroyRef).onDestroy(() => {
      this.pages = this.pages.filter((one) => one !== page);
    });
  }

  /**
   * Stays on the page. False when the session could not be ended, or its answer was lost. Asked
   * again before the answer, it is the same one.
   */
  ask(): Promise<boolean> {
    const asked = this.asked() ?? this.end();
    this.asked.set(asked);
    return asked;
  }

  async askFromMenu(): Promise<void> {
    const page = this.pages.find((one) => one.halfDone());
    if (!(await this.ask())) return;
    if (page && this.pages.includes(page)) page.signedOut();
    else await this.router.navigateByUrl('/');
  }

  private async end(): Promise<boolean> {
    const signedOut = await this.session.signOut().then(
      () => true,
      () => false,
    );
    this.asked.set(null);
    const said = signedOut ? 'shell.signedOut' : 'shell.signOutFailed';
    this.toaster.show(this.transloco.translate(said));
    return signedOut;
  }
}
