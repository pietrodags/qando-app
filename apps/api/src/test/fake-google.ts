import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { GoogleCredentials } from '../modules/auth/google-accounts.js';

export interface GooglePerson {
  readonly sub: string;
  readonly email: string;
  readonly email_verified: boolean;
  readonly given_name?: string | undefined;
  readonly name?: string;
  readonly picture?: string;
  /** The organization's domain, only of an account of Google Workspace. */
  readonly hd?: string | undefined;
}

export interface FakeGoogle {
  readonly credentials: GoogleCredentials;
  allow: typeof allowAtGoogle;
  /** How the token address answers from now on, whatever the code; `undefined`, as Google does. */
  answerWith(answer: 'silence' | { status: number; body: string } | undefined): void;
  close(): Promise<void>;
}

export const clientId = 'qando.apps.googleusercontent.com';
export const clientSecret = 'a-secret-of-the-tests';

const base64url = (value: string) => Buffer.from(value).toString('base64url');

interface Allowed {
  readonly person: GooglePerson;
  readonly challenge: string | null;
  readonly redirectUri: string | null;
  /** Makes each code another one, also for the same person at the same address. */
  readonly nonce: string;
}

/**
 * The person allows qando at the address the browser was sent to: the query it comes back with. The
 * code holds all that the token address needs, which may be another process's.
 */
export function allowAtGoogle(address: string, person: GooglePerson): string {
  const asked = new URL(address).searchParams;
  const allowed: Allowed = {
    person,
    challenge: asked.get('code_challenge'),
    redirectUri: asked.get('redirect_uri'),
    nonce: randomUUID(),
  };
  const code = base64url(JSON.stringify(allowed));
  return new URLSearchParams({ code, state: asked.get('state') ?? '' }).toString();
}

function allowedBy(code: string): Allowed | undefined {
  try {
    return JSON.parse(Buffer.from(code, 'base64url').toString()) as Allowed;
  } catch {
    return undefined;
  }
}

/**
 * Its token address refuses, as Google's, a code used twice or asked by anyone but who started. On
 * any free port unless given one.
 */
export async function startFakeGoogle(port = 0): Promise<FakeGoogle> {
  const used = new Set<string>();
  let fixed: Parameters<FakeGoogle['answerWith']>[0];
  const server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => {
      if (fixed === 'silence') return;
      if (fixed) {
        response.writeHead(fixed.status, { 'Content-Type': 'application/json' });
        response.end(fixed.body);
        return;
      }
      const form = new URLSearchParams(Buffer.concat(parts).toString());
      const code = form.get('code') ?? '';
      const allowed = used.has(code) ? undefined : allowedBy(code);
      used.add(code);
      const proven = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      const taken =
        allowed?.challenge === proven &&
        allowed.redirectUri === form.get('redirect_uri') &&
        form.get('client_id') === clientId &&
        form.get('client_secret') === clientSecret;
      response.setHeader('Content-Type', 'application/json');
      if (!taken) {
        response.statusCode = 400;
        response.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      const claims = { iss: 'https://accounts.google.com', aud: clientId, ...allowed.person };
      response.end(
        JSON.stringify({
          access_token: 'google-access-token',
          expires_in: 3599,
          scope: 'openid email profile',
          token_type: 'Bearer',
          id_token: `${base64url('{"alg":"RS256"}')}.${base64url(JSON.stringify(claims))}.signature`,
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const listening = server.address() as AddressInfo;
  return {
    credentials: {
      clientId,
      clientSecret,
      tokenUrl: `http://127.0.0.1:${String(listening.port)}/token`,
      patienceMs: 500,
    },
    allow: allowAtGoogle,
    answerWith: (answer) => {
      fixed = answer;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
