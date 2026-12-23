import { randomUUID } from 'node:crypto';
import { organizerNameProblem } from '@qando/domain';
import { genericOAuth } from 'better-auth/plugins';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import * as z from 'zod';
import type { Database } from '../../db/database.js';
import { accounts, users } from '../../db/schema.js';

export interface GoogleCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Google's own unless given: the tests put a server in its place. */
  readonly tokenUrl?: string;
  /** How long to wait for that address, 10 seconds unless given. */
  readonly patienceMs?: number;
}

export const googleProvider = 'google';

const googleClaims = z.object({
  sub: z.string().min(1),
  email: z.string().toLowerCase(),
  email_verified: z.boolean(),
  hd: z.string().optional(),
  given_name: z.string().optional(),
});

type GoogleClaims = z.infer<typeof googleClaims>;

/**
 * Google as Better Auth's provider of accounts; without credentials there is none, and a sign-in
 * with Google cannot start.
 *
 * `linkGoogleAccount` finds or makes the account, never Better Auth, which takes any email Google
 * calls verified and refuses one of two first sign-ins at once.
 */
export function googleAccounts(db: Database, credentials: GoogleCredentials | undefined) {
  if (!credentials) return genericOAuth({ config: [] });
  const { clientId, clientSecret } = credentials;
  return genericOAuth({
    config: [
      {
        providerId: googleProvider,
        clientId,
        clientSecret,
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        scopes: ['openid', 'email', 'profile'],
        // Otherwise Google signs in again, without asking, whoever has just signed out to change
        // accounts.
        prompt: 'select_account',
        // With the email not verified, Better Auth neither makes nor links an account when the
        // one linked is deleted before it looks for it.
        disableSignUp: true,
        // Google's tokens open the person's data there: Better Auth stores the ones it is given,
        // so it is given none.
        getToken: async (exchange) => ({ raw: await claimsFor(credentials, exchange) }),
        getUserInfo: async ({ raw }) => {
          const claims = googleClaims.parse(raw);
          return (await linkGoogleAccount(db, claims))
            ? { id: claims.sub, email: claims.email, emailVerified: false }
            : null;
        },
      },
    ],
  });
}

/**
 * The claims are not checked against Google's keys: the browser never had them, they come from
 * Google's own address in the answer to a request with qando's secret.
 */
async function claimsFor(
  { clientId, clientSecret, tokenUrl, patienceMs }: GoogleCredentials,
  exchange: { code: string; redirectURI: string; codeVerifier?: string | undefined },
): Promise<GoogleClaims> {
  const answer = await fetch(tokenUrl ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: exchange.code,
      redirect_uri: exchange.redirectURI,
      code_verifier: exchange.codeVerifier ?? '',
      client_id: clientId,
      client_secret: clientSecret,
    }),
    signal: AbortSignal.timeout(patienceMs ?? 10_000),
  });
  if (!answer.ok) {
    const said = (await answer.json().catch(() => ({}))) as { error?: string };
    const code = said.error ?? `HTTP ${String(answer.status)}`;
    // The log keeps the code of an error's cause, never its message.
    const cause = Object.assign(new Error(code), { code });
    throw new Error('Google gave nobody for the code', { cause });
  }
  const { id_token: idToken } = (await answer.json()) as { id_token: string };
  const claims = Buffer.from(String(idToken.split('.')[1]), 'base64url').toString();
  return googleClaims.parse(JSON.parse(claims));
}

/**
 * Whether the person has an account to sign in to: the one their Google account is linked to,
 * whatever its email is now, or the one of the email, made if there is none and linked from then
 * on. None when it is not linked and Google does not answer for the email. A new Google account
 * takes the place of the one linked to the email's account: a company gave the email to somebody
 * else. An account without a name takes the one Google gives.
 */
async function linkGoogleAccount(db: Database, claims: GoogleClaims): Promise<boolean> {
  const { email } = claims;
  const name = organizerNameIn(claims);
  return db.transaction(async (tx) => {
    const linked = tx
      .select({ id: accounts.userId })
      .from(accounts)
      .where(and(eq(accounts.providerId, googleProvider), eq(accounts.accountId, claims.sub)));
    if ((await linked).length === 0) {
      if (!vouchesFor(claims)) return false;
      await tx
        .insert(users)
        .values({ id: randomUUID(), name, email, emailVerified: true })
        .onConflictDoNothing({ target: users.email });
      const holder = sql`(select ${users.id} from ${users} where ${users.email} = ${email})`;
      await tx
        .delete(accounts)
        .where(
          and(
            eq(accounts.providerId, googleProvider),
            eq(accounts.userId, holder),
            ne(accounts.accountId, claims.sub),
          ),
        );
      await tx
        .insert(accounts)
        .values({
          id: randomUUID(),
          providerId: googleProvider,
          accountId: claims.sub,
          userId: holder,
        })
        .onConflictDoNothing({ target: [accounts.providerId, accounts.accountId] });
    }
    await tx
      .update(users)
      .set({ name })
      .where(and(eq(users.name, ''), inArray(users.id, linked)));
    return true;
  });
}

/**
 * Google calls verified any email it once checked, and a company's or another provider's may be
 * somebody else's by now: whoever had it before would sign in to their account. It answers for
 * today's owner only of its own addresses and of the companies it runs the email of (`hd`).
 */
function vouchesFor({ email, email_verified: verified, hd }: GoogleClaims): boolean {
  return verified && (hd !== undefined || /@(gmail|googlemail)\.com$/.test(email));
}

function organizerNameIn({ given_name: given = '' }: GoogleClaims): string {
  return organizerNameProblem(given) ? '' : given.trim();
}
