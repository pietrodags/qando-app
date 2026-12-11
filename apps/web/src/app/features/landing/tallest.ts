// Over this, about two thirds of the way is gone.
const PACE_MS = 84;
const NEAR_PX = 0.5;

/**
 * How tall cards that grow and shrink as they play are taken to be, for them to stay in place
 * meanwhile: as tall as each has been.
 */
export class Tallest {
  private width = 0;
  private ends: readonly number[] = [];
  private at: readonly number[] = [];
  private since: number | null = null;

  /** Gliding to the tallest of each card. */
  get heights(): readonly number[] {
    return this.at;
  }

  /** The tallest of each card, at once. */
  get most(): readonly number[] {
    return this.ends;
  }

  /**
   * Moves on to the moment `now`, in milliseconds; whether it has yet to come to rest. It starts
   * anew when the cards' `width` changes.
   */
  follow(heights: readonly number[], width: number, now: number): boolean {
    if (width !== this.width) {
      this.width = width;
      this.ends = [];
      this.at = [];
    }
    const left = Math.exp(((this.since ?? now) - now) / PACE_MS);
    this.ends = heights.map((height, card) => Math.max(height, this.ends[card] ?? 0));
    this.at = this.ends.map((end, card) => {
      const off = (end - (this.at[card] ?? end)) * left;
      return off < NEAR_PX ? end : end - off;
    });
    const moving = this.at.some((height, card) => height !== this.ends[card]);
    this.since = moving ? now : null;
    return moving;
  }
}
