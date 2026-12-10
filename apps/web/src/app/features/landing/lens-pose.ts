import { TILE_RATIO } from './tour-row';

// The tile's width, in pixels, that a shot's zoom and the blur are given for.
const REFERENCE = 315;
// The least a narrow tile draws its shot at, as a share of the reference: smaller, it would show
// the whole card and no detail.
const LEAST = 0.45;
const CARD_RADIUS = 24;
// A tile's corners, as a share of its width.
const TILE_RADIUS = 0.06;
// The least the camera is from the card's nearest corner, as a share of how far that corner comes
// towards it: a card that reached the camera would be drawn inside out.
const CLEARANCE = 1.45;
// How much faster than the card straightens its focus clears.
const FOCUS_PULL = 1.6;

/** What a card's tile shows, as a macro photograph of it would. */
export interface Shot {
  /**
   * The detail in the middle of the tile, kept sharp, as a CSS selector: the first one found that
   * is on screen, as a card's demo may hide the part of it a shot looks at.
   */
  readonly focus: string;
  /** How far from that detail's middle the tile looks, in shares of the card's width. */
  readonly nudge?: { readonly x: number; readonly y: number };
  /** How far down the tile that is, as a share of its height. */
  readonly at: number;
  /** How large the detail is in a tile of the reference width; 1 is the card's own size. */
  readonly zoom: number;
  /** In degrees: leant back (`x`), turned (`y`) and rolled (`z`). */
  readonly tilt: { readonly x: number; readonly y: number; readonly z: number };
  /** The camera's distance, in tile widths: nearer, the perspective is stronger. */
  readonly distance: number;
}

export interface LensView {
  /** 0 the tile, 1 the card itself. */
  readonly morph: number;
  /** The tile's width. */
  readonly tile: number;
  /** The size the card is drawn at when whole. */
  readonly whole: number;
  /** The card's own box. */
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

interface Pose {
  /** The box drawn, from the card's top and in its middle. */
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  /** How blurred, 1 in a tile of the reference width. */
  readonly blur: number;
  /** 1 the tile, 0 the card itself. */
  readonly away: number;
  readonly origin: string;
  readonly transform: string;
}

/** `detail` is where the shot's detail is in the card's own box. */
export function poseOf(shot: Shot, view: LensView, detail: Point): Pose {
  const { morph, tile, whole, width, height } = view;
  const away = 1 - morph;
  const focus = {
    x: detail.x + (shot.nudge?.x ?? 0) * width,
    y: detail.y + (shot.nudge?.y ?? 0) * width,
  };
  const tileHeight = tile * TILE_RATIO;
  const unit = Math.max(tile / REFERENCE, LEAST);
  const scale = mix(whole, shot.zoom * unit, away);
  const to = {
    x: mix(width / 2 + (focus.x - width / 2) * whole, width / 2, away),
    y: mix(focus.y * whole, tileHeight * shot.at, away),
  };
  const tilt = { x: shot.tilt.x * away, y: shot.tilt.y * away };
  const camera = Math.max(
    shot.distance * tile,
    CLEARANCE * scale * towardsCamera(tilt, focus, { width, height }),
  );
  return {
    width: mix(tile, width * whole, morph),
    height: mix(tileHeight, height * whole, morph),
    radius: mix(Math.min(CARD_RADIUS, tile * TILE_RADIUS), CARD_RADIUS * whole, morph),
    blur: away ** FOCUS_PULL * unit,
    away,
    origin: `${px(focus.x)} ${px(focus.y)}`,
    transform:
      `translate(${px(to.x - focus.x)}, ${px(to.y - focus.y)}) perspective(${px(camera)}) ` +
      `rotateZ(${deg(shot.tilt.z * away)}) rotateX(${deg(tilt.x)}) rotateY(${deg(tilt.y)}) ` +
      `scale(${scale.toFixed(4)})`,
  };
}

/**
 * The tile's sharp band: the angle of the gradient across it, in degrees, and how far along that
 * gradient its middle is.
 */
export function sharpBandOf({ at, tilt }: Shot): { readonly angle: number; readonly at: number } {
  const rolled = (tilt.z * Math.PI) / 180;
  const down = TILE_RATIO * Math.cos(rolled);
  const sideways = Math.abs(Math.sin(rolled));
  return { angle: 180 + tilt.z, at: 0.5 + ((at - 0.5) * down) / (down + sideways) };
}

export function px(value: number): string {
  return `${value.toFixed(2)}px`;
}

// How far the nearest corner of a card tilted around `middle` comes out of the screen.
function towardsCamera(
  tilt: Point,
  middle: Point,
  box: { readonly width: number; readonly height: number },
): number {
  const x = (tilt.x * Math.PI) / 180;
  const y = (tilt.y * Math.PI) / 180;
  const corners = [0, box.width].flatMap((across) =>
    [0, box.height].map(
      (down) => (down - middle.y) * Math.sin(x) - (across - middle.x) * Math.sin(y) * Math.cos(x),
    ),
  );
  return Math.max(...corners);
}

function deg(value: number): string {
  return `${value.toFixed(3)}deg`;
}

function mix(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}
