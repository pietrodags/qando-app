import { TestBed } from '@angular/core/testing';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion } from './motion';

const REDUCED = '(prefers-reduced-motion: reduce)';
// The smooth curve, GSAP's `power2.out`, halfway through.
const HALFWAY = 1 - 0.5 ** 3;

describe('Motion.relay', () => {
  let clock: MotionClock;
  let box: HTMLElement;

  beforeEach(() => {
    installTestScreen();
    installHeights();
    clock = installMotionClock();
    box = document.createElement('main');
    document.body.append(box);
  });

  afterEach(() => {
    clock.uninstall();
    box.remove();
    vi.restoreAllMocks();
  });

  function card(height: number, top = 0): HTMLElement {
    const element = document.createElement('section');
    element.dataset['height'] = String(height);
    element.dataset['top'] = String(top);
    box.append(element);
    return element;
  }

  function drawn(element: HTMLElement): number {
    return element.getBoundingClientRect().height;
  }

  async function loaded(): Promise<Motion> {
    const motion = TestBed.inject(Motion);
    await motion.load();
    motion.curve.set('smooth');
    return motion;
  }

  it('draws the card that comes as tall as the one that goes, both ending where it ends', async () => {
    const motion = await loaded();
    const going = card(500);
    const coming = card(270);

    motion.relay(going, coming);

    expect(drawn(coming)).toBe(500);
    expect(drawn(going)).toBe(500);
  });

  it('glides both to the height of the card that comes, on the app’s curve, in 0.4 s', async () => {
    const motion = await loaded();
    const going = card(500);
    const coming = card(270);
    motion.relay(going, coming);

    clock.advance(200);

    expect(drawn(coming)).toBeCloseTo(500 - 230 * HALFWAY, 1);
    expect(drawn(going)).toBeCloseTo(500 - 230 * HALFWAY, 1);

    clock.advance(200);

    expect(coming.style.height).toBe('');
    expect(drawn(coming)).toBe(270);
  });

  it('keeps the card that goes at the height it glided to, for as long as it is still seen', async () => {
    const motion = await loaded();
    const going = card(500);
    motion.relay(going, card(270));

    clock.advance(1000);

    expect(drawn(going)).toBe(270);
    expect(going.style.overflowY).toBe('clip');
  });

  it('cuts what both hold at their moving bottom edge, a taller card that comes uncovered from behind it', async () => {
    const motion = await loaded();
    const going = card(300);
    const coming = card(450);

    motion.relay(going, coming);

    expect(drawn(coming)).toBe(300);
    expect(coming.style.overflowY).toBe('clip');
    expect(going.style.overflowY).toBe('clip');

    clock.advance(200);

    expect(drawn(coming)).toBeCloseTo(300 + 150 * HALFWAY, 1);

    clock.advance(200);

    expect(drawn(coming)).toBe(450);
    expect(coming.style.overflowY).toBe('');
  });

  it('ends both at one place where the card that goes starts lower, under its steps’ tabs', async () => {
    const motion = await loaded();
    const going = card(400, 100);
    const coming = card(270, 0);

    motion.relay(going, coming);

    expect(drawn(coming)).toBe(500);

    clock.advance(400);

    expect(drawn(going)).toBe(170);
    expect(drawn(coming)).toBe(270);
  });

  it('leaves out how far the card that comes still rises as it arrives', async () => {
    const motion = await loaded();
    const going = card(500);
    // Drawn 12 px lower than it is laid out.
    const coming = card(270, 12);
    coming.style.setProperty('translate', '0px 12px');

    motion.relay(going, coming);

    expect(drawn(coming)).toBe(500);
  });

  it('lays the card that comes out at its own height for what measures it as it will be', async () => {
    const motion = await loaded();
    const coming = card(270);

    motion.relay(card(500), coming);

    expect(motion.growth(coming)).toBe(-230);
  });

  it('glides a card that gives way while it still comes on from where it is drawn, and the one before it to its end', async () => {
    const motion = await loaded();
    const first = card(500);
    const second = card(270);
    motion.relay(first, second);
    clock.advance(200);
    const third = card(350);

    motion.relay(second, third);

    expect(drawn(third)).toBeCloseTo(500 - 230 * HALFWAY, 1);

    clock.advance(400);

    expect(drawn(first)).toBe(270);
    expect(drawn(second)).toBe(350);
    expect(drawn(third)).toBe(350);
    expect(third.style.height).toBe('');
  });

  it('moves nothing before its engine has loaded', () => {
    const going = card(500);
    const coming = card(270);

    TestBed.inject(Motion).relay(going, coming);

    expect([going.style.cssText, coming.style.cssText]).toEqual(['', '']);
  });

  it('moves nothing with reduced motion', async () => {
    installTestScreen({ [REDUCED]: true });
    const motion = await loaded();
    const going = card(500);
    const coming = card(270);

    motion.relay(going, coming);

    expect([going.style.cssText, coming.style.cssText]).toEqual(['', '']);
  });
});
