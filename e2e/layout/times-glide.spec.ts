// The wizard's times giving way to their summary as the browser draws it, at each width: while the
// box that holds them glides from the one's height to the other's, it clips only what reaches
// below the card, so the step's round arrows, which ride its bottom edge, and their shadows stay
// whole. The wizard sends nothing before its last step, so nothing is stored.
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { columns, openTimes } from './times-step.js';

// With motion: it watches the box as it glides.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** How long the frames are recorded for: the glide takes 0.4 s, and the press a moment. */
const RECORDED_MS = 1000;

/** A frame drawn while the box glides: how far down it shows, and how far the arrows reach. */
interface Frame {
  /** The bottom edge of what the box shows: its own, moved down by its clip's bottom inset. */
  readonly shown: number;
  /** The lowest the step's round arrows reach, with their shadows. */
  readonly arrows: number;
}

/**
 * Every frame drawn from just before pressing "Siguiente" until well after the glide has ended in
 * which the box that holds the times and the summary is clipped, as it is only while it glides.
 */
async function framesWhileGliding(page: Page): Promise<Frame[]> {
  const recording = currentStep(page).evaluate(
    (card, ms) =>
      new Promise<Frame[]>((resolve, reject) => {
        const frames: Frame[] = [];
        const start = performance.now();
        /** How far below its box a shadow reaches: its offset, blur and spread, if it is outside. */
        const below = (shadow: string): number => {
          if (shadow.includes('inset')) return 0;
          const [, y = 0, blur = 0, spread = 0] = (shadow.match(/-?[\d.]+px/g) ?? []).map(
            parseFloat,
          );
          return Math.max(0, y + blur + spread);
        };
        const frame = (): void => {
          const box = card.querySelector('app-wizard-times, app-wizard-summary')?.parentElement;
          if (!box) {
            reject(new Error('No box'));
            return;
          }
          const clip = getComputedStyle(box).clipPath;
          if (clip.startsWith('inset(')) {
            // `inset()` as computed: one to four lengths, the third (or the first) the bottom's.
            const insets = (clip.match(/-?[\d.]+px/g) ?? []).map(parseFloat);
            const bottom = insets.length >= 3 ? insets[2] : insets[0];
            frames.push({
              shown: box.getBoundingClientRect().bottom - (bottom ?? NaN),
              arrows: Math.max(
                ...[...card.querySelectorAll('app-step-pager .arrow')].map(
                  (arrow) =>
                    arrow.getBoundingClientRect().bottom +
                    Math.max(
                      0,
                      ...getComputedStyle(arrow)
                        .boxShadow.split(/,(?![^(]*\))/)
                        .map(below),
                    ),
                ),
              ),
            });
          }
          if (performance.now() - start < ms) requestAnimationFrame(frame);
          else resolve(frames);
        };
        requestAnimationFrame(frame);
      }),
    RECORDED_MS,
  );
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  const frames = await recording;
  await stepsSettled(page);
  return frames;
}

test('the times and their summary glide without cutting the arrows or their shadows', async ({
  page,
}) => {
  await openTimes(page, { running: true });
  await columns(page)
    .first()
    .locator('button.time', { hasText: /^\s*9\s*:/ })
    .focus();
  await page.keyboard.press('Enter');

  const frames = await framesWhileGliding(page);

  await expect(currentStep(page).locator('app-wizard-summary')).toBeVisible();
  // Seen while it glides, over more than a few frames.
  expect(frames.length).toBeGreaterThan(5);
  for (const [place, { shown, arrows }] of frames.entries()) {
    expect(shown, `frame ${String(place)}`).toBeGreaterThanOrEqual(arrows - 0.5);
  }
});
