import { type Shot, poseOf, sharpBandOf } from './lens-pose';

const SHOT: Shot = {
  focus: '.question',
  at: 0.42,
  zoom: 1.12,
  tilt: { x: 30, y: -22, z: -31 },
  distance: 1.4,
};
const TILE = { morph: 0, tile: 315, whole: 1, width: 630, height: 300 };
const FOCUS = { x: 300, y: 40 };

/** The numbers of a CSS function in the pose's transform. */
function numbers(transform: string, name: string): number[] {
  const inside = new RegExp(`${name}\\(([^)]*)\\)`).exec(transform)?.[1] ?? '';
  return inside.split(',').map(parseFloat);
}

describe('poseOf', () => {
  it('frames the detail in an upright tile, close up, at an angle and out of focus', () => {
    const pose = poseOf(SHOT, TILE, FOCUS);

    expect(pose.width).toBe(315);
    expect(pose.height).toBeCloseTo(406.35);
    expect(pose.radius).toBeCloseTo(18.9);
    expect(pose.away).toBe(1);
    expect(pose.blur).toBe(1);
    expect(pose.origin).toBe('300.00px 40.00px');
    // The detail in the middle of the card's box, where the tile is, and 42 % down the tile.
    expect(numbers(pose.transform, 'translate')).toEqual([15, 130.67]);
    expect(numbers(pose.transform, 'rotateZ')).toEqual([-31]);
    expect(numbers(pose.transform, 'rotateX')).toEqual([30]);
    expect(numbers(pose.transform, 'rotateY')).toEqual([-22]);
    expect(numbers(pose.transform, 'scale')).toEqual([1.12]);
    expect(numbers(pose.transform, 'perspective')).toEqual([441]);
  });

  it('looks beside the detail where the shot says so, in shares of the card', () => {
    const { transform, origin } = poseOf({ ...SHOT, nudge: { x: 0.1, y: -0.02 } }, TILE, FOCUS);

    expect(origin).toBe('363.00px 27.40px');
    expect(numbers(transform, 'translate')).toEqual([-48, 143.27]);
  });

  it('keeps the camera off a card so tall that it would reach it', () => {
    const tall = poseOf(SHOT, { ...TILE, height: 900 }, FOCUS);

    expect(numbers(tall.transform, 'perspective')[0]).toBeCloseTo(872.18, 1);
    const turned = { ...SHOT, tilt: { x: -40, y: 20, z: 0 } };
    const other = poseOf(turned, { ...TILE, height: 900 }, { x: 300, y: 860 });
    expect(numbers(other.transform, 'perspective')[0]).toBeCloseTo(1025.39, 1);
  });

  it('shows a detail too in a narrow tile, its corners as small as it', () => {
    const narrow = poseOf(SHOT, { ...TILE, tile: 84 }, FOCUS);

    expect(numbers(narrow.transform, 'scale')).toEqual([0.504]);
    expect(narrow.blur).toBeCloseTo(0.45);
    expect(narrow.radius).toBeCloseTo(5.04);
  });

  it('has corners no rounder than a card', () => {
    expect(poseOf(SHOT, { ...TILE, tile: 500 }, FOCUS).radius).toBe(24);
  });

  it('straightens the card and clears its focus as it grows to the card itself', () => {
    const half = poseOf(SHOT, { ...TILE, morph: 0.5, whole: 0.8 }, FOCUS);

    expect(half.width).toBeCloseTo((315 + 504) / 2);
    expect(half.height).toBeCloseTo((406.35 + 240) / 2);
    expect(half.radius).toBeCloseTo((18.9 + 19.2) / 2);
    expect(half.away).toBe(0.5);
    expect(half.blur).toBeCloseTo(0.5 ** 1.6);
    expect(numbers(half.transform, 'scale')).toEqual([0.96]);
    expect(numbers(half.transform, 'rotateZ')).toEqual([-15.5]);
    expect(numbers(half.transform, 'translate')).toEqual([9, 61.33]);
  });

  it('ends as the card itself, where the card is', () => {
    const { transform, width, height, radius } = poseOf(SHOT, { ...TILE, morph: 1 - 1e-9 }, FOCUS);

    expect([width, height, radius].map(Math.round)).toEqual([630, 300, 24]);
    expect(numbers(transform, 'scale')).toEqual([1]);
    expect(numbers(transform, 'translate').map(Math.abs)).toEqual([0, 0]);
  });
});

describe('sharpBandOf', () => {
  it("runs along the card's lines of text", () => {
    expect(sharpBandOf(SHOT).angle).toBe(149);
  });

  it('is across the tile where the detail is', () => {
    expect(sharpBandOf({ ...SHOT, at: 0.5 }).at).toBe(0.5);
    expect(sharpBandOf({ ...SHOT, tilt: { x: 0, y: 0, z: 0 } }).at).toBeCloseTo(0.42);
    expect(sharpBandOf(SHOT).at).toBeCloseTo(0.4455, 3);
    expect(sharpBandOf({ ...SHOT, tilt: { ...SHOT.tilt, z: 31 } }).at).toBeCloseTo(0.4455, 3);
  });
});
