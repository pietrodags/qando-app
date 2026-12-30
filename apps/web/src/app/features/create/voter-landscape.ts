import { Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { screenMatches } from '../../shared/ui/screen-matches';
import { Landscape, type LandscapeShape } from './landscape';

/** The three ways to vote, by their place, as one landscape with a point on the one chosen. */
@Component({
  selector: 'app-voter-landscape',
  host: { 'aria-hidden': 'true' },
  styleUrl: './voter-landscape.scss',
  templateUrl: './voter-landscape.html',
})
export class VoterLandscape {
  readonly at = input.required<number>();
  /** The one the mouse is on, whose ground swells and lights up. */
  readonly near = input.required<number | null>();

  private readonly lessMotion = screenMatches('(prefers-reduced-motion: reduce)');
  private readonly landscape = new Landscape();
  private drawn = false;
  private frame: number | null = null;
  private lastFrame: number | null = null;

  protected readonly behind = this.landscape.behind;
  protected readonly shape = signal<LandscapeShape>(this.landscape.shape());

  constructor() {
    effect(() => {
      this.landscape.aim(this.at(), this.near());
      if (this.lessMotion() || !this.drawn) {
        this.drawn = true;
        this.landscape.arrive();
        this.shape.set(this.landscape.shape());
      }
      if (!this.landscape.still) this.frame ??= requestAnimationFrame(this.onFrame);
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.frame !== null) cancelAnimationFrame(this.frame);
    });
  }

  private readonly onFrame = (now: number): void => {
    this.landscape.advance(this.lastFrame === null ? 0 : now - this.lastFrame);
    this.shape.set(this.landscape.shape());
    this.lastFrame = this.landscape.still ? null : now;
    this.frame = this.landscape.still ? null : requestAnimationFrame(this.onFrame);
  };
}
