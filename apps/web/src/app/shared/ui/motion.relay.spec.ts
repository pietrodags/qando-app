import { ApplicationRef } from '@angular/core';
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
    vi.unstubAllGlobals();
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

  it('starts both at the edge of the card that goes as it is drawn, while it rises to its place', async () => {
    const motion = await loaded();
    // Drawn 12 px lower than it is laid out.
    const going = card(500, 12);
    going.style.setProperty('translate', '0px 12px');
    const coming = card(270);

    motion.relay(going, coming);

    expect(drawn(going)).toBe(500);
    expect(drawn(coming)).toBe(512);
  });

  it('ends the card that comes at the edge as it is drawn, while it rises to its place', async () => {
    const motion = await loaded();
    const going = card(500);
    // Drawn 12 px lower than it is laid out.
    const coming = card(270, 12);
    coming.style.setProperty('translate', '0px 12px');

    motion.relay(going, coming);

    expect(drawn(coming)).toBe(488);

    coming.style.setProperty('translate', '0px 6px');
    clock.advance(200);

    expect(drawn(coming)).toBeCloseTo(500 - 230 * HALFWAY - 6, 1);
  });

  it('ends the card that comes at the edge as it is drawn, while what holds it rises', async () => {
    // jsdom has none: this one reads the rise of a `matrix(…)`, as browsers compute a transform.
    vi.stubGlobal(
      'DOMMatrixReadOnly',
      class {
        readonly m42: number;
        constructor(transform: string) {
          this.m42 = Number(/^matrix\((.*)\)$/.exec(transform)?.[1]?.split(',')[5]);
        }
      },
    );
    const motion = await loaded();
    const going = card(500);
    const coming = card(270, 30);
    const step = document.createElement('div');
    box.append(step);
    step.append(coming);
    step.style.setProperty('transform', 'matrix(1, 0, 0, 1, 0, 30)');

    motion.relay(going, coming);
    step.style.setProperty('transform', 'matrix(1, 0, 0, 1, 0, 15)');
    clock.advance(200);

    expect(drawn(coming)).toBeCloseTo(500 - 230 * HALFWAY - 15, 1);
  });

  it('draws the card that comes again before the page shows, as it starts to rise', async () => {
    const motion = await loaded();
    const coming = card(270);
    motion.relay(card(500), coming);

    coming.dataset['top'] = '12';
    coming.style.setProperty('translate', '0px 12px');
    TestBed.inject(ApplicationRef).tick();

    expect(drawn(coming)).toBe(488);
  });

  it('keeps what is placed against the edges of the card that goes where and as tall as it was', async () => {
    const motion = await loaded();
    const going = card(500, 100);
    going.style.position = 'relative';
    Object.defineProperty(going, 'clientTop', { value: 2 });
    const overlay = document.createElement('div');
    Object.assign(overlay.style, { position: 'absolute', inset: '0px' });
    Object.assign(overlay.dataset, { height: '480', top: '112' });
    const inner = document.createElement('div');
    inner.style.position = 'relative';
    const placedInInner = document.createElement('span');
    placedInInner.style.position = 'absolute';
    inner.append(placedInInner);
    const wrapper = document.createElement('div');
    const placedThroughWrapper = document.createElement('span');
    placedThroughWrapper.style.position = 'absolute';
    Object.assign(placedThroughWrapper.dataset, { height: '20', top: '150' });
    wrapper.append(placedThroughWrapper);
    const text = document.createElement('p');
    going.append(overlay, inner, wrapper, text);

    motion.relay(going, card(270, 100));
    clock.advance(400);

    expect([overlay.style.top, overlay.style.bottom, overlay.style.height]).toEqual([
      '10px',
      'auto',
      '480px',
    ]);
    expect(placedThroughWrapper.style.top).toBe('48px');
    expect(placedInInner.style.top).toBe('');
    expect(text.style.cssText).toBe('');
  });

  it('leaves alone what is placed against a box further out than the card that goes', async () => {
    const motion = await loaded();
    const going = card(500);
    const placed = document.createElement('div');
    placed.style.position = 'absolute';
    going.append(placed);

    motion.relay(going, card(270));

    expect(placed.style.cssText).toBe('position: absolute;');
  });

  it('lays the card that comes out at its own height for what measures it as it will be', async () => {
    const motion = await loaded();
    const coming = card(270);

    motion.relay(card(500), coming);

    expect(motion.growth(coming)).toBe(-230);
  });

  it('lays the card that goes out at the height it glides to, for what measures it as it will be', async () => {
    const motion = await loaded();
    const going = card(500, 100);

    motion.relay(going, card(270, 100));

    expect(motion.growth(going)).toBe(-230);
  });

  it('leaves a card that glides as it is drawn for what measures elsewhere', async () => {
    const motion = await loaded();
    const going = card(500);
    motion.relay(going, card(270));
    clock.advance(200);
    const elsewhere = document.createElement('div');
    document.body.append(elsewhere);

    expect(motion.still(elsewhere, () => drawn(going))).toBeCloseTo(500 - 230 * HALFWAY, 1);
    elsewhere.remove();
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
    expect(second.style.overflowY).toBe('clip');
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
