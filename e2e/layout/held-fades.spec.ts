import { expect, type Locator, test } from '@playwright/test';
import { holdFades } from './held-fades.js';

function opacity(line: Locator): Promise<number> {
  return line.evaluate((element) => Number(getComputedStyle(element).opacity));
}

test('holdFades holds the fade its action starts, however long the action takes after it', async ({
  page,
}) => {
  await page.setContent('<p style="transition: opacity 300ms linear">Una línea</p>');
  const line = page.locator('p');

  await holdFades(line, 0.5, async () => {
    await line.evaluate((element) => {
      element.style.opacity = '0';
    });
    await page.waitForTimeout(1000);
  });

  expect(await opacity(line)).toBeCloseTo(0.5, 1);
});

test('holdFades holds once its action starts a fade, not for one under way before it', async ({
  page,
}) => {
  await page.setContent(
    '<p style="transition: opacity 300ms linear, translate 5s linear">Una línea</p>',
  );
  const line = page.locator('p');
  await line.evaluate((element) => {
    element.style.translate = '100px';
  });

  await holdFades(line, 0.5, async () => {
    await page.waitForTimeout(100);
    await line.evaluate((element) => {
      element.style.opacity = '0';
    });
  });

  expect(await opacity(line)).toBeCloseTo(0.5, 1);
});
