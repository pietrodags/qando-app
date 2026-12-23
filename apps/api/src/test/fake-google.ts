import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { GoogleCredentials } from '../modules/auth/google-accounts.js';

/** What Google says of a person in its `id_token`. */
export interface GooglePerson {
  readonly sub: string;
  readonly email: string;
  readonly email_verified: boolean;
  readonly given_name?: string | undefined;
  readonly name?: string;
  readonly picture?: string;
}

export interface FakeGoogle {
  readonly credentials: GoogleCredentials;
  /**
   * The person allows qando at the address the browser was sent to: the query it comes back with.
   */
  allow(address: string, person: GooglePerson): string;
  close(): Promise<void>;
}

const clientId = 'qando.apps.googleusercontent.com';
const clientSecret = 'a-secret-of-the-tests';

const base64url = (value: string) => Buffer.from(value).toString('base64url');

/** Its token address refuses, as Google's, a code used twice or asked by anyone but who started. */
export async function startFakeGoogle(): Promise<FakeGoogle> {
  const codes = new Map<string, { person: GooglePerson; challenge: string; redirectUri: string }>();
  let given = 0;
  const server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => {
      const form = new URLSearchParams(Buffer.concat(parts).toString());
      const code = form.get('code') ?? '';
      const allowed = codes.get(code);
      codes.delete(code);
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
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    credentials: {
      clientId,
      clientSecret,
      authorizationUrl: 'https://google.example/authorize',
      tokenUrl: `http://127.0.0.1:${String(port)}/token`,
    },
    allow: (address, person) => {
      const asked = new URL(address).searchParams;
      const code = `code-${String((given += 1))}`;
      codes.set(code, {
        person,
        challenge: asked.get('code_challenge') ?? '',
        redirectUri: asked.get('redirect_uri') ?? '',
      });
      return new URLSearchParams({ code, state: asked.get('state') ?? '' }).toString();
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
