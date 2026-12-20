import {
  type AnimationCallbackEvent,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { CodeStep, type CodeActions } from '../../shared/ui/code-step';
import { Dialog } from '../../shared/ui/dialog';
import { FailureNotice } from '../../shared/ui/failure-notice';
import { Swap, SwapFoot, Unfold } from '../../shared/ui/motion';
import { Toaster } from '../../shared/ui/toast';
import { type RequestFailure, requestFailure, told, waiting } from '../api/request-failure';
import { Session } from '../auth/session';

@Component({
  selector: 'app-account-deletion',
  host: { '(animate.leave)': 'fadeOut($event)' },
  imports: [CodeStep, Dialog, FailureNotice, Swap, SwapFoot, TranslocoPipe, Unfold],
  styleUrl: './account-deletion.scss',
  templateUrl: './account-deletion.html',
})
export class AccountDeletion {
  readonly email = input.required<string>();
  /** It was closed: the page removes it. */
  readonly closed = output();

  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);
  private readonly dialog = viewChild.required(Dialog);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly step = viewChild(CodeStep);

  protected readonly checking = computed<boolean>(() => this.step()?.checking() ?? false);

  /** The seconds to wait before a new code, once the first was sent; null on the question. */
  protected readonly sent = signal<number | null>(null);
  protected readonly sending = signal(false);
  private readonly sendError = signal<unknown>(null);
  private readonly sendFailure = requestFailure(this.sendError);
  /** Null when nothing is told of it, for its box to fold with the room over it. */
  protected readonly sendFailureShown = computed<RequestFailure | null>(() =>
    told(this.sendFailure()),
  );
  protected readonly canSend = computed<boolean>(
    () => !this.sending() && !waiting(this.sendFailure()),
  );

  /**
   * Nothing closes this dialog after the deletion: it goes with the account's menu once the session
   * is forgotten.
   */
  protected readonly actions: CodeActions = {
    use: async (code) => {
      const events = await this.session.deleteAccount(code);
      await this.leave(
        events === null
          ? this.transloco.translate('deleteAccount.signedOut')
          : this.transloco.translate('deleteAccount.deleted', { events }),
      );
    },
    send: () => this.sendCode(),
  };

  protected async sendFirst(): Promise<void> {
    if (!this.canSend()) return;
    this.sending.set(true);
    this.sendError.set(null);
    try {
      this.sent.set(await this.sendCode());
    } catch (error) {
      this.sendError.set(error);
    } finally {
      this.sending.set(false);
    }
  }

  /** The page takes it away as it closes: its dialog fades out first. */
  protected fadeOut(event: AnimationCallbackEvent): void {
    this.dialog().stayUntilFaded(event, this.host);
  }

  protected back(): void {
    this.dialog().close();
  }

  /**
   * When the server knew no session any more it leaves and never settles: the dialog goes with the
   * account's menu.
   */
  private async sendCode(): Promise<number> {
    const resendAfterSeconds = await this.session.sendDeletionCode();
    if (resendAfterSeconds !== null) return resendAfterSeconds;
    await this.leave(this.transloco.translate('deleteAccount.signedOut'));
    return new Promise<never>(() => undefined);
  }

  private async leave(message: string): Promise<void> {
    await this.router.navigateByUrl('/');
    this.toaster.show(message);
  }
}
