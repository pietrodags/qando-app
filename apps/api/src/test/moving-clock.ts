export interface MovingClock {
  readonly now: () => Date;
  advance(ms: number): void;
}

export function movingClock(start = new Date('2026-06-15T08:00:00Z')): MovingClock {
  let time = start.getTime();
  return {
    now: () => new Date(time),
    advance: (ms) => {
      time += ms;
    },
  };
}
