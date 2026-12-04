import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { oauthClients, oauthConsents, oauthRefreshTokens } from '../db/schema.js';

export interface ConnectedApplicationRows {
  readonly consents: number;
  readonly refreshTokens: number;
}

/**
 * What connecting an application leaves: the application, the account's consent and a refresh
 * token.
 */
export async function storeConnectedApplication(db: Database, userId: string): Promise<void> {
  const clientId = `https://${randomUUID()}.example/client.json`;
  await db.insert(oauthClients).values({
    id: randomUUID(),
    clientId,
    redirectUris: ['https://assistant.example/callback'],
  });
  // Every permission an application asks for when it connects.
  const scopes = ['events:read', 'events:manage', 'offline_access'];
  await db.insert(oauthConsents).values({ id: randomUUID(), clientId, userId, scopes });
  await db
    .insert(oauthRefreshTokens)
    .values({ id: randomUUID(), token: randomUUID(), clientId, userId, scopes });
}

export async function connectedApplicationRows(
  db: Database,
  userId: string,
): Promise<ConnectedApplicationRows> {
  const [consents, refreshTokens] = await Promise.all([
    db.$count(oauthConsents, eq(oauthConsents.userId, userId)),
    db.$count(oauthRefreshTokens, eq(oauthRefreshTokens.userId, userId)),
  ]);
  return { consents, refreshTokens };
}
