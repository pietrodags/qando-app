// The organizer wizard as the browser draws it, at each width: the label of the card on screen
// ("paso 1", "último paso") stands apart from what the step asks under it, every step's question
// (in the text's grey) and the last step's labels are bold in the brand's typeface, the labels at
// the least size of the page's text, as the tip of "Voto anónimo" is, which is wider than its row
// (as wide as the fields on the narrowest phones) and stays between the fields' edges, its stem on
// its ⓘ also once a phone turns or the name beside the ⓘ widens, the dates
// step's question is centred on the calendar with the sparkles at its row's start, in line with
// the trash under the calendar, and its "Horario" is bold too, with a mouse and with a finger,
// and the last step's "Voto anónimo"
// reads its ⓘ, its name and then its switch, the switch at the fields' right edge. The API is not
// called for anything these checks need, so nothing is stored or sent.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled as settled } from '../steps/step-card.js';

/**
 * The least room between a step's label and what the step shows first, `--q-space-2`, measured
 * between their boxes (the label's line is tall: the text has more room than that); step 1, which
 * asks one question, leaves more, `--q-space-10`.
 */
const LABEL_ROOM = 4;
const STEP_1_ROOM = 30;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function box(locator: Locator): Promise<Box> {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`${locator.toString()} is not drawn`);
  return found;
}

/** `text` is in the brand's typeface, bold. */
async function expectBrandBold(text: Locator): Promise<void> {
  const look = await text.evaluate((element) => {
    const style = getComputedStyle(element);
    return { family: style.fontFamily.split(',')[0]?.trim(), weight: style.fontWeight };
  });
  expect(look, await text.innerText()).toEqual({ family: '"Comfortaa Variable"', weight: '700' });
}

/** The least size of the page's text, in px. */
const LEAST_TEXT_SIZE = '14px';

/**
 * The width of the tip of "Voto anónimo", which reads it in a few lines: wider than its row (its
 * ⓘ, its name, its switch), narrower than the fields at every width.
 */
const HELP_TIP_WIDTH = 288;

/** The size of `text`'s letters, as drawn. */
async function textSize(text: Locator): Promise<string> {
  return text.evaluate((element) => getComputedStyle(element).fontSize);
}

/** The room between the label of the card on screen and the top of `first`, in px. */
async function roomUnderLabel(page: Page, first: Locator): Promise<number> {
  await expect(first).toBeVisible();
  await settled(page);
  const label = await box(page.locator('.step.card .step-label'));
  const under = await box(first);
  return under.y - (label.y + label.height);
}

/** From the home page to the last step, with a title and Saturday 20 June. */
async function toLastStep(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page)).toHaveAccessibleName('último paso');
}

test('step 1 asks its question with room under its label', async ({ page }) => {
  await page.goto('/');

  const room = await roomUnderLabel(page, page.getByText('¿Qué organizamos?', { exact: true }));

  expect(room).toBeGreaterThanOrEqual(STEP_1_ROOM);
});

test('the last step asks the deadline with room under its label', async ({ page }) => {
  await toLastStep(page);

  const room = await roomUnderLabel(
    page,
    page.getByText('¿Hasta cuándo quieres que voten los participantes?', { exact: true }),
  );

  expect(room).toBeGreaterThanOrEqual(LABEL_ROOM);
});

test("the last step's labels are bold in the brand's typeface, at the least size of the page's text", async ({
  page,
}) => {
  await toLastStep(page);
  const labels = [
    page.getByText('¿Hasta cuándo quieres que voten los participantes?', { exact: true }),
    page.getByRole('button', { name: 'Añade un comentario, si quieres.' }),
    page.getByText('Voto anónimo', { exact: true }),
    page.getByText('Tu nombre, para comunicárselo a los demás.', { exact: true }),
    page.getByText('Tu email, para recibir un resumen y los resultados.', { exact: true }),
  ];

  for (const label of labels) {
    await expectBrandBold(label);
    expect(await textSize(label), await label.innerText()).toBe(LEAST_TEXT_SIZE);
  }
});

test('the tip of "Voto anónimo" says its name and its two paragraphs at the least size of the page\'s text', async ({
  page,
}) => {
  await toLastStep(page);
  await page.getByRole('button', { name: '¿Qué es el voto anónimo?' }).click();
  const tip = page.locator('app-tooltip.help');
  await expect(tip).toBeVisible();
  const parts = [
    tip.locator('.help-title'),
    tip.getByText('Si activas este switch', { exact: false }),
    tip.getByText('Más facilidad para ellos', { exact: false }),
  ];

  for (const part of parts) {
    expect(await textSize(part), await part.innerText()).toBe(LEAST_TEXT_SIZE);
  }
});

/** Opens the tip of "Voto anónimo" on the last step and answers where it and the fields are. */
async function openAnonymousTip(page: Page): Promise<{ tip: Box; fields: Box; card: Box }> {
  await page.getByRole('button', { name: '¿Qué es el voto anónimo?' }).click();
  const tip = page.locator('app-tooltip.help');
  await expect(tip).toBeVisible();
  await settled(page);
  return tipAndFields(page);
}

