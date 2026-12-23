import { organizerNameProblem } from '@qando/domain';
import type { BetterAuthOptions } from 'better-auth';
import { genericOAuth } from 'better-auth/plugins';

export interface GoogleCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Google's own unless given: the tests put a server in its place. */
  readonly authorizationUrl?: string;
  readonly tokenUrl?: string;
}

export const googleProvider = 'google';

/** What qando reads of the claims in Google's `id_token`. */
interface GoogleClaims {
  readonly sub: string;
  readonly email: string;
  readonly email_verified: boolean;
  readonly given_name?: string;
}

/**
 * Google as Better Auth's provider of accounts; without credentials there is none, and a sign-in
 * with Google cannot start. Not Better Auth's own provider for Google: its token address cannot be
 * changed for a test, and it creates an account for an email Google has not verified.
 *
 * `nameAccount` is told the name of a verified email before the person is signed in.
 */
export function googleAccounts(
  credentials: GoogleCredentials | undefined,
  nameAccount: (email: string, name: string) => Promise<void>,
) {
  return genericOAuth({
    config: credentials
      ? [
          {
            providerId: googleProvider,
            clientId: credentials.clientId,
            clientSecret: credentials.clientSecret,
            authorizationUrl:
              credentials.authorizationUrl ?? 'https://accounts.google.com/o/oauth2/v2/auth',
            tokenUrl: credentials.tokenUrl ?? 'https://oauth2.googleapis.com/token',
            scopes: ['openid', 'email', 'profile'],
            // Otherwise Google signs in again, without asking, whoever has just signed out to
            // change accounts.
            prompt: 'select_account',
            getUserInfo: async ({ idToken }) => {
              const claims = claimsOf(idToken);
              if (!claims.email_verified) return null;
              const email = claims.email.toLowerCase();
              const name = organizerNameIn(claims);
              await nameAccount(email, name);
              return { id: claims.sub, email, emailVerified: true, name };
            },
          },
        ]
      : [],
  });
}

/**
 * Not checked against Google's keys: it was not handed over by the browser but came from Google's
 * own address, in the answer to a request with qando's secret.
 */
function claimsOf(idToken: string | undefined): GoogleClaims {
  const claims = (idToken ?? '').split('.')[1] ?? '';
  return JSON.parse(Buffer.from(claims, 'base64url').toString()) as GoogleClaims;
}

/** Empty when it could not be an organizer's: the person is then asked for one. */
function organizerNameIn({ given_name: given = '' }: GoogleClaims): string {
  return organizerNameProblem(given) ? '' : given.trim();
}

/** Google's tokens open the person's data there, which qando has no use for: none is stored. */
export const accountsWithoutTokens = {
  account: { updateAccountOnSignIn: false },
  hooks: {
    create: {
      before: () =>
        Promise.resolve({
          data: {
            accessToken: null,
            refreshToken: null,
            idToken: null,
            accessTokenExpiresAt: null,
            refreshTokenExpiresAt: null,
            scope: null,
          },
        }),
    },
  },
} satisfies {
  account: BetterAuthOptions['account'];
  hooks: NonNullable<BetterAuthOptions['databaseHooks']>['account'];
};
