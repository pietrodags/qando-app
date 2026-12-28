import { randomBytes } from 'node:crypto';

export const mailboxPorts = { smtp: 2525, http: 2526 } as const;

export interface DeliveredEmail {
  readonly to: string;
  readonly subject: string;
  /** The plain-text part. */
  readonly text: string;
}

const codeSubjects = {
  'sign-in': (subject: string) => subject.endsWith(' es tu código de qando'),
  deletion: (subject: string) => subject === 'Tu código para eliminar tu cuenta de qando',
} as const;

export type CodePurpose = keyof typeof codeSubjects;

/**
 * The emails of one scenario. Each address a step names ("ana@example.com") stands for an
 * address of the scenario's own, the same through the whole scenario: codes, send limits and
 * accounts go by email, so scenarios running at once, at each width, and the runs before them
 * on the same database would otherwise share them.
 */
export class Mailbox {
  readonly #own = new Map<string, string>();
  /** The email a step read last, for the steps that say "it" ("it contains the options"). */
  read: DeliveredEmail | undefined;

  addressOf(named: string): string {
    const known = this.#own.get(named);
    if (known) return known;
    const own = this.#newAddressOf(named);
    this.#own.set(named, own);
    return own;
  }

  #newAddressOf(named: string): string {
    const at = named.lastIndexOf('@');
    const plus = named.indexOf('+');
    if (plus === -1) {
      return `${named.slice(0, at)}.${randomBytes(4).toString('hex')}${named.slice(at)}`;
    }
    const withoutTag = this.addressOf(named.slice(0, plus) + named.slice(at));
    return withoutTag.replace('@', `${named.slice(plus, at)}@`);
  }

  get addresses(): string[] {
    return [...this.#own.values()];
  }

  emailsTo(named: string): Promise<DeliveredEmail[]> {
    return this.emailsAt(this.addressOf(named));
  }

  /** To the scenario's own `address` (an event's organizer's), oldest first. */
  async emailsAt(address: string): Promise<DeliveredEmail[]> {
    const to = encodeURIComponent(address);
    const answer = await fetch(`http://127.0.0.1:${mailboxPorts.http}/emails?to=${to}`);
    if (!answer.ok) throw new Error(`The test mailbox answered ${answer.status}`);
    return (await answer.json()) as DeliveredEmail[];
  }

  /**
   * The email server goes down for the scenario's addresses so far: emails to them are refused
   * with a temporary failure, while other scenarios' arrive. A step that needs a sign-in code
   * signs in before.
   */
  async goDown(): Promise<void> {
    await this.#setRefused('PUT');
  }

  async comeBack(): Promise<void> {
    await this.#setRefused('DELETE');
  }

  async #setRefused(method: 'PUT' | 'DELETE'): Promise<void> {
    if (this.#own.size === 0) throw new Error('No step has named an address yet');
    for (const own of this.#own.values()) {
      const to = encodeURIComponent(own);
      const answer = await fetch(`http://127.0.0.1:${mailboxPorts.http}/refused?to=${to}`, {
        method,
      });
      if (!answer.ok) throw new Error(`The test mailbox answered ${answer.status}`);
    }
  }

  /** Oldest first. */
  async codesSentTo(
    named: string,
    purposes: readonly CodePurpose[] = ['sign-in'],
  ): Promise<string[]> {
    // Only the code emails: the address also receives its events' emails, which another
    // scenario's run of the outbox may send at any moment.
    const codes = (await this.emailsTo(named)).filter(({ subject }) =>
      purposes.some((purpose) => codeSubjects[purpose](subject)),
    );
    return codes.map(({ text }) => {
      const code = /\b\d{6}\b/.exec(text)?.[0];
      if (!code) throw new Error(`An email to ${named} carries no 6-digit code`);
      return code;
    });
  }
}
