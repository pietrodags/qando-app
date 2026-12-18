// The API is answered here, so what each reading says is exact and nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { expectSmooth, framesStepped } from './card-frames.js';

const july10 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };

interface Names {
  preferred: string[];
  available: string[];
}

function results({ preferred, available }: Names, option: object = july10) {
  const voters = preferred.length + available.length;
  return {
    title: 'Cena de verano',
    timeZone: 'Europe/Madrid',
    final: false,
    outcome: 'one',
    voters,
    attending: voters,
    notAttending: 0,
    winnersListed: true,
    winners: [
      {
        option,
        preferred: preferred.length,
        available: available.length,
        unavailable: 0,
        names: { preferred, available, unavailable: [] },
      },
    ],
    alternatives: [],
    confirmedOption: null,
  };
}

const noVotes = {
  ...results({ preferred: [], available: [] }),
  outcome: 'no-votes',
  winnersListed: false,
  winners: [],
};

const nobodyCanAttend = {
  ...noVotes,
  outcome: 'nobody-can-attend',
  voters: 2,
  notAttending: 2,
};

async function opened(page: Page, first: object, answer: () => object): Promise<void> {
  let read = false;
  await page.route('**/api/results/**', (route) => {
    const json = read ? answer() : first;
    read = true;
    return route.fulfill({ json });
  });
  await page.goto(`/results/${'r'.repeat(22)}`);
  const card = page.locator('.card');
  await expect(card).toBeVisible();
  // One cancelled as another takes its place ends with an error.
  await card.evaluate(async (element) => {
    for (
      let animations = element.getAnimations({ subtree: true });
      animations.length > 0;
      animations = element.getAnimations({ subtree: true })
    ) {
      await Promise.allSettled(animations.map(({ finished }) => finished));
    }
  });
}

// The layout projects ask for reduced motion, which cuts every motion.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

test('a sentence of more lines shows at once and its room glides to them', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'on a phone, where the texts wrap');
  let next: object = noVotes;
  await opened(page, noVotes, () => next);
  const sample = await page.locator('.card').evaluateHandle((card) => () => {
    const sentence = card.querySelector('.sentence');
    const tally = card.querySelector('.tally');
    if (!sentence || !tally) throw new Error('No sentence or tally');
    return {
      text: sentence.textContent.trim(),
      opacity: Number(getComputedStyle(sentence).opacity),
      under: tally.getBoundingClientRect().top - card.getBoundingClientRect().top,
    };
  });

  const frames = await framesStepped(
    page,
    sample,
    async () => {
      next = nobodyCanAttend;
      await expect(page.locator('.sentence')).toHaveText(
        'Nadie puede asistir en ninguna de las fechas propuestas.',
      );
    },
    600,
  );

  expect(new Set(frames.map(({ opacity }) => opacity))).toEqual(new Set([1]));
  const first = frames.findIndex(({ text }) => text.startsWith('Nadie'));
  expect(frames.slice(first).every(({ text }) => text.startsWith('Nadie'))).toBe(true);
  expectSmooth(
    frames.map(({ under }) => under),
    15,
  );
});

test('a name that comes into an open list fades in as the list glides to its new row', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'on a phone, where the chips wrap');
  const before: Names = { preferred: ['Luis'], available: ['Marta'] };
  let next = before;
  await opened(page, results(before), () => results(next));
  await page.locator('.winner-names button').click();
  await page.waitForTimeout(800);
  const sample = await page.locator('.card').evaluateHandle((card) => () => {
    const tally = card.querySelector('.tally');
    if (!tally) throw new Error('No tally');
    const opacityOf = (name: string): number | null => {
      const chip = [...card.querySelectorAll('.winner-names li')].find((li) =>
        li.textContent.trim().startsWith(name),
      );
      return chip ? Number(getComputedStyle(chip).opacity) : null;
    };
    return {
      marta: opacityOf('Marta'),
      teresa: opacityOf('Teresa'),
      under: tally.getBoundingClientRect().top - card.getBoundingClientRect().top,
    };
  });

  const frames = await framesStepped(
    page,
    sample,
    async () => {
      next = { preferred: ['Luis'], available: ['Álvaro', 'Beatriz', 'Carmen', 'Marta', 'Teresa'] };
      await expect(page.locator('.winner-names li')).toHaveCount(6);
    },
    600,
  );

  expect(new Set(frames.map(({ marta }) => marta))).toEqual(new Set([1]));
  const fading = frames.flatMap(({ teresa }) => (teresa === null ? [] : [teresa]));
  expect(fading[0]).toBeLessThan(0.2);
  expect(fading.at(-1)).toBe(1);
  expect(new Set(fading.map((opacity) => opacity.toFixed(2))).size).toBeGreaterThan(5);
  expectSmooth(
    frames.map(({ under }) => under),
    15,
  );
});