/** Where the open tip of "Voto anónimo", the fields (the name's field spans them) and the card are. */
async function tipAndFields(page: Page): Promise<{ tip: Box; fields: Box; card: Box }> {
  const tip = page.locator('app-tooltip.help');
  return {
    tip: await box(tip),
    fields: await box(page.getByLabel('Tu nombre, para comunicárselo a los demás.')),
    card: await box(page.locator('.step.card', { has: tip })),
  };
}

/**
 * The stem of the open tip of "Voto anónimo" is drawn and points at the middle of its ⓘ, the tip
 * between the fields' edges. The browser tells of a new size after a frame or two, and the tip is
 * placed again then: this waits for it.
 */
async function expectStemOnInfo(page: Page): Promise<void> {
  const info = page.getByRole('button', { name: '¿Qué es el voto anónimo?' });
  await expect(async () => {
    const ring = await box(info);
    const stem = await page.locator('app-tooltip.help').evaluate((tip) => {
      const look = getComputedStyle(tip, '::after');
      const width = Number.parseFloat(look.width);
      const [shift = '0px'] = look.translate.split(' ');
      const moved = shift.endsWith('%')
        ? (Number.parseFloat(shift) / 100) * width
        : Number.parseFloat(shift);
      return {
        drawn: look.content !== 'none' && width > 0,
        middle: tip.getBoundingClientRect().left + Number.parseFloat(look.left) + moved + width / 2,
      };
    });
    expect(stem.drawn).toBe(true);
    expect(Math.abs(stem.middle - (ring.x + ring.width / 2))).toBeLessThanOrEqual(1);
    expectWithinFields(await tipAndFields(page));
  }).toPass({ timeout: 2000 });
}

/** `tip` is between the fields' edges and under the card's top. */
function expectWithinFields({ tip, fields, card }: { tip: Box; fields: Box; card: Box }): void {
  expect(tip.x).toBeGreaterThanOrEqual(fields.x - 1);
  expect(tip.x + tip.width).toBeLessThanOrEqual(fields.x + fields.width + 1);
  expect(tip.y).toBeGreaterThanOrEqual(card.y);
}

test('the tip of "Voto anónimo" is wider than its row, 288 px, between the fields\' edges', async ({
  page,
}) => {
  await toLastStep(page);

  const drawn = await openAnonymousTip(page);

  expect(Math.abs(drawn.tip.width - HELP_TIP_WIDTH)).toBeLessThanOrEqual(1);
  expectWithinFields(drawn);
});

for (const width of [320, 280]) {
  test(`on a ${String(width)} px phone, the tip of "Voto anónimo" is as wide as the fields`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'layout phone', 'once, with the phone');
    await page.setViewportSize({ width, height: 800 });
    await toLastStep(page);

    const drawn = await openAnonymousTip(page);

    expect(Math.abs(drawn.tip.width - drawn.fields.width)).toBeLessThanOrEqual(1);
    expectWithinFields(drawn);
  });
}

test('the tip of "Voto anónimo" still points at its ⓘ, between the fields\' edges, once a phone turns from landscape to portrait', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'once, with the phone');
  const portrait = page.viewportSize();
  if (!portrait) throw new Error('The phone has no screen size');
  await page.setViewportSize({ width: 640, height: portrait.width });
  await toLastStep(page);
  await openAnonymousTip(page);

  await page.setViewportSize(portrait);
  await settled(page);

  await expectStemOnInfo(page);
});

test('the tip of "Voto anónimo" still points at its ⓘ once its name beside it widens, as when its typeface arrives late', async ({
  page,
}) => {
  await toLastStep(page);
  await openAnonymousTip(page);

  await page
    .locator('app-switch')
    .getByText('Voto anónimo', { exact: true })
    .evaluate((name: HTMLElement) => {
      name.style.letterSpacing = '0.3em';
    });

  await expectStemOnInfo(page);
});

test("every step's question is bold in the brand's typeface, in the text's grey", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/');
  const question = (text: string): Locator => currentStep(page).getByText(text, { exact: true });
  /** A step's question: bold in the brand's typeface, in the text's grey (#555). */
  const expectQuestion = async (text: Locator): Promise<void> => {
    await expectBrandBold(text);
    expect(await text.evaluate((element) => getComputedStyle(element).color)).toBe(
      'rgb(85, 85, 85)',
    );
  };
  const next = (): Promise<void> =>
    currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();

  await expectQuestion(question('¿Qué organizamos?'));
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await next();
  await expectQuestion(question('¿Cuándo?'));
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('switch', { name: 'Horario', exact: true }).click();
  await next();
  await expectQuestion(question('¿A qué hora?'));
  await next();
  await expectQuestion(question('¿Confirmas?'));
});

/** From the home page to the dates step, Saturday 20 June marked with the keyboard. */
async function toDatesWithADay(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(currentStep(page).getByRole('button', { name: 'Limpiar selección' })).toBeVisible();
  await settled(page);
}

/** Where the drawing of a button's icon starts on screen, its lines' left. */
function drawingLeft(button: Locator): Promise<number> {
  return button.evaluate((element) =>
    Math.min(
      ...[...element.querySelectorAll('svg path')].map((line) => line.getBoundingClientRect().left),
    ),
  );
}

