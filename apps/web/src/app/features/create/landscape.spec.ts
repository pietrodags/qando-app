import { Landscape, type LandscapeShape } from './landscape';

const FRAME_MS = 16;
const LONG_MS = 3000;
const PLAIN = 0;
const HILL = 1;
const MOUNTAIN = 2;

function points(path: string): [number, number][] {
  return [...path.matchAll(/[ML](\S+) (\S+?)(?=[LZ]|$)/g)].map(([, x, y]) => [
    Number(x),
    Number(y),
  ]);
}

/** How far down the drawing `path` is at `left`, both in hundredths, as the drawing's places. */
function topOf(path: string, left: number): number {
  const line = points(path);
  const x = left * 10;
  const after = line.findIndex(([at]) => at >= x);
  const [toX, toY] = line[after] ?? [NaN, NaN];
  const [fromX, fromY] = line[Math.max(0, after - 1)] ?? [NaN, NaN];
  const y = toX === fromX ? toY : fromY + ((toY - fromY) * (x - fromX)) / (toX - fromX);
  return (y / 76) * 100;
}

const tops = ({ spots }: LandscapeShape): number[] => spots.map(({ top }) => top);
const glows = ({ spots }: LandscapeShape): number[] => spots.map(({ glow }) => glow);

describe('Landscape', () => {
  let landscape: Landscape;

  beforeEach(() => {
    landscape = new Landscape();
    landscape.aim(HILL, null);
    landscape.arrive();
  });

  function played(): LandscapeShape[] {
    const frames: LandscapeShape[] = [];
    while (!landscape.still && frames.length < LONG_MS / FRAME_MS) {
      landscape.advance(FRAME_MS);
      frames.push(landscape.shape());
    }
    expect(landscape.still).toBe(true);
    return frames;
  }

  it('climbs from a plain to a hill and from it to a mountain, each spot on the ground', () => {
    const { ground, spots } = landscape.shape();
    const [plain = NaN, hill = NaN, mountain = NaN] = tops(landscape.shape());

    expect(plain - hill).toBeGreaterThan(20);
    expect(hill - mountain).toBeGreaterThan(20);
    expect(mountain).toBeGreaterThan(10);
    for (const { left, top } of spots) expect(top).toBeCloseTo(topOf(ground, left), 0);
    expect(spots.map(({ left }) => Math.round(left))).toEqual([17, 50, 83]);
  });

  it('is as wide and as tall as its box, the light of each spot falling around it', () => {
    const { ground, spots } = landscape.shape();
    const [x, y, width = NaN, height = NaN] = landscape.box.split(' ').map(Number);

    expect([x, y]).toEqual([0, 0]);
    expect(points(ground).at(-2)?.[0]).toBe(width);
    expect(points(ground).at(-2)?.[1]).toBeGreaterThan(height);
    for (const { left, top, light } of spots) {
      expect((light[0] + light[1]) / 2).toBeCloseTo((left / 100) * width, 5);
      expect(light[1] - light[0]).toBeGreaterThan(width / 4);
      expect(light[1] - light[0]).toBeLessThan(width / 2);
      const [, onGround = NaN] =
        points(ground).find(([along]) => along >= (left / 100) * width) ?? [];
      expect((top / 100) * height).toBeCloseTo(onGround, 0);
    }
  });

  it('goes down between the hill and the mountain, and after it', () => {
    const { ground } = landscape.shape();

    expect(topOf(ground, 65)).toBeGreaterThan(topOf(ground, 50) + 10);
    expect(topOf(ground, 100)).toBeGreaterThan(topOf(ground, 83) + 10);
    expect(topOf(ground, 0)).toBeCloseTo(topOf(ground, 16), 0);
  });

  it('is filled from one side to the other and down past its foot', () => {
    for (const path of [landscape.shape().ground, landscape.behind]) {
      const outline = points(path);
      const surface = outline.slice(0, -2);

      expect(surface[0]?.[0]).toBe(0);
      expect(surface.at(-1)?.[0]).toBe(1000);
      expect(surface.length).toBeGreaterThan(50);
      expect(outline.slice(-2).map(([x]) => x)).toEqual([1000, 0]);
      for (const [, y] of outline.slice(-2)) expect(y).toBeGreaterThan(76);
      expect(path.endsWith('Z')).toBe(true);
    }
  });

  it('has other hills behind, seen over the ground at some places and hidden at others', () => {
    const { ground } = landscape.shape();
    const over = Array.from({ length: 101 }, (_, left) => left).filter(
      (left) => topOf(landscape.behind, left) < topOf(ground, left) - 1,
    );

    expect(over.length).toBeGreaterThan(10);
    expect(over.length).toBeLessThan(60);
  });

  it('is lined with contours, one under another, that follow the ground', () => {
    const { ground, contours } = landscape.shape();

    expect(contours).toHaveLength(8);
    for (const left of [17, 50, 83]) {
      const under = contours.map((contour) => topOf(contour, left));
      expect(under[0]).toBeGreaterThan(topOf(ground, left));
      expect([...under].sort((a, b) => a - b)).toEqual(under);
    }
    const [first = ''] = contours;
    expect(topOf(first, 17)).toBeGreaterThan(topOf(first, 50));
    expect(topOf(first, 50)).toBeGreaterThan(topOf(first, 83));
    expect(first).not.toContain('Z');
  });

  it('has the point on the spot it is aimed at once it arrives', () => {
    for (const at of [PLAIN, HILL, MOUNTAIN]) {
      landscape.aim(at, null);
      expect(landscape.still).toBe(false);
      landscape.arrive();

      const { point, spots } = landscape.shape();
      expect(landscape.still).toBe(true);
      expect(point.left).toBeCloseTo(spots[at]?.left ?? NaN, 5);
      expect(point.top).toBeCloseTo(spots[at]?.top ?? NaN, 5);
    }
  });

  it('takes the point along the ground to another spot, without a jump', () => {
    landscape.aim(PLAIN, null);
    landscape.arrive();
    landscape.aim(MOUNTAIN, null);

    const frames = played();

    let before = landscape.shape().spots[PLAIN]?.left ?? NaN;
    for (const { point, ground } of frames) {
      expect(point.top).toBeCloseTo(topOf(ground, point.left), 0);
      expect(Math.abs(point.left - before)).toBeLessThan(6);
      before = point.left;
    }
    const { point, spots } = landscape.shape();
    expect(point.left).toBeCloseTo(spots[MOUNTAIN]?.left ?? NaN, 5);
    expect(frames.length * FRAME_MS).toBeGreaterThan(400);
    expect(frames.length * FRAME_MS).toBeLessThan(1200);
    // Past its end, it would seem to look for its place.
    expect(Math.max(...frames.map((frame) => frame.point.left))).toBeLessThan(point.left + 0.5);
  });

  it('turns the point round when it is sent back half-way, going on a little first', () => {
    landscape.aim(PLAIN, null);
    landscape.arrive();
    landscape.aim(MOUNTAIN, null);
    landscape.advance(150);
    const turned = landscape.shape().point.left;

    landscape.aim(PLAIN, null);
    const lefts = played().map(({ point }) => point.left);

    expect(lefts[0]).toBeGreaterThan(turned);
    expect((lefts[0] ?? NaN) - turned).toBeLessThan(6);
    expect(lefts.at(-1)).toBeCloseTo(landscape.shape().spots[PLAIN]?.left ?? NaN, 5);
  });

  it.each([PLAIN, MOUNTAIN])(
    'swells and lights up the ground of the spot near alone: %i',
    (near) => {
      const before = landscape.shape();

      landscape.aim(HILL, near);
      const frames = played();

      const after = landscape.shape();
      for (const spot of [PLAIN, HILL, MOUNTAIN]) {
        const rise = (tops(before)[spot] ?? NaN) - (tops(after)[spot] ?? NaN);
        if (spot === near) {
          expect(rise).toBeGreaterThan(5);
          expect(rise).toBeLessThan(10);
        } else {
          expect(rise).toBeCloseTo(0, 5);
        }
        expect(glows(after)[spot]).toBe(spot === near ? 1 : 0);
      }
      expect(after.point).toEqual(before.point);
      const heights = frames.map((frame) => tops(frame)[near] ?? NaN);
      expect(Math.min(...heights)).toBeLessThan((tops(after)[near] ?? NaN) - 0.2);
      expect(Math.max(...frames.map((frame) => glows(frame)[near] ?? NaN))).toBe(1);
      expect(frames.length * FRAME_MS).toBeLessThan(900);
    },
  );

  it('spreads the contours as the ground swells: the lowest hardly moves', () => {
    const before = landscape.shape().contours;

    landscape.aim(HILL, MOUNTAIN);
    landscape.arrive();

    const after = landscape.shape().contours;
    const rises = before.map((contour, at) => topOf(contour, 83) - topOf(after[at] ?? '', 83));
    expect([...rises].sort((a, b) => b - a)).toEqual(rises);
    expect(rises[0]).toBeGreaterThan(5);
    expect(rises.at(-1)).toBeGreaterThan(0);
    expect(rises.at(-1)).toBeLessThan(2);
  });

  it('goes back to its rest once no spot is near, never darker than unlit', () => {
    const rest = landscape.shape();
    landscape.aim(HILL, MOUNTAIN);
    landscape.arrive();

    landscape.aim(HILL, null);
    const frames = played();

    expect(landscape.shape()).toEqual(rest);
    expect(Math.min(...frames.flatMap(glows))).toBe(0);
  });

  it('draws the same whatever the time between frames', () => {
    const slow = new Landscape();
    slow.aim(HILL, null);
    slow.arrive();
    for (const one of [landscape, slow]) one.aim(PLAIN, MOUNTAIN);

    for (let frame = 0; frame < 10; frame++) landscape.advance(FRAME_MS);
    slow.advance(10 * FRAME_MS);

    const [often, once] = [landscape.shape(), slow.shape()];
    expect(once.point.left).toBeCloseTo(often.point.left, 6);
    expect(glows(once)[MOUNTAIN]).toBeCloseTo(glows(often)[MOUNTAIN] ?? NaN, 6);
  });
});
