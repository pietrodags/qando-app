import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import type { Page } from '@playwright/test';
import { clientId, clientSecret } from '@qando/api/fake-google';
import { googlePort } from './google/google.js';
import { mailboxPorts } from './mailbox/mailbox.js';

export const apiEnvironment = {
  QANDO_TEST_CLOCK: 'on',
  QANDO_TEST_APPLICATIONS: 'on',
  // Empty even when the shell that starts the run holds one: phrases are read as written.
  GEMINI_API_KEY: '',
  GOOGLE_CLIENT_ID: clientId,
  GOOGLE_CLIENT_SECRET: clientSecret,
  QANDO_TEST_GOOGLE: `http://127.0.0.1:${String(googlePort)}/token`,
  // Sessions are trusted from the web dev server's origin, which forwards /api to the API.
  BETTER_AUTH_URL: 'http://localhost:4200',
  BETTER_AUTH_SECRET: 'end-to-end-tests-secret-never-deployed-0123456789',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(mailboxPorts.smtp),
  SMTP_SECURE: 'false',
};

const API_ENTRY = 'apps/api/src/main.ts';

const tsx = 'npx tsx --conditions=@qando/source';

export const apiCommand = `${tsx} apps/api/src/migrate.ts && ${tsx} ${API_ENTRY}`;

const REPOSITORY = new URL('..', import.meta.url);

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === 'string') reject(new Error('No port given'));
        else resolve(address.port);
      });
    });
  });
}

/**
 * The API after a restart: a new process on the same database, which holds nothing of what the
 * run's own API has in memory. The run's API is left alone, since stopping it would fail the
 * scenarios running beside this one.
 */
export class RestartedApi {
  #process: ChildProcess | undefined;
  #origin = '';
  readonly answered: { path: string; status: number; body: string }[] = [];

  async start(): Promise<void> {
    const port = await freePort();
    const api = spawn(
      process.execPath,
      ['--conditions=@qando/source', '--import', 'tsx', API_ENTRY],
      {
        cwd: REPOSITORY,
        env: { ...process.env, ...apiEnvironment, PORT: String(port) },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    this.#process = api;
    await new Promise<void>((resolve, reject) => {
      let errors = '';
      api.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()));
      api.stdout.on('data', (chunk: Buffer) => {
        if (chunk.toString().includes('API listening')) resolve();
      });
      api.once('error', reject);
      api.once('exit', (code) => {
        reject(new Error(`The restarted API stopped (${String(code)}): ${errors}`));
      });
    });
    this.#origin = `http://127.0.0.1:${String(port)}`;
  }

  /** `headers` name the scenario: its time and address. */
  async serve(page: Page, headers: Record<string, string>): Promise<void> {
    if (!this.#origin) throw new Error('The API has not restarted');
    await page.route('**/api/**', async (route) => {
      const { pathname, search } = new URL(route.request().url());
      const response = await route.fetch({
        url: `${this.#origin}${pathname}${search}`,
        headers: { ...route.request().headers(), ...headers },
      });
      this.answered.push({
        path: pathname,
        status: response.status(),
        body: await response.text(),
      });
      await route.fulfill({ response });
    });
  }

  stop(): void {
    this.#process?.kill();
  }
}
