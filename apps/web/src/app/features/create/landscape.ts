/** In hundredths of the drawing's width and height, from its top left. */
export interface Place {
  readonly left: number;
  readonly top: number;
}

export interface Spot extends Place {
  /** From 0 to 1. */
  readonly glow: number;
}

/** `ground` and `contours` are SVG paths. */
export interface LandscapeShape {
  readonly ground: string;
  readonly contours: readonly string[];
  readonly spots: readonly Spot[];
  readonly point: Place;
}

interface Pull {
  /** How fast it goes, in radians a second. */
  readonly pace: number;
  /** Under 1, it goes past its end: the lower, the further. */
  readonly damping: number;
  /** As near its end as nobody sees it move. */
  readonly unseen: number;
}

const WIDTH = 1000;
const HEIGHT = 76;
const FOOT = 8;
const CLIMB = 58;
const STEPS = 100;
const CONTOURS = 8;
const CONTOUR_GAP = 7;
const SWELL = 6;
const SWELL_REACH = 0.21;

/**
 * A plain, a hill and a mountain, with a spot on each and a point that goes from one to another
 * along the ground. Pure state, no screen: the caller tells it how much time went by. Its paths are
 * drawn in the box `0 0 1000 76`.
 */
export class Landscape {
  /** Other hills, seen behind: an SVG path that never changes. */
  readonly behind: string;

  /** Where the land turns: how far along it and how high, both from 0 to 1. */
  private readonly turns: readonly (readonly [number, number])[] = [
    [0, 0.1],
    [0.17, 0.1],
    [0.32, 0.14],
    [0.5, 0.47],
    [0.655, 0.24],
    [0.833, 0.8],
    [1, 0.38],
  ];
  private readonly spots = [1 / 6, 1 / 2, 5 / 6];
  private readonly walk = new Spring({ pace: 9.5, damping: 0.92, unseen: 0.0005 });
  private readonly swells = this.spots.map(
    () => new Spring({ pace: 17, damping: 0.62, unseen: 0.004 }),
  );

  constructor() {
    this.behind = filled(
      (x) =>
        0.82 * (HEIGHT - FOOT - CLIMB * this.heightAt(Math.min(1, 0.93 * x + 0.1))) +
        12 +
        5 * Math.sin(7 * x),
    );
  }

  get still(): boolean {
    return this.springs().every((spring) => spring.still);
  }

  /** The spot the point goes to, and the one whose ground swells and lights up, if any. */
  aim(at: number, near: number | null): void {
    this.walk.end = this.spots[at] ?? 0;
    for (const [spot, swell] of this.swells.entries()) swell.end = spot === near ? 1 : 0;
  }

  /** At once, with no motion. */
  arrive(): void {
    for (const spring of this.springs()) spring.arrive();
  }

  advance(ms: number): void {
    for (const spring of this.springs()) spring.advance(ms / 1000);
  }

  shape(): LandscapeShape {
    const swell = (x: number): number => this.swellAt(x);
    const ground = (x: number): number =>
      HEIGHT - FOOT - CLIMB * this.heightAt(x) - SWELL * swell(x);
    const place = (x: number): Place => ({ left: 100 * x, top: (100 * ground(x)) / HEIGHT });
    return {
      ground: filled(ground),
      contours: Array.from({ length: CONTOURS }, (_, contour) =>
        line(
          (x) =>
            ground(x) +
            (contour + 1) * CONTOUR_GAP * (0.55 + 0.45 * this.heightAt(x)) +
            // Under a swelling they spread, the lowest nearly where it was.
            (contour / CONTOURS) * SWELL * swell(x),
        ),
      ),
      spots: this.spots.map((x, spot) => ({
        ...place(x),
        glow: Math.min(1, Math.max(0, this.swells[spot]?.at ?? 0)),
      })),
      point: place(this.walk.at),
    };
  }

  private springs(): readonly Spring[] {
    return [this.walk, ...this.swells];
  }

  private heightAt(x: number): number {
    const next = this.turns.findIndex(([along]) => along >= x);
    const [to, high] = this.turns[next] ?? [1, 0];
    const [from, low] = this.turns[next - 1] ?? [0, high];
    const way = to === from ? 1 : (x - from) / (to - from);
    return low + (high - low) * (0.5 - 0.5 * Math.cos(Math.PI * way));
  }

  private swellAt(x: number): number {
    return this.spots.reduce((sum, spot, index) => {
      const off = Math.min(1, Math.abs(x - spot) / SWELL_REACH);
      return sum + (this.swells[index]?.at ?? 0) * Math.cos((off * Math.PI) / 2) ** 2;
    }, 0);
  }
}

/**
 * Sent elsewhere half-way, it goes on from where it is at the speed it has. Its motion is worked
 * out from the time gone by, not added up frame by frame: a late frame draws it where it would be.
 */
class Spring {
  at = 0;
  end = 0;
  private speed = 0;

  constructor(private readonly pull: Pull) {}

  get still(): boolean {
    return this.at === this.end && this.speed === 0;
  }

  arrive(): void {
    this.at = this.end;
    this.speed = 0;
  }

  advance(seconds: number): void {
    const { pace, damping, unseen } = this.pull;
    const off = this.at - this.end;
    const swing = pace * Math.sqrt(1 - damping ** 2);
    const [sin, cos] = [Math.sin(swing * seconds), Math.cos(swing * seconds)];
    const left = Math.exp(-damping * pace * seconds);
    const push = (this.speed + damping * pace * off) / swing;
    const turn = (damping * pace * this.speed + pace ** 2 * off) / swing;
    this.at = this.end + left * (off * cos + push * sin);
    this.speed = left * (this.speed * cos - turn * sin);
    if (Math.abs(this.at - this.end) < unseen && Math.abs(this.speed) < unseen * pace) {
      this.arrive();
    }
  }
}

const rounded = (value: number): string => value.toFixed(2);

function line(yAt: (x: number) => number): string {
  const points = Array.from({ length: STEPS + 1 }, (_, step) => {
    const x = step / STEPS;
    return `${rounded(x * WIDTH)} ${rounded(yAt(x))}`;
  });
  return `M${points.join('L')}`;
}

/** Down past the drawing's foot, where its edge would show as a line. */
function filled(yAt: (x: number) => number): string {
  const floor = rounded(HEIGHT + 2);
  return `${line(yAt)}L${rounded(WIDTH)} ${floor}L${rounded(0)} ${floor}Z`;
}
