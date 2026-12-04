import type { BetterAuthOptions } from 'better-auth';
import { refusedAsStored } from '../../db/refused-as-stored.js';

interface Writes {
  create(asked: { model: string; data: Record<string, unknown> }): Promise<unknown>;
  update(asked: {
    model: string;
    where: { field: string; value: unknown }[];
    update: Record<string, unknown>;
  }): Promise<unknown>;
}

/** Better Auth's name for an account's consent to an application. */
const consentModel = 'oauthConsent';

/**
 * Better Auth's database made by `factory`, in which creating an account's consent to an
 * application that the account has a consent to already writes the new answer over it and
 * answers the consent as it is then stored. Every other call, and any other failure, is the
 * database's own.
 *
 * Better Auth stores an answer of the consent page by looking for the account's consent to the
 * application and creating one when it finds none: two answers sent at once (the page open in
 * two tabs, "Permitir" pressed in both) both find none, and the database, which keeps one
 * consent per account and application, refuses the second. That answer is still an allowance,
 * so it is written as Better Auth writes an answer over a consent it finds.
 */
export function consentsWrittenOver<Adapter extends Writes>(
  factory: (options: BetterAuthOptions) => Adapter,
): (options: BetterAuthOptions) => Adapter {
  return (options) => {
    const adapter = factory(options);
    const create: Writes['create'] = async (asked) => {
      try {
        return await adapter.create(asked);
      } catch (error) {
        if (asked.model !== consentModel || !refusedAsStored(error)) throw error;
        const { userId, clientId, scopes, resources, requestedUserInfoClaims, updatedAt } =
          asked.data;
        return await adapter.update({
          model: consentModel,
          where: [
            { field: 'userId', value: userId },
            { field: 'clientId', value: clientId },
          ],
          update: { scopes, resources, requestedUserInfoClaims, updatedAt },
        });
      }
    };
    return new Proxy(adapter, {
      get: (target, member, receiver) =>
        member === 'create' ? create : Reflect.get(target, member, receiver),
    });
  };
}
