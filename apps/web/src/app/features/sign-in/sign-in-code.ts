import { Component, inject, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { sendSignInCodeEndpoint, signInEndpoint } from '@qando/contracts';
import { ApiClient } from '../../core/api/api-client';
import { Session } from '../../core/auth/session';
import { type CodeActions, CodeStep } from '../../shared/ui/code-step';

@Component({
  selector: 'app-sign-in-code',
  imports: [CodeStep, TranslocoPipe],
  styleUrl: './sign-in-code.scss',
  templateUrl: './sign-in-code.html',
})
export class SignInCode {
  readonly email = input.required<string>();
  readonly resendAfterSeconds = input.required<number>();
  /**
   * `create` in the creation wizard, where the step's heading is one of the wizard's and its hint
   * says the last digit creates the event: the page does so on `signedIn`.
   */
  readonly purpose = input<'sign-in' | 'create'>('sign-in');
  /** The name the account takes if this code creates it. */
  readonly name = input<string>();
  readonly connectionRequest = input<string>();
  /**
   * With a request to connect, carries the address the API says the browser opens next, with a
   * whole navigation.
   */
  readonly signedIn = output<string | undefined>();
  readonly changeEmail = output();
  /** The seconds until another code may be asked. */
  readonly codeSent = output<number>();

  private readonly api = inject(ApiClient);
  private readonly session = inject(Session);

  protected readonly actions: CodeActions = {
    use: async (code) => {
      const { continueTo } = await this.api.send(signInEndpoint, {
        params: {},
        body: {
          email: this.email(),
          code,
          name: this.name(),
          connectionRequest: this.connectionRequest(),
        },
      });
      // The page told next finds the session's account already known.
      await this.session.refresh();
      this.signedIn.emit(continueTo);
    },
    send: async () => {
      const sent = await this.api.send(sendSignInCodeEndpoint, {
        params: {},
        body: { email: this.email() },
      });
      this.codeSent.emit(sent.resendAfterSeconds);
      return sent.resendAfterSeconds;
    },
  };
}
