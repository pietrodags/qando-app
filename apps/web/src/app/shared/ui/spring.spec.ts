import { Spring } from './spring';

const PULL = { pace: 10, damping: 0.5 };
const FRAME_MS = 16;

describe('Spring', () => {
  let spring: Spring;

  beforeEach(() => {
    spring = new Spring(PULL);
  });

  function played(): number[] {
    const places: number[] = [];
    while (!spring.still && places.length < 1000) {
      spring.advance(FRAME_MS);
      places.push(spring.at);
    }
    return places;
  }

  it('starts still at 0, and stays there', () => {
    expect(spring.still).toBe(true);

    spring.advance(FRAME_MS);

    expect(spring.at).toBe(0);
    expect(spring.still).toBe(true);
  });

  it('goes past its end as far as its damping says, and comes to rest right on it', () => {
    spring.aim(2);
    expect(spring.still).toBe(false);

    const places = played();

    // The first swing past the end of a damped spring: e^(-πζ / √(1 - ζ²)) of the way.
    const past = Math.exp((-Math.PI * 0.5) / Math.sqrt(0.75));
    expect(Math.max(...places)).toBeCloseTo(2 * (1 + past), 2);
    expect(spring.at).toBe(2);
    expect(spring.still).toBe(true);
  });

  it('swings at its pace', () => {
    spring.aim(1);

    // Half a turn at 10 × √(1 - 0.5²) radians a second is its furthest.
    const furthest = (1000 * Math.PI) / (10 * Math.sqrt(0.75));
    const places = played();

    expect((places.indexOf(Math.max(...places)) + 1) * FRAME_MS).toBeCloseTo(furthest, -1.4);
  });

  it('comes to the same place whatever the frames its time is cut in', () => {
    const whole = new Spring(PULL);
    for (const one of [spring, whole]) one.aim(1);

    for (let frame = 0; frame < 20; frame++) spring.advance(10);
    whole.advance(200);

    expect(spring.at).toBeCloseTo(whole.at, 10);
    spring.advance(50);
    whole.advance(50);
    expect(spring.at).toBeCloseTo(whole.at, 10);
  });

  it('goes on a little the way it went when it is sent back', () => {
    spring.aim(1);
    spring.advance(100);
    const turned = spring.at;

    spring.aim(0);
    spring.advance(FRAME_MS);

    expect(spring.at).toBeGreaterThan(turned);
    played();
    expect(spring.at).toBe(0);
  });

  it('goes on with another pull from where it is', () => {
    spring.aim(1);
    played();

    spring.aim(0, { pace: 10, damping: 0.9 });
    const places = played();

    expect(Math.min(...places)).toBeGreaterThan(-0.01);
    spring.aim(1);
    expect(Math.max(...played())).toBeLessThan(1.01);
  });

  it('is at its end at once when it arrives, with no speed left', () => {
    spring.aim(1);
    spring.advance(100);

    spring.arrive();

    expect(spring.at).toBe(1);
    expect(spring.still).toBe(true);
    spring.advance(FRAME_MS);
    expect(spring.at).toBe(1);
  });

  it('does not rest on its end while it crosses it', () => {
    spring.aim(1);

    // From a stop, a spring of damping 0.5 first crosses its end after a third of a turn.
    spring.advance((1000 * 2 * Math.PI) / 3 / (10 * Math.sqrt(0.75)));

    expect(spring.at).toBeCloseTo(1, 6);
    expect(spring.still).toBe(false);
    spring.advance(FRAME_MS);
    expect(spring.at).toBeGreaterThan(1.02);
  });
});
