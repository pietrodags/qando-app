import type { DatabaseCheck } from '../modules/health/health.js';

export interface Queryable {
  query(sql: string): Promise<unknown>;
}

/** A failure or a slow answer counts as down. */
export function createDatabaseCheck(database: Queryable, timeoutMs = 2000): DatabaseCheck {
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        resolve(false);
      }, timeoutMs);
    });
    const probe = database.query('SELECT 1').then(
      () => true,
      () => false,
    );

    try {
      return await Promise.race([probe, timeout]);
    } finally {
      clearTimeout(timer);
    }
  };
}
