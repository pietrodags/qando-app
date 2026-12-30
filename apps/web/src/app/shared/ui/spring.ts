export interface Pull {
  /** How fast it goes, in radians a second. */
  readonly pace: number;
  /** Always under 1: the less, the further past its end it goes before it rests. */
  readonly damping: number;
}

// So near its end, and so slow, that nobody sees the rest of the way.
const NEAR = 0.001;

/** A value that goes to its end as on a spring; sent elsewhere half-way, it keeps its speed. */
export class Spring {
  private value = 0;
  private speed = 0;
  private end = 0;

  constructor(private pull: Pull) {}

  get at(): number {
    return this.value;
  }

  get still(): boolean {
    return this.value === this.end && this.speed === 0;
  }

  aim(end: number, pull = this.pull): void {
    this.end = end;
    this.pull = pull;
  }

  arrive(): void {
    this.value = this.end;
    this.speed = 0;
  }

  advance(ms: number): void {
    const { pace, damping } = this.pull;
    const seconds = ms / 1000;
    // The motion of a damped spring, whole: it comes out alike whatever the frames it is cut in.
    const decay = damping * pace;
    const turn = pace * Math.sqrt(1 - damping ** 2);
    const off = this.value - this.end;
    const lead = (this.speed + decay * off) / turn;
    const left = Math.exp(-decay * seconds);
    const cos = left * Math.cos(turn * seconds);
    const sin = left * Math.sin(turn * seconds);
    const away = off * cos + lead * sin;
    this.speed = this.speed * cos - (decay * lead + turn * off) * sin;
    this.value = this.end + away;
    if (Math.hypot(away, this.speed / pace) <= NEAR) this.arrive();
  }
}
