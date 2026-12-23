import type pg from 'pg';
import { expect, vi } from 'vitest';

export function waitingInTheDatabase(pool: pg.Pool, requests: number): Promise<void> {
  return vi.waitFor(
    async () => {
      const { rows } = await pool.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      expect(rows).toEqual([{ waiting: requests }]);
    },
    { timeout: 5000, interval: 20 },
  );
}
