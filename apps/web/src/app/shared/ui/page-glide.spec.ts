import {
  type ScrollingPage,
  TestTransition,
  installScrollingPage,
  removeScrollingPage,
} from '../../../test/scrolling-page';
import { type Glide, glideToTop } from './page-glide';

describe('glideToTop', () => {
  let page: ScrollingPage;
  let motion: TestTransition;
  /** Every glide a test started, stopped after it: a glide left running keeps its listeners. */
  let started: Glide[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    page = installScrollingPage(300);
    motion = new TestTransition();
    started = [];
  });

  afterEach(() => {
    for (const glide of started) glide.stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
    removeScrollingPage();
  });

  function frame(): void {
    vi.advanceTimersToNextFrame();
  }

  function glide(): Glide {
    const glided = glideToTop(motion);
    if (!glided) throw new Error('Nothing glides');
    started.push(glided);
    return glided;
  }

  async function settled(done: Promise<void>): Promise<boolean> {
    let over = false;
    void done.then(() => {
      over = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    return over;
  }

  it('glides frame by frame along the motion it follows, at the top once the motion has ended', async () => {
    const { done } = glide();

    motion.at(0.25);
    frame();
    expect(page.y()).toBe(225);
    motion.at(0.5);
    frame();
    expect(page.y()).toBe(150);
    expect(await settled(done)).toBe(false);

    motion.finish();
    frame();

    expect(page.y()).toBe(0);
    expect(page.instant()).toBe(true);
    expect(await settled(done)).toBe(true);
  });

  it('starts from where the page is', () => {
    glide();

    frame();

    expect(page.y()).toBe(300);
  });

  it('scrolls nothing more once at the top', () => {
    glide();
    motion.finish();
    frame();
    const scrolls = page.scrolls();

    frame();

    expect(page.scrolls()).toBe(scrolls);
  });

  it('goes to the top at once when the motion it follows is cut short', async () => {
    const { done } = glide();
    motion.at(0.5);
    frame();

    motion.cancel();
    frame();

    expect(page.y()).toBe(0);
    expect(await settled(done)).toBe(true);
  });

  it('stops where the page is when asked, and is done', async () => {
    const glided = glide();
    motion.at(0.5);
    frame();

    glided.stop();
    motion.at(0.75);
    frame();

    expect(page.y()).toBe(150);
    expect(await settled(glided.done)).toBe(true);
  });

  it.each([
    ['touches the screen', () => new TouchEvent('touchstart', { bubbles: true })],
    ['drags it already', () => new TouchEvent('touchmove', { bubbles: true })],
    ['presses a button', () => new MouseEvent('pointerdown', { bubbles: true })],
    ['turns the wheel', () => new WheelEvent('wheel', { bubbles: true })],
    ['presses a key', () => new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' })],
  ])('gives the page back to the person who %s while it glides', async (_, input) => {
    const { done } = glide();
    motion.at(0.5);
    frame();

    document.body.dispatchEvent(input());
    page.scroll(180);
    motion.at(0.75);
    frame();

    expect(page.y()).toBe(180);
    expect(await settled(done)).toBe(true);
  });

  it('leaves a page at its top as it is: nothing glides', () => {
    page.scroll(0);

    const glided = glideToTop(motion);
    frame();

    expect(glided).toBeNull();
    expect(page.scrolls()).toBe(0);
  });

  it('goes to the top at once with no motion to follow (reduced motion): nothing glides', () => {
    const glided = glideToTop(undefined);

    expect(glided).toBeNull();
    expect(page.y()).toBe(0);
    expect(page.instant()).toBe(true);
  });
});