async function tallyWhileRead(page: Page, read: () => Promise<void>): Promise<number[]> {
  const sample = await page.locator('.card').evaluateHandle((card) => () => {
    const tally = card.querySelector('.tally');
    if (!tally) throw new Error('No tally');
    return tally.getBoundingClientRect().top - card.getBoundingClientRect().top;
  });
  return framesStepped(page, sample, read, 600);
}

test('a winning date of more lines in another’s place glides its room to them', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'on a phone, where the dates wrap');
  const names: Names = { preferred: ['Luis'], available: ['Marta'] };
  let next = results(names);
  await opened(page, next, () => next);
  const september30At21 = {
    id: randomUUID(),
    dates: { kind: 'single', date: '2026-09-30' },
    time: { kind: 'single', at: '21:00' },
  };

  const unders = await tallyWhileRead(page, async () => {
    next = results(names, september30At21);
    await expect(page.locator('.winning-dates li')).toContainText('septiembre');
  });

  expectSmooth(unders, 15);
});

test('the winner’s open attendee list closes gliding as another date wins', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
  const names: Names = { preferred: ['Luis'], available: ['Álvaro', 'Beatriz', 'Marta'] };
  let next = results(names);
  await opened(page, next, () => next);
  await page.locator('.winner-names button').click();
  await page.waitForTimeout(800);
  const july11 = { ...july10, id: randomUUID(), dates: { kind: 'single', date: '2026-07-11' } };

  const unders = await tallyWhileRead(page, async () => {
    next = results(names, july11);
    await expect(page.locator('.winning-dates li')).toContainText('11');
  });

  expectSmooth(unders, -15);
});

function standings(winner: object, alternative: object) {
  const bar = (option: object, preferred: number) => ({
    option,
    preferred,
    available: 0,
    unavailable: 0,
  });
  return {
    ...results({ preferred: ['Luis', 'Marta'], available: [] }),
    winners: [bar(winner, 2)],
    alternatives: [bar(alternative, 1)],
  };
}

test('two dates that trade places glide to them, the one that moves up over the other', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
  const july11 = { ...july10, id: randomUUID(), dates: { kind: 'single', date: '2026-07-11' } };
  let next = standings(july10, july11);
  await opened(page, next, () => next);
  const backgrounds = await page
    .locator('app-results-chart')
    .evaluate((chart) =>
      [chart, ...chart.querySelectorAll('.option, .alternatives-title')].map(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    );
  await page.locator('.rows').scrollIntoViewIfNeeded();
  const sample = await page.locator('.rows').evaluateHandle((rows) => () => {
    const barOf = (day: string): Element => {
      const bar = [...rows.querySelectorAll('.option')].find((option) =>
        option.querySelector('.option-title')?.textContent.includes(day),
      );
      if (!bar) throw new Error(`No ${day}`);
      return bar;
    };
    const tenth = barOf('10').getBoundingClientRect();
    const eleventh = barOf('11');
    const { top, bottom, left, width } = eleventh.getBoundingClientRect();
    const overlap = { top: Math.max(top, tenth.top), bottom: Math.min(bottom, tenth.bottom) };
    const over =
      overlap.bottom > overlap.top
        ? document
            .elementFromPoint(left + width / 2, (overlap.top + overlap.bottom) / 2)
            ?.closest('.option') === eleventh
        : null;
    const from = rows.getBoundingClientRect().top;
    return { tenth: tenth.top - from, eleventh: top - from, over };
  });

  const frames = await framesStepped(
    page,
    sample,
    async () => {
      next = standings(july11, july10);
      await expect(page.locator('.option-title').first()).toContainText('11');
    },
    600,
  );

  expectSmooth(
    frames.map(({ eleventh }) => eleventh),
    -40,
  );
  expectSmooth(
    frames.map(({ tenth }) => tenth),
    40,
  );
  const crossing = frames.flatMap(({ over }) => (over === null ? [] : [over]));
  expect(crossing.length).toBeGreaterThan(0);
  expect(new Set(crossing)).toEqual(new Set([true]));
  // The chart's white, which hides what a row passes over.
  expect(new Set(backgrounds).size).toBe(1);
});
