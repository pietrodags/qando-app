import { describe, expect, it } from 'vitest';

import { optionLabel } from './texts.ts';

const id = '0b6f4c1e-6f0a-4b5e-9a39-2c1c1f0e8a11';

describe('optionLabel', () => {
  it.each([
    { dates: { kind: 'single', date: '2026-12-19' }, time: null, label: 'sáb 19 dic' },
    { dates: { kind: 'single', date: '2027-01-03' }, time: null, label: 'dom 3 ene' },
    {
      dates: { kind: 'single', date: '2026-12-21' },
      time: { kind: 'single', at: '21:00' },
      label: 'lun 21 dic 21:00',
    },
    {
      dates: { kind: 'single', date: '2026-12-22' },
      time: { kind: 'range', start: '09:30', end: '13:00' },
      label: 'mar 22 dic 09:30–13:00',
    },
    {
      dates: { kind: 'range', start: '2026-12-30', end: '2027-01-02' },
      time: null,
      label: 'mié 30 dic – sáb 2 ene',
    },
  ] as const)('names $label as the event lists it', ({ dates, time, label }) => {
    expect(optionLabel({ id, dates, time })).toBe(label);
  });
});
