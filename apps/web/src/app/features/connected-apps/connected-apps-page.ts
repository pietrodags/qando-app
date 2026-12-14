import {
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import {
  type ConnectedApplication,
  connectedApplicationsEndpoint,
  disconnectApplicationEndpoint,
} from '@qando/contracts';
import { ApiClient } from '../../core/api/api-client';
import { apiError, apiResource } from '../../core/api/api-resource';
import { signInAgainOnceEnded } from '../../core/auth/session-ended';
import { Arrival } from '../../shared/ui/arrival';
import { AskFirstButton } from '../../shared/ui/ask-first-button';
import { AssistantName } from '../../shared/ui/assistant-name';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { FoldAway, Swap } from '../../shared/ui/motion';
import { Toaster } from '../../shared/ui/toast';
import { longDate } from '../vote/display';
import { ConnectorAddress } from './connector-address';

interface Row {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly line: string;
  readonly disconnectLabel: string;
}

@Component({
  selector: 'app-connected-apps-page',
  imports: [
    Arrival,
    AskFirstButton,
    AssistantName,
    ConnectorAddress,
    ErrorState,
    FoldAway,
    LoadingState,
    Swap,
    TranslocoPipe,
  ],
  styleUrl: './connected-apps-page.scss',
  templateUrl: './connected-apps-page.html',
})
export class ConnectedAppsPage {
  private readonly transloco = inject(TranslocoService);
  private readonly locale = this.transloco.getActiveLang();
  private readonly api = inject(ApiClient);
  private readonly toaster = inject(Toaster);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);

  protected readonly applications = apiResource(connectedApplicationsEndpoint);
  protected readonly rows = computed<readonly Row[]>(() =>
    (this.applications.value() ?? []).map((application) => this.rowOf(application)),
  );
  private readonly ended = signal<boolean>(false);
  protected readonly sessionEnded = computed<boolean>(
    () =>
      this.ended() ||
      apiError(connectedApplicationsEndpoint, this.applications.error())?.status === 401,
  );

  private readonly leaving = new Set<string>();
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly rowElements = viewChildren<string, ElementRef<HTMLElement>>('row', {
    read: ElementRef,
  });

  constructor() {
    signInAgainOnceEnded(this.sessionEnded, '/connected-apps');
  }

  protected async disconnect(id: string): Promise<void> {
    if (this.leaving.has(id)) return;
    this.leaving.add(id);
    const status = await this.disconnection(id);
    this.leaving.delete(id);
    if (this.destroyRef.destroyed) return;
    if (status === 401) {
      this.ended.set(true);
      return;
    }
    if (status !== 200 && status !== 404) {
      this.toaster.show(this.transloco.translate('connectedApps.disconnectFailed'));
      return;
    }
    // Before the row starts to leave, which takes the focus out of it: the focus goes to the top
    // of the card. Moved on meanwhile, it stays where the user put it.
    if (this.focusLeavesWith(id)) this.heading().nativeElement.focus();
    this.applications.value.update((listed) => listed?.filter((each) => each.id !== id));
    // Not found: a connection the account no longer has. Disconnected meanwhile, connected again
    // since (under a new connection) or another account signed in, all in another tab: the list
    // is read again, to show what the account has now.
    if (status === 404) this.applications.reload();
  }

  private focusLeavesWith(id: string): boolean {
    const focused = this.document.activeElement;
    if (focused === this.document.body) return true;
    const place = this.rows().findIndex((row) => row.id === id);
    return this.rowElements()[place]?.nativeElement.contains(focused) ?? false;
  }

  private async disconnection(id: string): Promise<number | undefined> {
    try {
      await this.api.send(disconnectApplicationEndpoint, { params: { id } });
      return 200;
    } catch (error) {
      return apiError(disconnectApplicationEndpoint, error)?.status;
    }
  }

  private rowOf({ id, name, host, connectedAt }: ConnectedApplication): Row {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // The year kept with its "de", as the catalogue keeps a last word from standing alone.
    const date = longDate(connectedAt, this.locale, timeZone).replace(/ (\d+)$/, ' $1');
    return {
      id,
      name,
      host,
      line: this.transloco.translate('connectedApps.connected', { host, date }),
      disconnectLabel: this.transloco.translate('connectedApps.disconnectLabel', { name }),
    };
  }
}
