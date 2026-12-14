import type {
  BrowserType,
  LaunchOptions,
  PlaywrightWorkerArgs,
  WorkerFixture,
} from '@playwright/test';

/**
 * The launch options of a browser whose scrollbars take room on any computer, as on Linux, a Mac
 * that floats them included: given to `test.use` as `launchOptions`, with `extra` added to them.
 */
export function classicScrollbars(
  extra: { ignoreDefaultArgs?: string[] } = {},
): [WorkerFixture<LaunchOptions, PlaywrightWorkerArgs>, { scope: 'worker' }] {
  return [
    async ({ playwright }, use) => {
      await use(await withoutOverlay(playwright.chromium, extra));
    },
    { scope: 'worker' },
  ];
}

// Chromium keeps only the last --disable-features, so Playwright's own list is read from a browser
// it starts and passed again with the overlay scrollbars added. Not the full Chromium with macOS's
// setting to always show them: several started at once on a Mac hang now and then (an App Nap
// assertion that waits for RunningBoard forever); the headless shell is never in that wait.
async function withoutOverlay(
  chromium: BrowserType,
  extra: { ignoreDefaultArgs?: string[] },
): Promise<LaunchOptions> {
  // Without it, Chromium keeps its command line to itself.
  const browser = await chromium.launch({ args: ['--enable-automation'] });
  try {
    const session = await browser.newBrowserCDPSession();
    const { arguments: switches } = await session.send('Browser.getBrowserCommandLine');
    const disabled = switches.find((value) => value.startsWith('--disable-features='));
    if (disabled === undefined) {
      throw new Error(
        'Playwright no longer passes --disable-features: pass --disable-features=OverlayScrollbar alone.',
      );
    }
    return {
      ignoreDefaultArgs: [...(extra.ignoreDefaultArgs ?? []), disabled],
      args: [`${disabled},OverlayScrollbar`],
    };
  } finally {
    await browser.close();
  }
}
