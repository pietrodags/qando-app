import { DestroyRef, Service, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { Toaster } from '../../shared/ui/toast';
import { Session } from './session';

export interface HalfDonePage {
  /** Asked before the session ends: what the page shows may go with it. */
  halfDone(): boolean;
  /** The session has ended, and the focus went with the account menu: the page takes it. */
  signedOut(): void;
}

/** Ends the session on request, telling the person how it went. */
@Service()
export class SignOut {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  private readonly asking = signal(false);
  /** Meanwhile the session stands: what is sent is still the account's. */
  readonly onItsWay = this.asking.asReadonly();
  private page: HalfDonePage | null = null;

  /**
   * Called in the page's constructor: the account menu leaves the person on it while it has
   * something half done.
   */
  stayOn(page: HalfDonePage): void {
    this.page = page;
    inject(DestroyRef).onDestroy(() => {
      if (this.page === page) this.page = null;
    });
  }

  /** Stays on the page. False when the session could not be ended, or its answer was lost. */
  async ask(): Promise<boolean> {
    this.asking.set(true);
    const signedOut = await this.session.signOut().then(
      () => true,
      () => false,
    );
    this.asking.set(false);
    const said = signedOut ? 'shell.signedOut' : 'shell.signOutFailed';
    this.toaster.show(this.transloco.translate(said));
    return signedOut;
  }

  /** Once the session has ended goes to the home page, save from one with something half done. */
  async askFromMenu(): Promise<void> {
    const page = this.page?.halfDone() ? this.page : null;
    if (!(await this.ask())) return;
    if (page && page === this.page) page.signedOut();
    else await this.router.navigateByUrl('/');
  }
}
