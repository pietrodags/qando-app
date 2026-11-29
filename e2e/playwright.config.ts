// Acceptance tests: the Gherkin features in features/ run with playwright-bdd.
//   npm run e2e                                  starts the API and the web locally
//   E2E_BASE_URL=https://qando.app npm run e2e   runs against a deployed URL, starts nothing
// Layout checks (layout/) run beside the features, in their own project.
import { defineConfig, devices } from '@playwright/test';
import { defineBddConfig } from 'playwright-bdd';
import { apiCommand, apiEnvironment } from './api-process.js';
import { mailboxPorts } from './mailbox/mailbox.js';

const baseURL = process.env.E2E_BASE_URL;

/** The widths of the design's breakpoints: phone, tablet and desktop. */
const WIDTHS = [
  { name: 'phone', width: 375 },
  { name: 'tablet', width: 768 },
  { name: 'desktop', width: 1280 },
];
const ci = Boolean(process.env.CI);
// One screen alone when E2E_SCREEN names it, as each of CI's jobs does; all three otherwise. A
// name that is no screen stops the run, which would otherwise pass with no test.
const only = process.env.E2E_SCREEN;
const screens = WIDTHS.filter(({ name }) => !only || name === only);
if (screens.length === 0) throw new Error(`E2E_SCREEN names no screen: "${only}"`);

const testDir = defineBddConfig({
  // A story's feature joins this list in the story's first pull request (outside-in). Scenarios not
  // built yet carry @wip and run as expected to fail (steps/pending.hooks.ts); the other features
  // are the stories still to build.
  // Against a deployed URL only the smoke feature runs: the others store their events in the
  // database and move the API's clock, which only local and CI runs allow.
  features: baseURL
    ? ['features/smoke.feature']
    : [
        'features/smoke.feature',
        'features/hu01-sign-in-with-code.feature',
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
      ],
  steps: 'steps/**/*.ts',
  // Steps are written with the scenario that uses them, so a pending scenario may still have
  // undefined steps: it fails when run (expected while @wip), not when the tests are generated.
  missingSteps: 'fail-on-run',
});

export default defineConfig({
  testDir,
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
  // Every test runs at the three widths the design is checked at (phone, tablet, desktop): the
  // features in Chromium, and the rendered layout no unit test can measure (jsdom lays nothing
  // out) in plain Playwright tests that answer the API themselves, so they store nothing and run
  // against any URL.
  projects: screens.flatMap(({ name, width }) => {
    // Phones and tablets float their scrollbars over the page, which keeps no room for them; a
    // computer's browser keeps their room on each side of the page (though Playwright's hides the
    // scrollbars themselves), as Windows does, or a Mac with a mouse. Emulating a mobile screen
    // floats them and keeps the mouse; a computer's browser is never as narrow as a phone.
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
  // Locally and in CI: the mailbox that takes the API's emails, the API (DATABASE_URL from the
  // environment) on the test clock, and the web dev server, which forwards /api to the API like
  // the deployed site does.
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
          command: 'npm run start --workspace @qando/web -- --port 4200',
          cwd: '..',
          url: 'http://localhost:4200',
          reuseExistingServer: !ci,
          timeout: 120_000,
        },
      ],
});
