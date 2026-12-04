import type { Option } from '@qando/contracts';

const SHOWN = 4;

export interface HourPreview {
  /**
   * A time as `09:00` or `09:00 → 11:00`; `null` is the whole day, which the page names in its
   * language.
   */
  readonly items: readonly (string | null)[];
  /** How many times `items` leaves out. */
  readonly more: number;
}

export function hourPreview(times: readonly Option['time'][]): HourPreview {
  const items = [...new Set(times.map(label))];
  return { items: items.slice(0, SHOWN), more: Math.max(items.length - SHOWN, 0) };
}

function label(time: Option['time']): string | null {
  if (time === null) return null;
  return time.kind === 'single' ? time.at : `${time.start} → ${time.end}`;
}
