import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  type WritableSignal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { EmailState, EmailType, ManagedEvent } from '@qando/contracts/management';
import { Unfold } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { clockAt, longDate } from '../vote/display';
import { EventManagement, type Management, type RetryAnswer } from './event-management';
import { ManageSection } from './manage-section';

const READ_AGAIN_MS = 10_000;

type Stage = 'sent' | 'sending' | 'scheduled' | 'failed';

interface ShownEmail {
  readonly type: EmailType;
  readonly name: string;
  readonly state: { readonly key: string; readonly params: Record<string, string> };
  readonly failed: boolean;
}

const names: Record<EmailType, string> = {
  summary: 'manage.emails.summary',
  'voting-closed': 'manage.emails.votingClosed',
};

function stageOf(email: EmailState): Stage {
  return email.status === 'pending' ? 'sending' : email.status;
}

function withEmail(event: ManagedEvent, changed: EmailState): Management {
  const emails = event.emails.map((email) => (email.type === changed.type ? changed : email));
  return { kind: 'managed', event: { ...event, emails } };
}

@Component({
  selector: 'app-event-emails',
  imports: [ManageSection, TranslocoPipe, Unfold],
  styleUrl: './event-emails.scss',
  templateUrl: './event-emails.html',
  host: { '[hidden]': 'event().emails.length === 0' },
})
export class EventEmails {
  readonly eventId = input.required<string>();
  readonly event = input.required<ManagedEvent>();
  readonly changed = output<Management>();

  private readonly management = inject(EventManagement);
  private readonly locale = inject(TranslocoService).getActiveLang();
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly pageFocus = inject(PageFocus);

  /**
   * Opens by itself when an email fails, as the page opens or later, so its "Reintentar" is in
   * sight; otherwise it stays as the organizer left it, also while the same email stays failed.
   */
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly open: WritableSignal<boolean> = linkedSignal<boolean, boolean>({
    source: () => this.event().emails.some((email) => email.status === 'failed'),
    computation: (failed, previous) =>
      previous === undefined ? failed : (failed && !previous.source) || previous.value,
  });
  protected readonly retrying: WritableSignal<EmailType | null> = signal(null);
  protected readonly retryFailed: WritableSignal<boolean> = signal(false);

  protected readonly shown = computed<readonly ShownEmail[]>(() => {
    const event = this.event();
    return event.emails.map((email) => {
      const stage = stageOf(email);
      return {
        type: email.type,
        name: names[email.type],
        state: {
          key: `manage.emails.${stage}`,
          params:
            email.status === 'sent'
              ? {
                  date: longDate(email.sentAt, this.locale, event.timeZone),
                  time: clockAt(email.sentAt, this.locale, event.timeZone),
                }
              : {},
        },
        failed: stage === 'failed',
      };
    });
  });

  constructor() {
    effect((onCleanup) => {
      const event = this.event();
      if (!event.emails.some((email) => stageOf(email) === 'sending')) return;
      const eventId = this.eventId();
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const readLater = (): void => {
        timer = setTimeout(() => {
          this.management.read(eventId).then(
            (answer) => {
              if (!stopped) this.changed.emit(answer);
            },
            () => {
              if (!stopped) readLater();
            },
          );
        }, READ_AGAIN_MS);
      };
      readLater();
      // A new event to show (the one just read) or the section gone: this round ends.
      onCleanup(() => {
        stopped = true;
        clearTimeout(timer);
      });
    });
  }

  protected async retry(type: EmailType): Promise<void> {
    this.pageFocus.asked();
    this.retrying.set(type);
    this.retryFailed.set(false);
    let answer: RetryAnswer;
    try {
      answer = await this.management.retry(this.eventId(), type);
    } catch {
      this.retryFailed.set(true);
      return;
    } finally {
      this.retrying.set(null);
    }
    if (this.destroyRef.destroyed) return;
    this.changed.emit(answer.kind === 'retried' ? withEmail(this.event(), answer.email) : answer);
    // Its "Reintentar" goes: the keyboard's focus stays on the email, now being sent, unless the
    // organizer put it elsewhere meanwhile. (A refused or cancelled event replaces the section,
    // and the page places the focus itself.)
    this.pageFocus.moveTo(
      this.host.nativeElement.querySelector<HTMLElement>(`[data-type="${type}"]`),
    );
  }
}
