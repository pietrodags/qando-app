import { randomUUID } from 'node:crypto';
import type { BrowserContext } from '@playwright/test';
import { allowAtGoogle, type GooglePerson } from '@qando/api/fake-google';

/** Where the run's API asks Google who a code is of (`server.ts`). */
export const googlePort = 2527;

type Answer = 'allows' | 'gives up' | 'fails';

/**
 * Google as the scenario's browser finds it: one person has an account there, and answers at once
 * whenever qando sends the browser to it.
 */
export class Google {
  #person: GooglePerson | undefined;
  #answer: Answer = 'allows';

  /** The same Google account through the scenario, whatever its email. */
  readonly #sub = randomUUID();

  /** `email` is an address of the scenario's own; `company`, the domain of a Google Workspace. */
  isOf(name: string, email: string, company?: string): void {
    this.#person = {
      sub: this.#sub,
      email,
      email_verified: true,
      given_name: name,
      hd: company,
    };
  }

  willAnswer(answer: Answer): void {
    this.#answer = answer;
  }

  async serveIn(context: BrowserContext): Promise<void> {
    await context.route('https://accounts.google.com/**', async (route) => {
      const address = route.request().url();
      const asked = new URL(address).searchParams;
      const back = new URL(asked.get('redirect_uri') ?? '');
      back.search = this.#cameBackWith(address, asked.get('state') ?? '');
      // A page that goes there, not a redirect: no route sees where a redirect leads, and qando's
      // API would not be told the scenario's time and address.
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Google</title>
<script>location.replace(${JSON.stringify(back.href)})</script></head><body></body></html>`,
      });
    });
  }

  #cameBackWith(address: string, state: string): string {
    if (this.#answer === 'gives up') {
      return new URLSearchParams({ error: 'access_denied', state }).toString();
    }
    if (this.#answer === 'fails') {
      return new URLSearchParams({ code: 'a-code-google-never-gave', state }).toString();
    }
    if (!this.#person) throw new Error('Nobody has a Google account in the scenario');
    return allowAtGoogle(address, this.#person);
  }
}
