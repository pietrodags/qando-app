import { type Pull, Spring } from '../../shared/ui/spring';

const PLAYS: Pull = { pace: 9, damping: 0.42 };
const STOPS: Pull = { pace: 7, damping: 0.9 };

/** How a card grows as it starts to play, bouncing as on a spring, and shrinks as it stops. */
export class Swell {
  private readonly spring = new Spring(STOPS);
  private since: number | null = null;

  /** 0 at rest, 1 grown; a little past them as it bounces. */
  get at(): number {
    return this.spring.at;
  }

  /** Moves on to the moment `now`, in milliseconds; whether it has yet to come to rest. */
  follow(plays: boolean, now: number): boolean {
    if (plays) this.spring.aim(1, PLAYS);
    else this.spring.aim(0, STOPS);
    this.spring.advance(now - (this.since ?? now));
    this.since = this.spring.still ? null : now;
    return !this.spring.still;
  }
}
