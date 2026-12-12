import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion, Unfold } from './motion';

@Component({
  imports: [Unfold],
  styles: '.block { height: 30px; }',
  template: `<p class="block" *appUnfold="notice() as shown">{{ shown }}</p>`,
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
    return (fixture.nativeElement as HTMLElement).querySelector('.block')?.textContent ?? null;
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
});
