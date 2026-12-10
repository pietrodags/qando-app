/** A tile's height over its width. */
export const TILE_RATIO = 1.29;

const STEPS = 4;
const LAST = STEPS - 1;

// In screen heights.
const HOLD = 0.45;
const MOVE = 0.75;

/** How tall the tour is, in screen heights: the last of them leaves with the page. */
export const TOUR_SCREENS = STEPS * HOLD + LAST * MOVE + 1;

// How near the focus, in steps, a card is whole.
const WHOLE_WITHIN = 0.15;

const NARROW = 650;
const GAP = 20;
const GAP_NARROW = 8;
// The least room at the row's sides, as a share of the screen's width.
const ROW_SIDE = 0.04;
// A tile's width, as a share of a card's: at most, and at least beside the card in focus.
const TILE_MOST = 0.55;
const TILE_LEAST = 0.42;

const EDGE = 16;
// Where the heading stands, as a share of the screen's height.
const HEADING_TOP = 0.05;
// On a narrow screen the heading, nearly as wide as it, starts under the account's corner.
const UNDER_CORNER = 59;
const HEADING_GAP = 36;
// How far under their first place the steps stand once the row is open, as a share of the
// screen's height.
const DROP = 0.08;
const DOTS_ROOM = 36;

// The page's background turns green over the last `GREEN_OVER` screen heights before the tour, or
// from the page's first `GREEN_FROM`, and back from `GREEN_STAYS` before the tour leaves to
// `GREEN_GONE` after.
const GREEN_OVER = 0.5;
const GREEN_FROM = 0.03;
const GREEN_STAYS = 0.15;
const GREEN_GONE = 0.6;

const BAND_OVER = 28;
const BAND_UNDER = 64;
/** How far open the row is when its band has gone: as it opens, the tiles leave the band's box. */
export const BAND_GONE_BY = 0.7;

/** What the row is laid out from, in pixels. */
export interface RowScreen {
  readonly width: number;
  readonly height: number;
  readonly headingHeight: number;
  readonly cardWidth: number;
  /** Where a card starts under its step's top: the room of its pill. */
  readonly cardTop: number;
  readonly cardHeights: readonly number[];
}

export interface Moment {
  /** 0 the four steps as tiles, 1 one of them in focus. */
  readonly open: number;
  /** The step in focus, from 0; between two, how far from one to the next. */
  readonly focus: number;
}

export interface RowStep {
  /** From the middle of the screen to the left of a whole card's box, whatever is drawn in it. */
  readonly x: number;
  readonly y: number;
  /** 0 the tile, 1 the card. */
  readonly morph: number;
  /** The tile's width. */
  readonly tile: number;
  /** The size the card is drawn at when whole: less than 1 where the screen is too low for it. */
  readonly whole: number;
}

export interface Row {
  readonly steps: readonly RowStep[];
  readonly headingTop: number;
  /** The lighter band behind the heading and the tiles. */
  readonly band: { readonly top: number; readonly height: number; readonly opacity: number };
  /** How far over what comes before the tour its stage starts. */
  readonly lift: number;
}

/**
 * `screens` is how far the page has scrolled past the tour's top, in screen heights, negative
 * before it; the row opens over the `opening` screens before that.
 */
export function momentAt(screens: number, opening: number): Moment {
  if (screens < 0 && opening > 0) {
    return { open: smooth(Math.max(0, 1 + screens / opening)), focus: 0 };
  }
  let left = screens;
  for (let step = 0; step < LAST; step++) {
    if (left <= HOLD) return { open: 1, focus: step };
    left -= HOLD;
    if (left < MOVE) return { open: 1, focus: step + easeInOut(left / MOVE) };
    left -= MOVE;
  }
  return { open: 1, focus: LAST };
}

/** How green the page's background is, from 0 to 1; as for `momentAt`. */
export function greenAt(screens: number, opening: number): number {
  const leaves = TOUR_SCREENS - 1;
  const coming = shareOf(screens, Math.max(-GREEN_OVER, GREEN_FROM - opening), 0);
  return coming * (1 - shareOf(screens, leaves - GREEN_STAYS, leaves + GREEN_GONE));
}

/**
 * Where everything in the row is. With the focus on the first step, every place is linear in
 * `open`, so its two ends make the whole move; the band's opacity is, up to `BAND_GONE_BY`.
 */
export function rowAt(screen: RowScreen, { open, focus }: Moment): Row {
  const { width, height, headingHeight, cardWidth, cardTop, cardHeights } = screen;
  const headingTop = Math.max(width < NARROW ? UNDER_CORNER : EDGE, HEADING_TOP * height);
  const top = headingTop + headingHeight + HEADING_GAP;
  const room = height - DOTS_ROOM - top - cardTop;
  const gap = width < NARROW ? GAP_NARROW : GAP;

  const across = (width * (1 - 2 * ROW_SIDE) - LAST * gap) / (STEPS * cardWidth);
  const lowest = room / (cardWidth * TILE_RATIO);
  const small = Math.min(TILE_MOST, across, lowest);
  const aside = Math.min(Math.max(small, TILE_LEAST), lowest);

  const cards = cardHeights.map((tall, step) => {
    const near = Math.min(Math.abs(step - focus), 1);
    const grown = Math.min(1, (1 - near) / (1 - WHOLE_WITHIN));
    const whole = Math.min(1, room / tall);
    const opened = {
      width: cardWidth * mix(aside, whole, grown),
      height: mix(cardWidth * aside * TILE_RATIO, tall * whole, grown),
    };
    return { grown, whole, opened };
  });

  const middles: number[] = [];
  let edge = 0;
  for (const { opened } of cards) {
    middles.push(edge + opened.width / 2);
    edge += opened.width + gap;
  }
  const from = Math.floor(focus);
  const inFocus = mix(middles[from] ?? 0, middles[Math.min(from + 1, LAST)] ?? 0, focus - from);

  const steps = cards.map(({ grown, whole, opened }, step) => {
    const morph = grown * open;
    const drop = Math.min(DROP * height, (room - opened.height) / 2);
    const closedMiddle = (step - LAST / 2) * (cardWidth * small + gap);
    const drawn = mix(cardWidth * small, opened.width, open);
    return {
      x: mix(closedMiddle, (middles[step] ?? 0) - inFocus, open) - cardWidth / 2,
      y: top + drop * open,
      morph,
      // Such that what is drawn, from the tile to the card by `morph`, is as wide as `drawn`.
      tile: morph < 1 ? (drawn - cardWidth * whole * morph) / (1 - morph) : cardWidth * aside,
      whole,
    };
  });

  const bandTop = headingTop - BAND_OVER;
  return {
    steps,
    headingTop,
    band: {
      top: bandTop,
      height: top + cardTop + cardWidth * small * TILE_RATIO + BAND_UNDER - bandTop,
      opacity: Math.max(0, 1 - open / BAND_GONE_BY),
    },
    lift: headingTop - EDGE,
  };
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
}

function shareOf(value: number, from: number, to: number): number {
  return Math.min(Math.max((value - from) / (to - from), 0), 1);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function mix(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}
