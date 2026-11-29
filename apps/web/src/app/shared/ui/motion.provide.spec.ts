import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Unfold, provideMotion } from './motion';

@Component({
  imports: [Unfold],
  template: `<div class="block" *appUnfold="open()">Dentro</div>`,
})
class Host {
  readonly open = signal(false);
}

describe('provideMotion', () => {
  let clock: MotionClock;

  beforeEach(() => {
    installTestScreen();
    clock = installMotionClock();
  });

  afterEach(() => {
    clock.uninstall();
  });

  it('sets the app moving once the page has first shown', async () => {
    TestBed.configureTestingModule({ providers: [provideMotion()] });

    // Its engine loads on its own after the first page: a block opened then unfolds.
    await vi.waitFor(async () => {
      const fixture = TestBed.createComponent(Host);
      await fixture.whenStable();
      fixture.componentInstance.open.set(true);
      await fixture.whenStable();
      const block = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.block');
      expect(block?.style.height).toBe('0px');
    });
  });
});
