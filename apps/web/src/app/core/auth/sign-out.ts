import { Service, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Toaster } from '../../shared/ui/toast';
import { Session } from './session';

/** Ends the session on request, telling the person how it went. */
@Service()
export class SignOut {
  private readonly session = inject(Session);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);

  /** False when the session could not be ended, or its answer was lost. */
  async ask(): Promise<boolean> {
    const signedOut = await this.session.signOut().then(
      () => true,
      () => false,
    );
    const said = signedOut ? 'shell.signedOut' : 'shell.signOutFailed';
    this.toaster.show(this.transloco.translate(said));
    return signedOut;
  }
}
