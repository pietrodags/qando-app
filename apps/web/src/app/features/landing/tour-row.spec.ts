import { type RowScreen, type RowStep, TOUR_SCREENS, greenAt, momentAt, rowAt } from './tour-row';

const LAPTOP: RowScreen = {
  width: 1440,
  height: 900,
  headingHeight: 40,
  cardWidth: 630,
  cardTop: 60,
  cardHeights: [300, 500, 560, 640],
};
const PHONE: RowScreen = {
  width: 390,
  height: 760,
  headingHeight: 30,
  cardWidth: 370,
  cardTop: 60,
  cardHeights: [260, 420, 480, 560],
};
const CLOSED = { open: 0, focus: 0 };
const SWELLED = [1, 1, 1, 1];

function drawn(screen: RowScreen, { morph, tile, whole }: RowStep): number {
  return tile + (screen.cardWidth * whole - tile) * morph;
}

function sides(screen: RowScreen, steps: readonly RowStep[]) {
  return steps.map((step) => {
    const middle = step.x + step.push + screen.cardWidth / 2;
    const half = drawn(screen, step) / 2;
    return { left: middle - half, right: middle + half };
  });
}

function gaps(screen: RowScreen, steps: readonly RowStep[]): number[] {
  const all = sides(screen, steps);
  return all.slice(1).map(({ left }, index) => left - all[index]!.right);
}

describe('momentAt', () => {
  it('opens the row while the page goes up to it, from rest to rest', () => {
    expect(momentAt(-0.8, 0.8)).toEqual({ open: 0, focus: 0 });
    expect(momentAt(-2, 0.8)).toEqual({ open: 0, focus: 0 });
    expect(momentAt(-0.4, 0.8)).toEqual({ open: 0.5, focus: 0 });
    expect(momentAt(-0.6, 0.8).open).toBeCloseTo(0.15625);
    expect(momentAt(0, 0.8)).toEqual({ open: 1, focus: 0 });
  });

  it('is open from the start on a page that starts with the tour', () => {
    expect(momentAt(-0.1, 0)).toEqual({ open: 1, focus: 0 });
  });

  it('holds each card in focus for a while, then moves to the next', () => {
    expect(momentAt(0.45, 0.8).focus).toBe(0);
    expect(momentAt(0.45 + 0.1875, 0.8).focus).toBeCloseTo(0.0625);
    expect(momentAt(0.45 + 0.375, 0.8).focus).toBeCloseTo(0.5);
    expect(momentAt(0.45 + 0.5625, 0.8).focus).toBeCloseTo(0.9375);
    expect(momentAt(1.2, 0.8).focus).toBeCloseTo(1);
    expect(momentAt(1.6, 0.8).focus).toBe(1);
    expect(momentAt(2.4, 0.8).focus).toBeCloseTo(2);
    expect(momentAt(3.6, 0.8).focus).toBeCloseTo(3);
  });

  it('holds the last card as long as the others, until the stage leaves with the page', () => {
    expect(TOUR_SCREENS).toBeCloseTo(3.6 + 0.45 + 1);
    expect(momentAt(9, 0.8)).toMatchObject({ open: 1, focus: 3 });
  });
});

