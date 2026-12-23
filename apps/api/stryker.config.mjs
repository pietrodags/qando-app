import { strykerConfig } from '../../stryker.base.mjs';
import { parts } from './stryker.parts.mjs';

export default strykerConfig({
  breakAt: 70,
  mutate: [
    'src/**/*.ts',
    '!src/**/*.test.ts',
    // Process entry points and test helpers: no logic of their own to test.
    '!src/main.ts',
    '!src/migrate.ts',
    '!src/seed.ts',
    '!src/seed/index.ts',
    '!src/delete-participant.ts',
    '!src/test/**',
    // Covered only by the integration tests, which need PostgreSQL and are not mutated.
    '!src/db/migrate.ts',
    '!src/db/schema.ts',
    '!src/db/database.ts',
    '!src/modules/**/*-repository.ts',
    '!src/modules/auth/auth.ts',
    '!src/modules/auth/whole-requests.ts',
    '!src/modules/auth/account-connections.ts',
    '!src/email/outbox.ts',
    '!src/retention/delete-expired.ts',
    '!src/retention/participant-deletion.ts',
    '!src/modules/auth/no-longer-kept.ts',
    '!src/modules/auth/delete-account.ts',
    '!src/modules/auth/move-account.ts',
    '!src/email/event-emails.ts',
    '!src/seed/seed-event.ts',
  ],
  parts,
  vitestConfig: 'vitest.stryker.config.ts',
});
