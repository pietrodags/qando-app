import { fileURLToPath } from 'node:url';
import { chromium, type LaunchOptions } from '@playwright/test';

/**
 * A browser whose scrollbars take room on any computer, as on Linux: on a Mac that floats them
 * (with a trackpad, by default), Chromium is told to always show them, as macOS's setting does.
 */
export const classicScrollbars: LaunchOptions =
  process.platform === 'darwin'
    ? {
        // Cocoa reads the setting from the command line too, but Playwright refuses an argument
        // that does not start with "-", as its value: a script adds both. Not Chromium's switch
        // --disable-features=OverlayScrollbar, which shows them too: Chromium keeps only the last
        // --disable-features, and Playwright's own list would be lost. The full build, not the
        // headless shell Playwright runs by default: the shell's path is not public, and it opens
        // the value as a page.
        executablePath: fileURLToPath(new URL('classic-scrollbars.sh', import.meta.url)),
        env: { ...process.env, QANDO_CHROMIUM: chromium.executablePath() },
      }
    : {};