describe('rowAt', () => {
  it('starts as four tiles across the screen, its sides free', () => {
    const { steps } = rowAt(LAPTOP, CLOSED);

    expect(steps.map(({ morph }) => morph)).toEqual([0, 0, 0, 0]);
    for (const gap of gaps(LAPTOP, steps)) expect(gap).toBeCloseTo(20);
    expect(sides(LAPTOP, steps)[0]!.left).toBeCloseTo(-720 + 0.04 * 1440);
    expect(sides(LAPTOP, steps)[3]!.right).toBeCloseTo(720 - 0.04 * 1440);
  });

  it('never draws a tile wider than 55 % of a card', () => {
    const { steps } = rowAt({ ...LAPTOP, width: 2560, height: 1400 }, CLOSED);

    for (const { tile } of steps) expect(tile).toBeCloseTo(0.55 * 630);
  });

  it('draws the tiles smaller on a low screen, each whole over the dots', () => {
    const low = { ...LAPTOP, height: 480 };

    const { steps } = rowAt(low, CLOSED);

    for (const { y, tile } of steps) expect(y + 60 + tile * 1.29).toBeCloseTo(480 - 36);
    const opened = rowAt(low, { open: 1, focus: 0 }).steps[1]!;
    expect(opened.tile).toBeCloseTo(0.8 * steps[1]!.tile);
    expect(opened.y + 60 + opened.tile * 1.29).toBeLessThan(480 - 36);
  });

  it('never shrinks its cards away on a window too low for them, as a page zoomed in has', () => {
    const lowest = { ...PHONE, width: 341, height: 156 };

    const closed = rowAt(lowest, CLOSED).steps;
    const opened = rowAt(lowest, { open: 1, focus: 1 }, SWELLED).steps;

    for (const { tile } of closed) expect(tile).toBeGreaterThan(60);
    expect(opened[1]!.whole).toBeCloseTo(160 / 420);
    expect(opened[1]!.y).toBeCloseTo(closed[1]!.y);
  });

  it('has the cards nearer one another on a phone', () => {
    for (const focus of [0, 0.5, 1]) {
      const { steps } = rowAt(PHONE, { open: 1, focus });
      for (const gap of gaps(PHONE, steps)) expect(gap).toBeCloseTo(8);
    }
    for (const gap of gaps(PHONE, rowAt(PHONE, CLOSED).steps)) expect(gap).toBeCloseTo(8);
    const first = rowAt({ ...PHONE, width: 650 }, CLOSED).steps;
    for (const gap of gaps(PHONE, first)) expect(gap).toBeCloseTo(20);
  });

  it('shows the card in focus whole, in the middle of the screen, and the others as tiles', () => {
    const { steps } = rowAt(LAPTOP, { open: 1, focus: 1 });

    expect(steps.map(({ morph }) => morph)).toEqual([0, 1, 0, 0]);
    expect(steps[1]!.x).toBeCloseTo(-315);
    for (const gap of gaps(LAPTOP, steps)) expect(gap).toBeCloseTo(20);
  });

  it('makes the tiles smaller as the first card grows, and no larger until their turn', () => {
    const tile = rowAt(LAPTOP, CLOSED).steps[2]!.tile;
    expect(rowAt(LAPTOP, { open: 0.5, focus: 0 }).steps[2]!.tile).toBeCloseTo(0.9 * tile);
    for (const focus of [0, 0.3, 0.7, 1]) {
      const { steps } = rowAt(LAPTOP, { open: 1, focus });
      expect(steps[2]!.tile).toBeCloseTo(0.8 * tile);
      expect(steps[3]!.tile).toBeCloseTo(0.8 * tile);
    }
  });

  it('keeps the tiles as small as they are on a phone, where they are as wide as their pills', () => {
    const { tile, y } = rowAt(PHONE, CLOSED).steps[2]!;
    for (const open of [0.5, 1]) {
      const [first, , third] = rowAt(PHONE, { open, focus: 0 }).steps;
      expect(third!.tile).toBeCloseTo(tile);
      expect(third!.y - y).toBeCloseTo(first!.y - y);
    }
    const tablet = { ...PHONE, width: 650 };
    const { steps } = rowAt(tablet, { open: 1, focus: 0 });
    expect(steps[2]!.tile).toBeCloseTo(0.8 * rowAt(tablet, CLOSED).steps[2]!.tile);
  });

  it('stands a tile beside the card in focus lower than it, by part of what it has shrunk', () => {
    const tile = rowAt(LAPTOP, CLOSED).steps[0]!.tile;
    const lowered = 0.35 * 0.2 * tile * 1.29;
    for (const open of [0.4, 1]) {
      const [first, ...others] = rowAt(LAPTOP, { open, focus: 0 }).steps;
      for (const { y } of others) expect(y).toBeCloseTo(first!.y + lowered * open);
    }
    const [first, second, third] = rowAt(LAPTOP, { open: 1, focus: 0.5 }).steps;
    expect(first!.y).toBeCloseTo(second!.y);
    expect(third!.y).toBeCloseTo(second!.y + lowered * (0.5 / 0.85));
  });

  it('brings a card to the focus a little smaller than it is, until it swells', () => {
    const moment = { open: 1, focus: 1 };
    expect(rowAt(LAPTOP, moment).steps[1]!.whole).toBeCloseTo(0.94);
    expect(rowAt(LAPTOP, moment, [0, 0.5, 0, 0]).steps[1]!.whole).toBeCloseTo(0.97);
    expect(rowAt(LAPTOP, moment, [0, 1, 0, 0]).steps[1]!.whole).toBe(1);
    expect(rowAt(LAPTOP, moment, [0, 1.2, 0, 0]).steps[1]!.whole).toBeCloseTo(1.012);
  });

  it('has the others make room for a card that swells, on both sides', () => {
    const moment = { open: 1, focus: 1 };
    const still = rowAt(LAPTOP, moment).steps;

    const { steps } = rowAt(LAPTOP, moment, [0, 1, 0, 0]);

    expect(still.map(({ push }) => push)).toEqual([0, 0, 0, 0]);
    expect(steps.map(({ x }) => x)).toEqual(still.map(({ x }) => x));
    expect(steps.map(({ push }) => push)).toEqual([
      expect.closeTo(-18.9),
      0,
      expect.closeTo(18.9),
      expect.closeTo(18.9),
    ]);
    for (const gap of gaps(LAPTOP, steps)) expect(gap).toBeCloseTo(20);
  });

  it('keeps the gaps between two cards that swell, each less the more it is a tile', () => {
    const low = { ...LAPTOP, height: 600 };
    for (const focus of [0.3, 0.5, 1.6]) {
      const { steps } = rowAt(low, { open: 1, focus }, SWELLED);
      for (const gap of gaps(low, steps)) expect(gap).toBeCloseTo(20);
    }
  });

  it('keeps a card whole while it is near the focus, and grows it on its way there', () => {
    const whole = rowAt(LAPTOP, { open: 1, focus: 0.15 }).steps;
    expect(whole[0]!.morph).toBe(1);
    expect(whole[1]!.morph).toBeCloseTo(0.15 / 0.85);

    const between = rowAt(LAPTOP, { open: 1, focus: 0.5 }).steps;
    expect(between[0]!.morph).toBeCloseTo(0.5 / 0.85);
    expect(between[1]!.morph).toBeCloseTo(0.5 / 0.85);
    for (const gap of gaps(LAPTOP, between)) expect(gap).toBeCloseTo(20);
    const [first, second] = sides(LAPTOP, between);
    expect((first!.left + first!.right) / 2).toBeCloseTo(-(second!.left + second!.right) / 2);
  });

  it('opens evenly: the gaps stay as they are while the first card grows', () => {
    for (const open of [0.2, 0.5, 0.9]) {
      const { steps } = rowAt(LAPTOP, { open, focus: 0 });
      expect(steps[0]!.morph).toBe(open);
      const [first, second] = sides(LAPTOP, steps);
      expect(second!.left - first!.right).toBeCloseTo(20);
    }
  });

  it('draws a card taller than the room under the heading smaller, down to the dots', () => {
    const { steps } = rowAt({ ...LAPTOP, height: 600 }, { open: 1, focus: 3 }, SWELLED);

    expect(steps[3]!.whole).toBeLessThan(1);
    expect(steps[3]!.y + 60 + 640 * steps[3]!.whole).toBeCloseTo(600 - 36);
  });

  it('stands an open step a little under its first place, or in the middle of a tight room', () => {
    const top = rowAt(LAPTOP, CLOSED).steps[0]!.y;
    expect(rowAt(LAPTOP, { open: 1, focus: 0 }).steps[0]!.y).toBeCloseTo(top + 0.08 * 900);
    expect(rowAt(LAPTOP, { open: 0.5, focus: 0 }).steps[0]!.y).toBeCloseTo(top + 0.04 * 900);

    const tight = { ...LAPTOP, height: 870 };
    const step = rowAt(tight, { open: 1, focus: 3 }, SWELLED).steps[3]!;
    const above = step.y - rowAt(tight, CLOSED).steps[3]!.y;
    expect(870 - 36 - (step.y + 60 + 640 * step.whole)).toBeCloseTo(above);
    expect(above).toBeGreaterThan(0);
  });

  it('keeps the heading at the top of the screen, on a phone under the account corner', () => {
    expect(rowAt(LAPTOP, CLOSED).headingTop).toBe(45);
    expect(rowAt(LAPTOP, { open: 1, focus: 2 }).headingTop).toBe(45);
    expect(rowAt({ ...LAPTOP, height: 200 }, CLOSED).headingTop).toBe(16);
    expect(rowAt(PHONE, CLOSED).headingTop).toBe(59);
    expect(rowAt({ ...PHONE, height: 1400 }, CLOSED).headingTop).toBe(70);
    expect(rowAt(LAPTOP, CLOSED).steps[0]!.y).toBe(45 + 40 + 36);
  });

  it('starts the stage higher by what the heading stands lower', () => {
    expect(rowAt(LAPTOP, CLOSED).lift).toBe(45 - 16);
  });

  it.each([LAPTOP, PHONE])(
    'fades out the steps beside the last one as it all goes up, before they reach the logo',
    (screen) => {
      const at = (up: number) =>
        rowAt(screen, momentAt(TOUR_SCREENS - 1 + up / screen.height, 0.8)).steps;
      const opacities = (up: number) =>
        at(up).map(({ opacity }) => expect.closeTo(opacity) as number);
      const toTheLogo = at(0)[2]!.y - 40;

      expect(rowAt(screen, CLOSED).steps.map(({ opacity }) => opacity)).toEqual([1, 1, 1, 1]);
      expect([1, 1, 1, 1]).toEqual(opacities(0));
      expect([0.5, 0.5, 0.5, 1]).toEqual(opacities(toTheLogo / 2));
      expect([0, 0, 0, 1]).toEqual(opacities(toTheLogo));
      expect([0, 0, 0, 1]).toEqual(opacities(screen.height));
    },
  );

  it('has a band behind the heading and the tiles, gone before the row is open', () => {
    const { band, steps } = rowAt(LAPTOP, CLOSED);
    expect(band.top).toBe(45 - 28);
    expect(band.height).toBeCloseTo(steps[0]!.y + 60 + steps[0]!.tile * 1.29 + 64 - band.top);
    expect(band.opacity).toBe(1);
    const half = rowAt(LAPTOP, { open: 0.35, focus: 0 }).band;
    expect(half.opacity).toBeCloseTo(0.5);
    expect(half.height).toBeCloseTo(band.height);
    expect(rowAt(LAPTOP, { open: 0.7, focus: 0 }).band.opacity).toBe(0);
    expect(rowAt(LAPTOP, { open: 1, focus: 0 }).band.opacity).toBe(0);
  });
});

describe('greenAt', () => {
  const LEAVES = TOUR_SCREENS - 1;

  it('comes in over the last half screen before the tour and is whole as its first card is', () => {
    expect(greenAt(-0.5, 0.9)).toBe(0);
    expect(greenAt(-0.25, 0.9)).toBeCloseTo(0.5);
    expect(greenAt(0, 0.9)).toBe(1);
    expect(greenAt(2, 0.9)).toBe(1);
  });

  it('waits for the first scroll on a page whose tour starts sooner than that', () => {
    expect(greenAt(-0.4, 0.4)).toBe(0);
    expect(greenAt(-0.37, 0.4)).toBeCloseTo(0);
    expect(greenAt(-0.185, 0.4)).toBeCloseTo(0.5);
    expect(greenAt(0, 0.4)).toBe(1);
  });

  it('goes out again as the tour leaves', () => {
    expect(greenAt(LEAVES - 0.15, 0.9)).toBe(1);
    expect(greenAt(LEAVES + 0.225, 0.9)).toBeCloseTo(0.5);
    expect(greenAt(LEAVES + 0.6, 0.9)).toBe(0);
    expect(greenAt(LEAVES + 2, 0.9)).toBe(0);
  });
});
