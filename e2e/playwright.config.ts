import { defineConfig, devices } from '@playwright/test';
import { defineBddConfig } from 'playwright-bdd';
import { apiCommand, apiEnvironment } from './api-process.js';
import { googlePort } from './google/google.js';
import { mailboxPorts } from './mailbox/mailbox.js';

const baseURL = process.env.E2E_BASE_URL;

const screens = [
  { name: 'phone', width: 375 },
  { name: 'tablet', width: 768 },
  { name: 'desktop', width: 1280 },
];
const ci = Boolean(process.env.CI);

const testDir = defineBddConfig({
  // Scenarios not built yet carry @wip and run as expected to fail (`steps/pending.hooks.ts`); a
  // feature not listed is a story still to build.
  // Against a deployed URL only the smoke feature runs: most of the others store their events
  // in the database and move the API's clock, which only local and CI runs allow.
  features: baseURL
    ? ['features/smoke.feature']
    : [
        'features/smoke.feature',
        'features/hu01-sign-in-with-code.feature',
        'features/hu01-sign-in-with-google.feature',
        'features/hu03-create-event.feature',
        'features/hu04-manage-event.feature',
        'features/hu05-share-link.feature',
        'features/hu06-vote.feature',
        'features/hu07-results.feature',
        'features/hu08-confirm-date.feature',
        'features/hu09-emails.feature',
        'features/hu10-plain-language-dates.feature',
        'features/hu11-assistant-connector.feature',
        'features/privacy.feature',
        'features/assistants.feature',
      ],
  steps: 'steps/**/*.ts',
  // Steps are written with the scenario that uses them, so a pending scenario may still have
  // undefined steps: it fails when run (expected while @wip), not when the tests are generated.
  missingSteps: 'fail-on-run',
});

export default defineConfig({
  testDir,
  // Otherwise a feature runs whole in one of CI's shards, and the longest takes longer than all the
  // others together.
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: baseURL ?? 'http://localhost:4200',
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
    // With reduced motion, as some people browse: what comes or goes does so at once, so that a
    // part leaving is never found beside the one taking its place, and no motion waits on a clock
    // a test has stopped (the motion's engine counts time with `Date.now`, which a fixed clock
    // stops). A layout test that watches the motion asks for it, on a running clock where the
    // engine plays it.
    contextOptions: { reducedMotion: 'reduce' },
  },
  // The layout tests measure what no unit test can (jsdom lays nothing out). They store nothing,
  // so they run against any URL.
  projects: screens.flatMap(({ name, width }) => {
    // Phones and tablets float their scrollbars over the page, which keeps no room for them; a
    // computer's browser keeps their room on each side of the page (though Playwright's hides the
    // scrollbars themselves), as Windows does, or a Mac with a mouse. Emulating a mobile screen
    // floats them and keeps the mouse; a computer's browser is never as narrow as a phone. A Mac
    // with a trackpad floats them in every project: a test about their room launches its browser
    // with `classicScrollbars` (`layout/classic-scrollbars.ts`).
    const use = {
      ...devices['Desktop Chrome'],
      viewport: { width, height: 800 },
      isMobile: name !== 'desktop',
    };
    return [
      { name, use },
      { name: `layout ${name}`, testDir: './layout', use },
    ];
  }),
  webServer: baseURL
    ? []
    : [
        {
          name: 'mailbox',
          command: 'npx tsx e2e/mailbox/server.ts',
          cwd: '..',
          port: mailboxPorts.http,
          reuseExistingServer: false,
        },
        {
          name: 'google',
          command: 'npx tsx --conditions=@qando/source e2e/google/server.ts',
          cwd: '..',
          port: googlePort,
          reuseExistingServer: false,
        },
        {
          name: 'api',
          // Never reused: a development API already on the port would ignore the scenarios'
          // times, so the run stops instead ("port 3000 is already used"); stop that API first.
          command: apiCommand,
          env: apiEnvironment,
          cwd: '..',
          port: 3000,
          reuseExistingServer: false,
        },
        {
          name: 'web',
          // Built once and never reused: a server that rebuilds as the code is edited reloads the
          // pages of the scenarios running at that moment, which then fail at random. A development
          // server already on the port does, so the run stops instead; stop that server first.
          command: 'npm run start --workspace @qando/web -- --port 4200 --no-watch',
          cwd: '..',
          url: 'http://localhost:4200',
          reuseExistingServer: false,
          timeout: 120_000,
        },
      ],
});
