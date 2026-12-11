import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installIntersectionObserver } from '../../../test/intersection-observer';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Entrance, type EntranceMove, Enters } from './entrance';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

@Component({
  imports: [Entrance, Enters],
  template: `
    <p class="outside" appEnters="rise">Fuera</p>
    <section class="outer" appEntrance>
      <p class="first" [appEnters]="move()">Primero</p>
      <p class="second" appEnters="fade" [at]="second()">Segundo</p>
      @if (late()) {
        <p class="late" appEnters="rise">Tarde</p>
      }
      <section class="inner" appEntrance><p class="own" appEnters="fade">Suyo</p></section>
    </section>
  `,
})
class Page {
  readonly move = signal<EntranceMove>('rise');
  readonly second = signal<number | string>(1);
  readonly late = signal(false);
}

describe('Entrance', () => {
  let clock: MotionClock;
  let screen: ReturnType<typeof installIntersectionObserver>;
  let fixture: ComponentFixture<Page>;

  beforeEach(() => {
    installTestScreen();
    screen = installIntersectionObserver();
    clock = installMotionClock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clock.uninstall();
    screen.uninstall();
  });

  async function open(move: EntranceMove = 'rise'): Promise<void> {
    fixture = TestBed.createComponent(Page);
    fixture.componentInstance.move.set(move);
    await fixture.whenStable();
  }

  function piece(name: string): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`.${name}`)!;
  }

  function shown(name: string): number {
    return Number(piece(name).style.opacity || 1);
  }

  it('hides its pieces until it is seen on the screen', async () => {
    await open();

    screen.see(piece('outer'), false);
    clock.advance(5000);

    expect(shown('first')).toBe(0);
    expect(shown('second')).toBe(0);
  });

  it('brings each piece in at its moment', async () => {
    await open();

    screen.see(piece('outer'));
    clock.advance(200);

    expect(shown('first')).toBeGreaterThan(0);
    expect(shown('second')).toBe(0);

    clock.advance(1000);
    expect(shown('first')).toBe(1);
    expect(shown('second')).toBeGreaterThan(0);
  });

  it('comes in once', async () => {
    await open();
    screen.see(piece('outer'));
    clock.advance(5000);

    screen.see(piece('outer'));
    clock.advance(100);

    expect(piece('first').style.cssText).toBe('');
  });

  it('brings a piece in after the ones before it', async () => {
    await open();
    fixture.componentInstance.second.set('+=0.5');
    await fixture.whenStable();

    screen.see(piece('outer'));
    clock.advance(1150);
    expect(shown('second')).toBe(0);

    clock.advance(150);
    expect(shown('second')).toBeGreaterThan(0);
  });

  it.each<[EntranceMove, RegExp]>([
    ['rise', /translate\(0px, 18px\)/],
    ['drop', /translate\(0px, -10px\)/],
    ['pop', /scale\(0\.3, 0\.3\)/],
    ['settle', /translate\(0px, 14px\) scale\(0\.85, 0\.85\)/],
  ])('brings a piece in with a "%s", and leaves nothing of it', async (move, start) => {
    await open(move);

    screen.see(piece('outer'));

    expect(piece('first').style.transform).toMatch(start);
    expect(shown('first')).toBe(0);

    clock.advance(100);
    expect(piece('first').style.transform).not.toMatch(start);

    clock.advance(5000);
    expect(piece('first').style.cssText).toBe('');
  });

  it('brings a piece in with a "fade" where it is', async () => {
    await open('fade');

    screen.see(piece('outer'));
    clock.advance(100);

    expect(piece('first').style.transform).toBe('');
    expect(shown('first')).toBeGreaterThan(0);

    clock.advance(5000);
    expect(piece('first').style.cssText).toBe('');
  });

  it('spreads a piece out from the middle of the screen', async () => {
    await open('spread');
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(piece('first'), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 80, 36));

    screen.see(piece('outer'));

    expect(piece('first').style.transform).toContain('translate(360px, -28px) scale(0.6, 0.6)');

    clock.advance(5000);
    expect(piece('first').style.cssText).toBe('');
  });

  it.each([
    ['far to the left', 0, 'translate(400px, 18px) rotate(-11.2deg) scale(0.88, 0.88)'],
    ['a little to the right', 500, 'translate(-100px, 18px) rotate(2.8deg) scale(0.88, 0.88)'],
  ])(
    'deals a piece out of the middle of the screen, turned to where it goes: %s',
    async (_, left, start) => {
      await open('deal');
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
      vi.spyOn(piece('first'), 'getBoundingClientRect').mockReturnValue(
        new DOMRect(left, 0, 200, 300),
      );

      screen.see(piece('outer'));
      expect(piece('first').style.transform).toBe(start);
      expect(shown('first')).toBe(0);

      clock.advance(200);
      expect(shown('first')).toBe(1);
      expect(piece('first').style.transform).not.toBe('');

      clock.advance(600);
      expect(piece('first').style.cssText).toBe('');
    },
  );

  it('leaves the pieces of one inside it to that one', async () => {
    await open();

    screen.see(piece('outer'));
    clock.advance(5000);

    expect(shown('own')).toBe(0);

    screen.see(piece('inner'));
    clock.advance(5000);
    expect(shown('own')).toBe(1);
  });

  it('shows at once a piece that comes once it has started', async () => {
    await open();
    screen.see(piece('outer'));

    fixture.componentInstance.late.set(true);
    await fixture.whenStable();

    expect(piece('late').style.cssText).toBe('');
  });

  it('is at its end once half a screen of it has gone by', async () => {
    await open();
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    const box = vi.spyOn(piece('outer'), 'getBoundingClientRect');
    box.mockReturnValue(new DOMRect(0, -400, 1000, 3000));
    screen.see(piece('outer'));
    clock.advance(100);
    expect(shown('second')).toBe(0);

    box.mockReturnValue(new DOMRect(0, -401, 1000, 3000));
    clock.advance(16);

    expect(piece('first').style.cssText).toBe('');
    expect(piece('second').style.cssText).toBe('');
  });

  it('is in place at once where the page opens further down than half a screen', async () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(401);
    await open();

    screen.see(piece('outer'), false);

    expect(piece('first').style.cssText).toBe('');
    expect(piece('second').style.cssText).toBe('');
  });

  it('comes in when the page is scrolled down to it', async () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    const scrolled = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(400);
    await open();
    screen.see(piece('outer'), false);

    scrolled.mockReturnValue(3000);
    screen.see(piece('outer'));
    clock.advance(100);

    expect(shown('first')).toBeGreaterThan(0);
    expect(shown('second')).toBe(0);
  });

  it('leaves everything in its place with less motion', async () => {
    installTestScreen({ [REDUCED_MOTION]: true });

    await open();

    expect(piece('first').style.cssText).toBe('');
    expect(piece('second').style.cssText).toBe('');
  });

  it('is not needed: a piece outside of any is simply there', async () => {
    await open();

    expect(piece('outside').style.cssText).toBe('');
  });

  it('stops with its page', async () => {
    await open();
    const outer = piece('outer');
    const first = piece('first');
    const inner = piece('inner');
    const own = piece('own');
    screen.see(outer);
    clock.advance(100);
    const { opacity } = first.style;

    fixture.destroy();
    clock.advance(1000);
    screen.see(inner);
    clock.advance(1000);

    expect(first.style.opacity).toBe(opacity);
    expect(own.style.opacity).toBe('0');
  });
});
