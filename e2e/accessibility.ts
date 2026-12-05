import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { settled } from './settled.js';

/** axe's tags do not add up: each names only the rules its version and level brought. */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

const lastChecked = new WeakMap<Page, string>();

const ROUNDS = 3;

/**
 * A page whose markup has not changed since its last check is not checked again. One that changes
 * while axe reads it (a toast that comes in once a request answers, after the step has ended) may
 * have been read mid-animation, so it is read again at rest; one that keeps changing is judged by
 * its last reading.
 */
export async function expectAccessible(page: Page): Promise<void> {
  if (page.isClosed() || page.url() === 'about:blank') return;
  let markup = '';
  let violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'] = [];
  for (let round = 0; round < ROUNDS; round++) {
    await settled(page);
    markup = await page.content();
    if (lastChecked.get(page) === markup) return;
    ({ violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze());
    if ((await page.content()) === markup) break;
  }
  lastChecked.set(page, markup);

  const found = violations.map(
    ({ id, impact, help, nodes }) =>
      `${id} (${impact ?? 'unknown'}): ${help} — ${nodes.map(({ target }) => target.join(' ')).join(', ')}`,
  );
  expect(found, `accessibility violations on ${page.url()}`).toEqual([]);
}
