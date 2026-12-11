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
const ROW_SIDE = 0.04;
const TILE_MOST = 0.55;
// A tile's size once the row is open, as a share of what it was before, and how far down it stands
// then, as a share of the height that it loses.
const ASIDE = 0.8;
const ASIDE_LOWERED = 0.35;
// The size a card comes to the focus at, as a share of its own, before it swells.
const ARRIVES_AT = 0.94;

const EDGE = 16;
const HEADING_TOP = 0.05;
// On a narrow screen the heading, nearly as wide as it, starts under the account's corner.
const UNDER_CORNER = 59;
const HEADING_GAP = 28;
const DROP = 0.04;
const DOTS_ROOM = 36;
// A page zoomed in can leave a card less than no room, which would draw it upside down.
const ROOM_LEAST = 160;

// The page's background turns green over the last `GREEN_OVER` screen heights before the tour, or
// from the page's first `GREEN_FROM`, and back from `GREEN_STAYS` before the tour leaves to
// `GREEN_GONE` after.
const GREEN_OVER = 0.5;
const GREEN_FROM = 0.03;
const GREEN_STAYS = 0.15;
const GREEN_GONE = 0.6;

// How far the tour has left with the page as its last card starts to fade out, and once it has
// gone: sooner, the top of the screen would be empty; later than 0.93, the page could end before.
const FADES_FROM = 0.6;
const FADED_BY = 0.88;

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
  /** How far the cards that swell push it aside, over `x`. */
  readonly push: number;
  readonly morph: number;
  readonly tile: number;
  readonly whole: number;
  readonly opacity: number;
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

/** How far the last card has faded out, from 0 to 1; `screens` as for `momentAt`. */
export function fadedAt(screens: number): number {
  const leaves = TOUR_SCREENS - 1;
  return shareOf(screens, leaves + FADES_FROM, leaves + FADED_BY);
}

/**
 * Where everything in the row is. With the focus on the first step, every place is linear in
 * `open`, so its two ends make the whole move; the band's opacity is, up to `BAND_GONE_BY`.
 * `swelled`, how far each card has grown as it plays (`Swell`), changes no `x` or `y`.
 */
export function rowAt(
  screen: RowScreen,
  { open, focus }: Moment,
  swelled: readonly number[] = [],
): Row {
  const { width, height, headingHeight, cardWidth, cardTop, cardHeights } = screen;
  const headingTop = Math.max(width < NARROW ? UNDER_CORNER : EDGE, HEADING_TOP * height);
  const top = headingTop + headingHeight + HEADING_GAP;
  const room = Math.max(height - DOTS_ROOM - top - cardTop, ROOM_LEAST);
  const gap = width < NARROW ? GAP_NARROW : GAP;

  const across = (width * (1 - 2 * ROW_SIDE) - LAST * gap) / (STEPS * cardWidth);
  const lowest = room / (cardWidth * TILE_RATIO);
  const small = Math.min(TILE_MOST, across, lowest);
  // On a phone a tile is already as wide as its pill.
  const aside = width < NARROW ? small : small * ASIDE;
  const lowered = cardWidth * (small - aside) * TILE_RATIO * ASIDE_LOWERED;

  const cards = cardHeights.map((tall, step) => {
    const near = Math.min(Math.abs(step - focus), 1);
    const grown = Math.min(1, (1 - near) / (1 - WHOLE_WITHIN));
    const fits = Math.min(1, room / tall);
    const arrives = fits * ARRIVES_AT;
    const swells = (fits - arrives) * (swelled[step] ?? 0);
    const opened = {
      width: cardWidth * mix(aside, arrives, grown),
      height: mix(cardWidth * aside * TILE_RATIO, tall * fits, grown),
    };
    return { grown, arrives, swells, opened };
  });

  const middles: number[] = [];
  let edge = 0;
  for (const { opened } of cards) {
    middles.push(edge + opened.width / 2);
    edge += opened.width + gap;
  }
  const from = Math.floor(focus);
  const inFocus = mix(middles[from] ?? 0, middles[Math.min(from + 1, LAST)] ?? 0, focus - from);

  const steps = cards.map(({ grown, arrives, swells, opened }, step) => {
    const morph = grown * open;
    const drop = Math.min(DROP * height, (room - opened.height) / 2);
    const closedMiddle = (step - LAST / 2) * (cardWidth * small + gap);
    const drawn = mix(cardWidth * small, opened.width, open);
    return {
      x: mix(closedMiddle, (middles[step] ?? 0) - inFocus, open) - cardWidth / 2,
      y: top + (drop + lowered * (1 - grown)) * open,
      push: cards.reduce((push, other, index) => {
        const extra = cardWidth * other.swells * other.grown * open;
        return push + (Math.sign(step - index) * extra) / 2;
      }, 0),
      morph,
      // Such that what is drawn, from the tile to the card by `morph`, is as wide as `drawn`.
      tile: morph < 1 ? (drawn - cardWidth * arrives * morph) / (1 - morph) : cardWidth * aside,
      whole: arrives + swells,
      opacity: mix(1, grown, open),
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

/** `smooth` as a CSS easing. */
export const OPENING_EASE = 'cubic-bezier(0.33333, 0, 0.66667, 1)';

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function mix(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}
