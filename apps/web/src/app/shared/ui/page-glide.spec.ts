import {
  type AnimationClock,
  type ScrollingPage,
  installAnimationClock,
  installScrollingPage,
  removeAnimationClock,
  removeScrollingPage,
} from '../../../test/scrolling-page';
import { glideToTop } from './page-glide';

const TIMING = { duration: 400, easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)' };

describe('glideToTop', () => {
  let page: ScrollingPage;
  let clock: AnimationClock;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    page = installScrollingPage(300);
    clock = installAnimationClock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    removeScrollingPage();
    removeAnimationClock();
  });

  function frame(): void {
    vi.advanceTimersToNextFrame();
  }

  /** Whether `done` has settled once the promises waiting now have run. */
  async function settled(done: Promise<void>): Promise<boolean> {
    let over = false;
    void done.then(() => {
      over = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    return over;
  }

  it('glides frame by frame along the curve of the timing it is given, ending at the top', async () => {
    const glide = glideToTop(TIMING);
    if (!glide) throw new Error('No glide');

    expect(clock.timing()).toEqual({ ...TIMING, fill: 'forwards' });
    clock.at(0.25);
    frame();
    expect(page.y()).toBe(225);
    clock.at(0.5);
    frame();
    expect(page.y()).toBe(150);
    expect(await settled(glide.done)).toBe(false);

    clock.finish();
    frame();

    expect(page.y()).toBe(0);
    expect(page.instant()).toBe(true);
    expect(await settled(glide.done)).toBe(true);
  });

  it('starts from where the page is before the clock has moved', () => {
    glideToTop(TIMING);

    frame();

    expect(page.y()).toBe(300);
  });

  it('scrolls nothing more once at the top', () => {
    glideToTop(TIMING);
    clock.finish();
    frame();
    const scrolls = page.scrolls();

    frame();

    expect(page.scrolls()).toBe(scrolls);
    expect(clock.cancelled()).toBe(1);
  });

  it('stops where the page is when asked, and is done', async () => {
    const glide = glideToTop(TIMING);
    if (!glide) throw new Error('No glide');
    clock.at(0.5);
    frame();

    glide.stop();
    clock.at(0.75);
    frame();

    expect(page.y()).toBe(150);
    expect(clock.cancelled()).toBe(1);
    expect(await settled(glide.done)).toBe(true);
  });

  it.each([
    ['touches the screen', () => new TouchEvent('touchstart', { bubbles: true })],
    ['presses a button', () => new MouseEvent('pointerdown', { bubbles: true })],
    ['turns the wheel', () => new WheelEvent('wheel', { bubbles: true })],
    ['presses a key', () => new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' })],
  ])('gives the page back to the person who %s while it glides', async (_, input) => {
    const glide = glideToTop(TIMING);
    if (!glide) throw new Error('No glide');
    clock.at(0.5);
    frame();

    document.body.dispatchEvent(input());
    page.scroll(180);
    clock.at(0.75);
    frame();

    expect(page.y()).toBe(180);
    expect(await settled(glide.done)).toBe(true);
  });

  it('lets go of the page once at the top: what the person does afterwards stops nothing', () => {
    glideToTop(TIMING);
    clock.finish();
    frame();

    document.body.dispatchEvent(new TouchEvent('touchstart', { bubbles: true }));

    expect(clock.cancelled()).toBe(1);
  });

  it('leaves a page at its top as it is: nothing glides', () => {
    page.scroll(0);

    const glide = glideToTop(TIMING);
    frame();

    expect(glide).toBeNull();
    expect(page.scrolls()).toBe(0);
    expect(clock.timing()).toBeUndefined();
  });

  it('goes to the top at once with no time to glide in (reduced motion): nothing glides', () => {
    const glide = glideToTop({ ...TIMING, duration: 0 });

    expect(glide).toBeNull();
    expect(page.y()).toBe(0);
    expect(page.instant()).toBe(true);
    expect(clock.timing()).toBeUndefined();
  });

  it('goes to the top at once where the browser has no Web Animations: nothing glides', () => {
    removeAnimationClock();

    const glide = glideToTop(TIMING);

    expect(glide).toBeNull();
    expect(page.y()).toBe(0);
  });
});
