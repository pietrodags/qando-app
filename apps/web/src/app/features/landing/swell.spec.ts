import { Swell } from './swell';

describe('Swell', () => {
  let swell: Swell;

  beforeEach(() => {
    swell = new Swell();
  });

  /** Follows it from a moment, a frame after another, until it is still: what it went through. */
  function seen(plays: boolean, from: number, frame = 16): number[] {
    const all: number[] = [];
    for (let now = from; now < from + 5000; now += frame) {
      const moving = swell.follow(plays, now);
      all.push(swell.at);
      if (!moving) return all;
    }
    throw new Error('It never came to rest');
  }

  function follow(plays: boolean, from: number, to: number, frame: number): void {
    for (let now = from; now <= to; now += frame) swell.follow(plays, now);
  }

  it('starts at rest, and stays so while its card does not play', () => {
    expect(swell.at).toBe(0);
    expect(swell.follow(false, 0)).toBe(false);
    expect(swell.follow(false, 500)).toBe(false);
    expect(swell.at).toBe(0);
  });

  it('starts slowly from the moment its card plays, however long it was at rest', () => {
    swell.follow(false, 0);

    expect(swell.follow(true, 60_000)).toBe(true);
    expect(swell.at).toBe(0);
    expect(swell.follow(true, 60_016)).toBe(true);
    expect(swell.at).toBeGreaterThan(0);
    expect(swell.at).toBeLessThan(0.02);
  });

  it('goes past its whole size and comes back to it, with a bounce', () => {
    const went = seen(true, 0);

    const most = Math.max(...went);
    expect(most).toBeGreaterThan(1.2);
    expect(most).toBeLessThan(1.25);
    expect(16 * went.indexOf(most)).toBeGreaterThan(350);
    expect(16 * went.indexOf(most)).toBeLessThan(420);
    expect(Math.min(...went.slice(went.indexOf(most)))).toBeLessThan(0.97);
    expect(went.at(-1)).toBe(1);
    expect(16 * went.length).toBeLessThan(2000);
  });

  it('stays still once it is whole', () => {
    const { length } = seen(true, 0);

    expect(swell.follow(true, 16 * length + 1000)).toBe(false);
    expect(swell.at).toBe(1);
  });

  it('goes back to rest with no bounce to be seen once its card stops playing', () => {
    seen(true, 0);

    const went = seen(false, 10_000);

    expect(went[0]).toBe(1);
    expect(Math.min(...went)).toBeGreaterThan(-0.01);
    expect(went.at(-1)).toBe(0);
    expect(16 * went.length).toBeLessThan(1300);
  });

  it('turns back from where it is, at the speed it had', () => {
    follow(true, 0, 192, 16);
    const before = swell.at;
    swell.follow(true, 193);
    const speed = swell.at - before;

    swell.follow(false, 194);

    expect(speed).toBeGreaterThan(0.003);
    expect(swell.at - before - speed).toBeGreaterThan(0.8 * speed);
  });

  it('moves alike whatever the frames it is drawn in', () => {
    follow(true, 0, 300, 10);
    const other = new Swell();
    other.follow(true, 0);
    other.follow(true, 300);

    expect(swell.at).toBeCloseTo(other.at, 6);
    swell.follow(false, 400);
    other.follow(false, 400);
    expect(swell.at).toBeCloseTo(other.at, 6);
  });
});
