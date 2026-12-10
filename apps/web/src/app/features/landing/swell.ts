interface Spring {
  /** How fast it pulls, in radians a second. */
  readonly pull: number;
  /** 1 comes to rest without going past; less, with a bounce. */
  readonly damping: number;
}

const PLAYS: Spring = { pull: 9, damping: 0.42 };
const STOPS: Spring = { pull: 7, damping: 0.9 };
// So near its end, and so slow, that nobody sees the rest of the way.
const NEAR = 0.001;

/** How a card grows as it starts to play, bouncing as on a spring, and shrinks as it stops. */
export class Swell {
  private value = 0;
  private speed = 0;
  private since: number | null = null;

  /** 0 at rest, 1 grown; a little past them as it bounces. */
  get at(): number {
    return this.value;
  }

  /** Moves on to the moment `now`, in milliseconds; whether it has yet to come to rest. */
  follow(plays: boolean, now: number): boolean {
    const end = plays ? 1 : 0;
    const { pull, damping } = plays ? PLAYS : STOPS;
    const passed = (now - (this.since ?? now)) / 1000;
    // The motion of a damped spring, whole: it comes out alike whatever the frames it is cut in.
    const decay = damping * pull;
    const turn = pull * Math.sqrt(1 - damping ** 2);
    const off = this.value - end;
    const lead = (this.speed + decay * off) / turn;
    const left = Math.exp(-decay * passed);
    const cos = left * Math.cos(turn * passed);
    const sin = left * Math.sin(turn * passed);
    const still = off * cos + lead * sin;
    const speed = this.speed * cos - (decay * lead + turn * off) * sin;
    const moving = Math.hypot(still, speed / pull) > NEAR;
    this.value = moving ? end + still : end;
    this.speed = moving ? speed : 0;
    this.since = moving ? now : null;
    return moving;
  }
}
