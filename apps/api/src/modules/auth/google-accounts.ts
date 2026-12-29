import { randomUUID } from 'node:crypto';
import { organizerNameProblem } from '@qando/domain';
import { genericOAuth } from 'better-auth/plugins';
import { and, eq, inArray, sql } from 'drizzle-orm';
import * as z from 'zod';
import { accounts, users } from '../../db/schema.js';
import type { FingerprintOf } from '../management/organizers-vote-repository.js';
import { moveAccountTo } from './move-account.js';
import type { Queries } from './whole-requests.js';

export interface GoogleCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Google's own unless given: the tests put a server in its place. */
  readonly tokenUrl?: string;
  /** How long to wait for that address, 10 seconds unless given. */
  readonly patienceMs?: number;
}

export const googleProvider = 'google';

/**
 * Does the work in one transaction, after any other sign-in with the email, the code's included,
 * so that neither makes the account the other is making.
 */
export type InEmailsTurn = <T>(email: string, work: (queries: Queries) => Promise<T>) => Promise<T>;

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
export function googleAccounts(
  inEmailsTurn: InEmailsTurn,
  credentials: GoogleCredentials | undefined,
  fingerprintOf: FingerprintOf,
) {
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
        // With `emailVerified: false` below, keeps Better Auth from making or linking an account
        // when the one linked is deleted before it looks for it.
        disableSignUp: true,
        // Google's tokens open the person's data there: Better Auth stores the ones it is given,
        // so it is given none.
        getToken: async (exchange) => ({ raw: await claimsFor(credentials, exchange) }),
        getUserInfo: async ({ raw }) => {
          const claims = googleClaims.parse(raw);
          return (await linkGoogleAccount(inEmailsTurn, claims, fingerprintOf))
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
 * on. None when it is not linked and Google does not answer for the email.
 */
async function linkGoogleAccount(
  inEmailsTurn: InEmailsTurn,
  claims: GoogleClaims,
  fingerprintOf: FingerprintOf,
): Promise<boolean> {
  const { email } = claims;
  const name = organizerNameIn(claims);
  return inEmailsTurn(email, async (tx) => {
    const linked = tx
      .select({ id: accounts.userId })
      .from(accounts)
      .where(and(eq(accounts.providerId, googleProvider), eq(accounts.accountId, claims.sub)));
    const [account] = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(inArray(users.id, linked));
    if (!account) {
      if (!vouchesFor(claims)) return false;
      await tx
        .insert(users)
        .values({ id: randomUUID(), name, email, emailVerified: true })
        // Written over with the email it has, to hold it: an account leaving the email for another
        // is waited for, and then no longer has it.
        .onConflictDoUpdate({ target: users.email, set: { email } });
      await tx
        .insert(accounts)
        .values({
          id: randomUUID(),
          providerId: googleProvider,
          accountId: claims.sub,
          userId: sql`(select ${users.id} from ${users} where ${users.email} = ${email})`,
        })
        .onConflictDoNothing({ target: [accounts.providerId, accounts.accountId] });
    } else if (account.email !== email && vouchesFor(claims)) {
      await moveAccountTo(tx, account.id, email, fingerprintOf);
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
