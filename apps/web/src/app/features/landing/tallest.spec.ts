import { Tallest } from './tallest';

const WIDTH = 630;

describe('Tallest', () => {
  let tallest: Tallest;

  beforeEach(() => {
    tallest = new Tallest();
  });

  function settle(heights: readonly number[], from: number): readonly number[] {
    for (let now = from; now < from + 2000; now += 16) {
      if (!tallest.follow(heights, WIDTH, now)) return tallest.heights;
    }
    throw new Error('It never came to rest');
  }

  it('is at first as tall as each card is', () => {
    expect(tallest.follow([300, 400], WIDTH, 50)).toBe(false);
    expect(tallest.heights).toEqual([300, 400]);
  });

  it('glides to the height of a card that grows, from the moment it does', () => {
    tallest.follow([300, 400], WIDTH, 0);

    expect(tallest.follow([300, 440], WIDTH, 60_000)).toBe(true);
    expect(tallest.heights).toEqual([300, 400]);
    expect(tallest.follow([300, 440], WIDTH, 60_016)).toBe(true);
    expect(tallest.heights[0]).toBe(300);
    expect(tallest.heights[1]).toBeGreaterThan(405);
    expect(tallest.heights[1]).toBeLessThan(410);
    expect(settle([300, 440], 60_032)).toEqual([300, 440]);
  });

  it('comes to rest in under half a second, and stays there', () => {
    tallest.follow([300], WIDTH, 0);
    tallest.follow([340], WIDTH, 100);

    expect(tallest.follow([340], WIDTH, 300)).toBe(true);
    expect(tallest.follow([340], WIDTH, 550)).toBe(false);
    expect(tallest.heights).toEqual([340]);
    expect(tallest.follow([340], WIDTH, 9000)).toBe(false);
  });

  it('glides alike whatever the frames', () => {
    const others = new Tallest();
    for (const each of [tallest, others]) each.follow([300], WIDTH, 0);

    for (let now = 0; now <= 96; now += 8) tallest.follow([340], WIDTH, now);
    for (let now = 0; now <= 96; now += 32) others.follow([340], WIDTH, now);

    expect(others.heights[0]).toBeCloseTo(tallest.heights[0]!);
  });

  it('stays as tall when the card shrinks back', () => {
    tallest.follow([300], WIDTH, 0);
    settle([340], 100);

    expect(tallest.follow([300], WIDTH, 1000)).toBe(false);
    expect(tallest.heights).toEqual([340]);
  });

  it('goes on to the tallest when the card shrinks back on the way', () => {
    tallest.follow([300], WIDTH, 0);
    tallest.follow([340], WIDTH, 100);

    expect(settle([300], 116)).toEqual([340]);
  });

  it('forgets it all when the cards get another width', () => {
    tallest.follow([300], WIDTH, 0);
    settle([340], 100);

    expect(tallest.follow([310], 350, 1000)).toBe(false);
    expect(tallest.heights).toEqual([310]);
    expect(tallest.follow([310], 350, 1016)).toBe(false);
    expect(tallest.heights).toEqual([310]);
  });
});
