import { strykerConfig } from '../../stryker.base.mjs';

export default strykerConfig({
  breakAt: 70,
  mutate: [
    'src/**/*.ts',
    '!src/**/*.test.ts',
    // Process entry points and test helpers: no logic of their own to test.
    '!src/main.ts',
    '!src/migrate.ts',
    '!src/seed.ts',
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
    '!src/email/event-emails.ts',
    '!src/seed/seed-event.ts',
    '!src/seed/index.ts',
  ],
  // CI runs the API's mutation testing in three parallel parts (`strykerConfig` in
  // `stryker.base.mjs` says how): the connector, then sign-in and the HTTP layer, then
  // everything else. They are balanced by the time of each mutant measured in CI (its
  // `duration` in the part's `mutation.json`, attached to the run): about 1,300 to 1,600
  // seconds each in a run from scratch, where a value built when its module loads costs the
  // time of every test of the API. To rebalance when one part's job nears 20 minutes of the 30
  // it is held to, move folders between these lists or add a list after them; CI starts each
  // part's incremental report afresh whenever this file changes, and refuses to run when its
  // parts are not as many as here.
  parts: [['src/modules/connector/**/*.ts'], ['src/modules/auth/**/*.ts', 'src/http/**/*.ts']],
  vitestConfig: 'vitest.stryker.config.ts',
});
