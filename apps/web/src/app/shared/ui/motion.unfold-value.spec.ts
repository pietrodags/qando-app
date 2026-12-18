import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion, Unfold } from './motion';

@Component({
  imports: [Unfold],
  styles: '.block { height: 30px; } .block.tall { height: 60px; }',
  template: `<p class="block" [class.tall]="shown === 'Dos'" *appUnfold="notice() as shown">
    {{ shown }}
  </p>`,
})
class Host {
  readonly notice = signal<string | null>(null);
}

describe('Unfold, given a value', () => {
  let clock: MotionClock;

  beforeEach(() => {
    installTestScreen();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
  });

  async function render(notice: string | null): Promise<ComponentFixture<Host>> {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.notice.set(notice);
    await fixture.whenStable();
    return fixture;
  }

  async function give(fixture: ComponentFixture<Host>, notice: string | null): Promise<void> {
    fixture.componentInstance.notice.set(notice);
    await fixture.whenStable();
  }

  function text(fixture: ComponentFixture<Host>): string | null {
    return (
      (fixture.nativeElement as HTMLElement).querySelector('.block')?.textContent.trim() ?? null
    );
  }

  function height(fixture: ComponentFixture<Host>): number {
    const block = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.block');
    return Number.parseFloat(block?.style.height ?? '');
  }

  it('gives what it unfolds the value it was given', async () => {
    const fixture = await render(null);

    await give(fixture, 'Uno');

    expect(text(fixture)).toBe('Uno');
  });

  it('gives what it shows each new value at once', async () => {
    const fixture = await render('Uno');

    await give(fixture, 'Dos');

    expect(text(fixture)).toBe('Dos');
  });

  it('keeps the last value it was given while it folds', async () => {
    const fixture = await render('Uno');

    await give(fixture, null);
    clock.advance(200);

    expect(text(fixture)).toBe('Uno');
    clock.advance(200);
    expect(text(fixture)).toBeNull();
  });

  it('gives what turns round the value it is given then', async () => {
    const fixture = await render('Uno');
    await give(fixture, null);
    clock.advance(200);

    await give(fixture, 'Dos');

    expect(text(fixture)).toBe('Dos');
  });

  it('goes on to the height of what it holds when that changes as it unfolds', async () => {
    const fixture = await render(null);
    await give(fixture, 'Uno');
    clock.advance(200);

    await give(fixture, 'Dos');
    clock.advance(150);

    expect(height(fixture)).toBeGreaterThan(30);
  });

  it('glides on from as tall as it is when what it holds changes as it unfolds', async () => {
    const fixture = await render(null);
    await give(fixture, 'Uno');
    clock.advance(200);
    const before = height(fixture);

    await give(fixture, 'Dos');

    expect(height(fixture)).toBeCloseTo(before, 1);
  });

  it("ends that glide in a glide's time, with its own styles", async () => {
    const fixture = await render(null);
    await give(fixture, 'Uno');
    clock.advance(200);
    await give(fixture, 'Dos');

    clock.advance(390);
    expect(height(fixture)).toBeGreaterThan(55);
    clock.advance(10);

    expect(Number.isNaN(height(fixture))).toBe(true);
  });

  it('folds by a glide once what it holds has changed as it unfolds', async () => {
    const fixture = await render(null);
    await give(fixture, 'Uno');
    clock.advance(200);
    await give(fixture, 'Dos');
    clock.advance(100);
    const unfolded = height(fixture);

    await give(fixture, null);
    clock.advance(200);

    expect(height(fixture)).toBeGreaterThan(0);
    expect(height(fixture)).toBeLessThan(unfolded);
    clock.advance(200);
    expect(text(fixture)).toBeNull();
  });

  it('unfolds the one that takes its place from as tall as it had folded after such a change', async () => {
    const fixture = await render(null);
    await give(fixture, 'Uno');
    clock.advance(200);
    await give(fixture, 'Dos');
    clock.advance(100);
    await give(fixture, null);
    clock.advance(150);
    const folded = height(fixture);

    await give(fixture, 'Dos');

    expect(height(fixture)).toBeCloseTo(folded, 0);
  });
});
