import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen, type TestScreen } from '../../../test/media-queries';
import { Landscape } from './landscape';
import { VoterLandscape } from './voter-landscape';
import styles from './voter-landscape.scss' with { loader: 'text' };

const REDUCED = '(prefers-reduced-motion: reduce)';
const LONG_FRAMES = 200;

@Component({
  imports: [VoterLandscape],
  template: `@if (shown()) {
    <app-voter-landscape [at]="at()" [near]="near()" />
  }`,
})
class Host {
  readonly shown = signal(true);
  readonly at = signal(1);
  readonly near = signal<number | null>(null);
}

describe('VoterLandscape', () => {
  let screen: TestScreen;
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    screen = installTestScreen();
    TestBed.configureTestingModule({ imports: [Host] });
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const all = (selector: string): HTMLElement[] => [
    ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(selector),
  ];

  const drawn = () => ({
    box: all('svg').map((drawing) => drawing.getAttribute('viewBox')),
    lights: all('.light').map((light) => [light.getAttribute('x1'), light.getAttribute('x2')]),
    behind: all('.behind').map((path) => path.getAttribute('d')),
    ground: all('.ground').map((path) => path.getAttribute('d')),
    glows: all('.glow').map((path) => [path.getAttribute('d'), path.getAttribute('opacity')]),
    contours: all('.contour').map((path) => path.getAttribute('d')),
    spots: all('.spot').map(({ style }) => [style.left, style.top]),
    point: all('.point').map(({ style }) => [style.left, style.top]),
  });

  function atRest(at: number, near: number | null): ReturnType<typeof drawn> {
    const landscape = new Landscape();
    landscape.aim(at, near);
    landscape.arrive();
    const { ground, contours, spots, point } = landscape.shape();
    const placed = ({ left, top }: { left: number; top: number }): string[] => {
      const { style } = document.createElement('i');
      style.left = `${String(left)}%`;
      style.top = `${String(top)}%`;
      return [style.left, style.top];
    };
    return {
      box: [landscape.box],
      lights: spots.map(({ light }) => light.map(String)),
      behind: [landscape.behind],
      ground: [ground],
      glows: spots.map(({ glow }) => [ground, String(glow)]),
      contours: [...contours],
      spots: spots.map(placed),
      point: [placed(point)],
    };
  }

  function change(at: number, near: number | null = null): void {
    fixture.componentInstance.at.set(at);
    fixture.componentInstance.near.set(near);
    fixture.detectChanges();
  }

  function frames(count: number): void {
    for (let frame = 0; frame < count; frame++) {
      vi.advanceTimersToNextFrame();
      fixture.detectChanges();
    }
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it('is drawn at rest from the start, the point on the spot it is given', () => {
    expect(drawn()).toEqual(atRest(1, null));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is a drawing that screen readers skip', () => {
    expect(all('app-voter-landscape')[0]?.getAttribute('aria-hidden')).toBe('true');
  });

  it('marks the spot that the point takes and the one near', () => {
    const marked = (mark: string): number[] =>
      all('.spot').flatMap((spot, at) => (spot.classList.contains(mark) ? [at] : []));
    expect(marked('taken')).toEqual([1]);
    expect(marked('near')).toEqual([]);

    change(2, 0);

    expect(marked('taken')).toEqual([2]);
    expect(marked('near')).toEqual([0]);
  });

  it('moves to what it is given frame by frame, and draws no more once it is still', () => {
    change(2, 0);
    expect(drawn()).toEqual(atRest(1, null));

    frames(5);
    const moving = drawn();
    expect(moving.point).not.toEqual(atRest(1, null).point);
    expect(moving.point).not.toEqual(atRest(2, 0).point);
    expect(moving.ground).not.toEqual(atRest(1, null).ground);

    frames(LONG_FRAMES);
    expect(drawn()).toEqual(atRest(2, 0));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('moves again after a rest from where it is, however long it rested', () => {
    change(2);
    frames(LONG_FRAMES);
    vi.advanceTimersByTime(10_000);

    change(0);
    frames(2);

    const [left = ''] = drawn().point[0] ?? [];
    const [from = ''] = atRest(2, null).point[0] ?? [];
    expect(Number.parseFloat(from) - Number.parseFloat(left)).toBeLessThan(6);
    expect(left).not.toBe(from);
  });

  it('keeps one frame at a time when it is sent elsewhere while it moves', () => {
    change(2);
    frames(3);

    change(0, 1);

    expect(vi.getTimerCount()).toBe(1);
  });

  it('changes at once with reduced motion, also half-way', () => {
    change(2);
    frames(3);

    screen.set(REDUCED, true);
    fixture.detectChanges();
    expect(drawn()).toEqual(atRest(2, null));

    change(0, 2);
    expect(drawn()).toEqual(atRest(0, 2));
  });

  it('asks for no frame once it has gone', () => {
    change(2);
    frames(3);

    fixture.componentInstance.shown.set(false);
    fixture.detectChanges();

    expect(vi.getTimerCount()).toBe(0);
  });
});