for (const finger of [false, true]) {
  test.describe(finger ? 'with a finger' : 'with a mouse', () => {
    test.use({ hasTouch: finger });

    test('the dates step asks its question centred on the calendar, the sparkles in line with the trash', async ({
      page,
    }) => {
      await toDatesWithADay(page);
      const step = currentStep(page);
      const sparkles = step.getByRole('button', { name: 'Generar fechas con IA', exact: true });
      const trash = step.getByRole('button', { name: 'Limpiar selección' });

      const question = await box(step.getByText('¿Cuándo?', { exact: true }));
      const calendar = await box(step.locator('.calendar'));
      const toggle = await box(sparkles);

      expect(
        Math.abs(question.x + question.width / 2 - (calendar.x + calendar.width / 2)),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs((await drawingLeft(sparkles)) - (await drawingLeft(trash))),
      ).toBeLessThanOrEqual(1);
      // On one line: the two share their middle.
      expect(
        Math.abs(toggle.y + toggle.height / 2 - (question.y + question.height / 2)),
      ).toBeLessThanOrEqual(2);
    });

    test('the name of the dates step\'s switch, "Horario", is bold in the brand\'s typeface', async ({
      page,
    }) => {
      await toDatesWithADay(page);

      await expectBrandBold(currentStep(page).getByText('Horario', { exact: true }));
    });
  });
}

test('"Voto anónimo" reads its ⓘ, its name and its switch, the switch at the fields\' right edge', async ({
  page,
}) => {
  await toLastStep(page);
  await expect(page.getByRole('switch', { name: 'Voto anónimo' })).toBeVisible();
  await settled(page);

  const name = await box(page.getByText('Voto anónimo', { exact: true }));
  const info = await box(page.getByRole('button', { name: '¿Qué es el voto anónimo?' }));
  const toggle = await box(page.getByRole('switch', { name: 'Voto anónimo' }));
  const field = await box(page.getByLabel('Tu nombre, para comunicárselo a los demás.'));

  expect(name.x).toBeGreaterThanOrEqual(info.x + info.width);
  expect(toggle.x).toBeGreaterThanOrEqual(name.x + name.width);
  expect(Math.abs(toggle.x + toggle.width - (field.x + field.width))).toBeLessThanOrEqual(1);
  // On one line: the three share their middle.
  for (const part of [info, toggle]) {
    expect(Math.abs(part.y + part.height / 2 - (name.y + name.height / 2))).toBeLessThanOrEqual(2);
  }
});

test('while "Crear" waits, the name field and the note\'s question are dimmed as the deadline is', async ({
  page,
}) => {
  await toLastStep(page);
  await page.getByLabel('Tu nombre, para comunicárselo a los demás.').fill('Ana');
  await page
    .getByLabel('Tu email, para recibir un resumen y los resultados.')
    .fill('ana@example.com');
  // Whatever "Crear" asks for gets no answer: the step waits.
  await page.route('**/api/**', () => undefined);

  await page.getByRole('button', { name: 'Crear', exact: true }).click();

  const deadline = page.getByRole('combobox', { name: 'Día', exact: true });
  await expect(deadline).toBeDisabled();
  const dimmed = await opacity(deadline);
  expect(Number(dimmed)).toBeLessThan(1);
  const others = {
    name: page.getByLabel('Tu nombre, para comunicárselo a los demás.'),
    note: page.getByRole('button', { name: 'Añade un comentario, si quieres.' }),
  };
  for (const [which, other] of Object.entries(others)) {
    // The note's question fades as the page's other folds do.
    await expect.poll(() => opacity(other), { message: which }).toBe(dimmed);
  }
});

test("the note's question opens as the page's other folds: paler under the mouse, its chevron turned up while open", async ({
  page,
}) => {
  await toLastStep(page);
  const question = page.getByRole('button', { name: 'Añade un comentario, si quieres.' });
  await expect(question).toBeVisible();
  await settled(page);
  const colour = (): Promise<string> =>
    question.evaluate((element) => getComputedStyle(element).color);
  /** How far the chevron is turned, in degrees. */
  const turn = (): Promise<number> =>
    question.locator('svg').evaluate((chevron) => {
      const { a, b } = new DOMMatrix(getComputedStyle(chevron).transform);
      return Math.round((Math.atan2(b, a) * 180) / Math.PI);
    });
  await page.mouse.move(0, 0);
  const atRest = await colour();
  expect(await opacity(question)).toBe('1');

  await question.hover();

  await expect.poll(() => opacity(question)).toBe('0.7');
  expect(await colour()).toBe(atRest);
  expect(await turn()).toBe(0);
  await question.click();
  await expect.poll(turn).toBe(180);
});

/** How opaque the element is drawn, its own and its ancestors' opacity multiplied. */
function opacity(element: Locator): Promise<string> {
  return element.evaluate((start) => {
    let drawn = 1;
    for (let at: Element | null = start; at; at = at.parentElement) {
      drawn *= Number(getComputedStyle(at).opacity);
    }
    return String(Math.round(drawn * 100) / 100);
  });
}
