import {
  DOCUMENT,
  type DestroyRef,
  Injector,
  Service,
  afterNextRender,
  inject,
} from '@angular/core';

interface Hold {
  readonly height: number;
  adopted: boolean;
}

/**
 * `WizardTimes` and `WizardSummary` take each other's place in the same card, and the one that
 * comes in may be shorter: a page that shrank under its scroll would be scrolled up by the browser,
 * moving the columns down. So the page is kept as tall as was seen of it while the part that came
 * in is there.
 */
@Service()
export class PartHandover {
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly injector = inject(Injector);
  private hold: Hold | null = null;

  /**
   * Called by the part that gives way, before anything of the swap is laid out: a phone lays the
   * page out as soon as a part reads the screen's height.
   */
  leave(): void {
    const hold: Hold = { height: window.scrollY + window.innerHeight, adopted: false };
    this.hold = hold;
    this.root.style.setProperty('min-block-size', `${String(hold.height)}px`);
    afterNextRender(
      () => {
        if (this.hold === hold && !hold.adopted) this.release();
      },
      { injector: this.injector },
    );
  }

  /**
   * The part that comes in keeps the page as the one that gave way left it, until `destroyRef`
   * ends.
   */
  arrive(destroyRef: DestroyRef): void {
    const hold = this.hold;
    if (hold === null) return;
    hold.adopted = true;
    destroyRef.onDestroy(() => {
      // A part that gave way after this one came keeps the page as it set it.
      if (this.hold === hold) this.release();
    });
  }

  private release(): void {
    this.hold = null;
    this.root.style.removeProperty('min-block-size');
  }
}
