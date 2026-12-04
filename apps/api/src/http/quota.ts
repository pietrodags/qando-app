export type QuotaAnswer =
  | {
      readonly granted: true;
      /** Gives this place back, e.g. a code the email server refused; once. */
      release(): void;
    }
  | { readonly granted: false; readonly retryAfterSeconds: number };

export interface QuotaSettings {
  /** The least time between two places granted to one key. */
  readonly gapMs: number;
  readonly limit: number;
  readonly per: 'minute' | 'hour';
}

export interface Quota {
  take(key: string): QuotaAnswer;
}

const lengthMs = { minute: 60_000, hour: 60 * 60_000 };

/**
 * Limits each key (an email, an account, a client address) by what was granted, not by requests:
 * a refused ask takes nothing, and a granted place is held until it is a window old or released,
 * so a send that takes long and then fails frees only its own place, never a later one's. The
 * window slides: at most `limit` in any one. Lives in memory: the API runs as one instance.
 */
export function quota({ gapMs, limit, per }: QuotaSettings, now: () => Date): Quota {
  const windowMs = lengthMs[per];
  /** Each key's places, oldest first; a place is released by its identity. */
  const taken = new Map<string, { readonly at: number }[]>();
  let lastSweep = now().getTime();

  return {
    take: (key) => {
      const asked = now().getTime();
      // Stryker disable all: forgetting keys without recent places only bounds memory; take and
      // release answer the same with or without it.
      if (asked - lastSweep >= windowMs) {
        lastSweep = asked;
        for (const [swept, times] of taken) {
          if (times.every(({ at }) => at <= asked - windowMs)) taken.delete(swept);
        }
      }
      // Stryker restore all
      const held = (taken.get(key) ?? []).filter(({ at }) => at > asked - windowMs);
      const latest = held.at(-1)?.at ?? -Infinity;
      if (asked - latest < gapMs) {
        return { granted: false, retryAfterSeconds: secondsUntil(latest + gapMs, asked) };
      }
      if (held.length >= limit) {
        const oldest = Math.min(...held.map(({ at }) => at));
        return { granted: false, retryAfterSeconds: secondsUntil(oldest + windowMs, asked) };
      }
      const place = { at: asked };
      taken.set(key, [...held, place]);
      return {
        granted: true,
        release: () => {
          const list = taken.get(key) ?? [];
          const index = list.indexOf(place);
          if (index >= 0) list.splice(index, 1);
        },
      };
    },
  };
}

/** At least one: an answer of 0 would invite a retry now. */
function secondsUntil(at: number, asked: number): number {
  return Math.max(1, Math.ceil((at - asked) / 1000));
}
