import { describe, expect, it } from 'vitest';
import { contrastRatio, over, parseColor, readCustomProperties } from './contrast';
import landingSource from './_landing.scss' with { loader: 'text' };
import paletteSource from './_palette.scss' with { loader: 'text' };
import tokensSource from './_tokens.scss' with { loader: 'text' };

// Read inside each test, never when the file loads: a value built at load time turns the
// helpers' mutants static, which mutation testing can only check by running every test.
function tokens(): Map<string, string> {
  // Its other mixins' properties are no tokens: some have their value from a component's script.
  const landingTokens = /^@mixin tokens \{.*?^\}/ms.exec(landingSource)?.[0] ?? '';
  return readCustomProperties(paletteSource + tokensSource + landingTokens);
}

function token(name: string): string {
  const value = tokens().get(name);
  if (value === undefined) {
    throw new Error(`Missing token: ${name}`);
  }
  return value;
}

function stops(name: string): string[] {
  const at = name.indexOf(' over ');
  if (at !== -1) {
    const [top, under] = [name.slice(0, at), name.slice(at + ' over '.length)];
    return stops(top).flatMap((stop) => stops(under).map((below) => over(stop, below)));
  }
  const value = token(name);
  const colour = /#[0-9a-f]{3}(?:[0-9a-f]{3})?\b|rgba?\([^)]*\)|\btransparent\b/gi;
  const gradient =
    /\b(?:linear-gradient|radial-gradient|calc|to|top|bottom|left|right|circle|ellipse|at)\b|[\d.]+(?:%|deg|px)?|[-+(),\s]/gi;
  const colours = value.match(colour);
  const unread = value.replace(colour, '').replace(gradient, '');
  if (colours === null || unread !== '') {
    throw new Error(
      `${name}: not every colour of "${value}" can be read; one left out goes unchecked`,
    );
  }
  return colours.map((stop) => (stop.toLowerCase() === 'transparent' ? 'rgba(0, 0, 0, 0)' : stop));
}

const neutralSurfaces = ['--q-page-bg', '--q-surface', '--q-card-bg', '--q-button-bg'];

/** For text only ever drawn inside a card, a menu or a field: not the page's own background. */
const cardSurfaces = neutralSurfaces.filter((surface) => surface !== '--q-page-bg');

const successSurfaces = ['--q-success-bg', '--q-button-bg'];

const cancelledSurfaces = ['--q-ended-cancelled-bg'];

/** A field, a bubble or a notice: translucent white on a card. */
const well = '--q-surface-translucent over --q-card-bg';

const shadedRow = '--q-list-row-hover-bg over --q-card-bg';

/** Each text colour with the surfaces the stylesheets draw it on (WCAG 1.4.3). */
const textPairs: Record<string, string[]> = {
  '--q-text': [
    ...neutralSurfaces,
    ...successSurfaces,
    ...cancelledSurfaces,
    well,
    '--q-surface-translucent over --q-success-bg',
    '--q-surface-translucent over --q-ended-cancelled-bg',
    shadedRow,
    '--q-accent-amber over --q-card-bg',
  ],
  '--q-text-strong': [
    ...neutralSurfaces,
    ...successSurfaces,
    ...cancelledSurfaces,
    '--q-saved-overlay-bg',
    '--q-hover-tint over --q-surface',
    '--q-menu-item-hover-bg',
  ],
  '--q-text-heading': [...neutralSurfaces, ...successSurfaces, ...cancelledSurfaces],
  '--q-text-emph': [...neutralSurfaces, ...successSurfaces, well],
  '--q-text-label': [...neutralSurfaces, well],
  '--q-text-muted': [...neutralSurfaces, shadedRow, '--q-hover-tint over --q-card-bg'],
  '--q-text-subtle': [...cardSurfaces, '--q-tab-bg', well],
  '--q-text-typed': [...cardSurfaces, well],
  '--q-text-google': ['--q-google-bg'],
  '--q-text-day-header': cardSurfaces,
  '--q-text-option-flexible': ['--q-button-bg'],
  '--q-text-option-choose': ['--q-button-bg'],
  '--q-on-available': [
    '--q-available-bg',
    '--q-available-soft-bg',
    '--q-card-bg',
    '--q-surface',
    '--q-saved-overlay-bg',
    '--q-hover-tint over --q-surface',
  ],
  '--q-on-preferred': ['--q-preferred-bg', '--q-available-bg', '--q-available-soft-bg'],
  '--q-on-unavailable': [
    '--q-unavailable-bg',
    '--q-names-strike over --q-surface',
    `--q-names-strike over ${well}`,
  ],
  '--q-on-unavailable-bar': ['--q-unavailable-bg'],
  '--q-on-toast': ['--q-toast-bg'],
  '--q-on-lit': ['--q-lit'],
  '--q-on-cta': ['--q-cta-bg', '--q-cta-hover-bg'],
  // Under the scrim, white is the worst case for light text.
  '--q-on-scrim': ['--q-scrim over --q-surface'],
  '--q-on-success-subtle': ['--q-success-bg'],
  '--q-text-action': ['--q-button-bg'],
  '--q-text-danger': ['--q-button-bg', '--q-surface'],
  '--q-text-confirm-danger': ['--q-surface'],
  '--q-on-notice-info': ['--q-notice-info-bg'],
  '--q-on-notice-error': ['--q-notice-error-bg', '--q-card-bg', '--q-surface', well],
};

/**
 * Text below 4.5:1 on purpose. Each must still be below it, so an exception no longer needed is
 * removed.
 */
const contrastExceptions: Record<string, { surface: string; reason: string }> = {
  '--q-on-range-middle': {
    surface: '--q-available-bg',
    reason: 'middle days of a date range look secondary, like a disabled control',
  },
  '--q-on-unavailable-range-middle': {
    surface: '--q-unavailable-bg',
    reason: 'the same, for a range answered "No puedo": its first and last days stand out',
  },
};

/** Non-text indicators, with the surfaces they are drawn on (WCAG 1.4.11). */
const indicatorPairs: Record<string, string[]> = {
  '--q-focus-color': [...neutralSurfaces, '--q-available-bg', '--q-unavailable-bg'],
  '--q-danger': neutralSurfaces,
  // The "+" asked for without a mouse: on its white circle, and on the step card.
  '--q-engaged': neutralSurfaces,
  '--q-success-check': ['--q-success-icon'],
  '--q-ended-glyph': [
    '--q-ended-cancelled-icon',
    '--q-ended-closed-icon',
    '--q-ended-confirmed-icon',
  ],
  '--q-ring-confirm': ['--q-surface', '--q-button-bg'],
  '--q-trash': cardSurfaces,
  // The arrow at the end of a row of "Mis eventos", on the row's shade under the mouse.
  '--q-text-subtle': [shadedRow],
  '--q-scrollbar-thumb': ['--q-scrollbar-room'],
};

function cases(pairs: Record<string, string[]>) {
  return Object.entries(pairs).flatMap(([text, surfaces]) =>
    surfaces.map((surface) => ({ text, surface })),
  );
}

describe('design tokens', () => {
  it.each(cases(textPairs))('$text on $surface is at least 4.5:1', ({ text, surface }) => {
    for (const background of stops(surface)) {
      expect(contrastRatio(token(text), background), background).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(cases(indicatorPairs))('$text on $surface is at least 3:1', ({ text, surface }) => {
    for (const background of stops(surface)) {
      expect(contrastRatio(token(text), background), background).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(Object.entries(contrastExceptions))(
    '%s is a listed exception below 4.5:1',
    (name, { surface }) => {
      expect(contrastRatio(token(name), token(surface))).toBeLessThan(4.5);
    },
  );

  it('checks every text colour token except disabled and inactive text', () => {
    const textTokens = [...tokens().keys()].filter(
      (name) =>
        (name.startsWith('--q-text-') || name === '--q-text' || name.startsWith('--q-on-')) &&
        !/-(disabled|inactive)\b/.test(name) &&
        !(name in contrastExceptions),
    );
    expect(textTokens.sort()).toEqual(Object.keys(textPairs).sort());
  });

  it("colours every step's dot salmon, #ff9a79", () => {
    expect(token('--q-step-dot')).toBe('#ff9a79');
  });

  it("colours the dot of the management and results pages' corner label grey-blue, #8eb4c8", () => {
    expect(token('--q-page-dot')).toBe('#8eb4c8');
  });

  it("keeps the cards and the steps' tabs warm, as the drawing's paper behind them", () => {
    for (const surface of ['--q-card-bg', '--q-tab-bg', '--q-ended-cancelled-bg']) {
      for (const stop of stops(surface)) {
        const { r, b } = parseColor(stop);
        expect(r, `${surface} at ${stop}`).toBeGreaterThan(b);
      }
    }
  });

  it("draws the green cards, their icon and the chosen date's ring in the drawing's greens", () => {
    const drawing = [...tokens()]
      .filter(([name]) => name.startsWith('--q-waves-'))
      .map(([, value]) => value);
    const greens = [
      ...stops('--q-success-bg'),
      token('--q-success-icon'),
      token('--q-ring-confirm'),
    ];
    for (const colour of greens) {
      expect(drawing, colour).toContain(colour);
    }
  });

  it('colours the cancelled card a warm peach and the circle behind its crossed-out calendar a toasted coral', () => {
    expect(stops('--q-ended-cancelled-bg')).toEqual(['#f9d3c2', '#fdf0e8']);
    expect(token('--q-ended-cancelled-icon')).toBe('#d96c4f');
  });

  it('draws the trash in the grey of the text around it', () => {
    expect(token('--q-trash')).toBe(token('--q-text'));
  });

  it('frames the page, where its scrollbars take room, in a near-black grey', () => {
    expect(token('--q-scrollbar-room')).toBe(token('--q-grey-950'));
    expect(token('--q-grey-950')).toBe('#222');
  });

  it("draws Claude's logos in their orange and ChatGPT's in #555, the text's grey, not black", () => {
    expect(token('--q-claude-logo')).toBe('#d97757');
    expect(token('--q-chatgpt-logo')).toBe('#555');
    expect(token('--q-chatgpt-logo')).toBe(token('--q-text'));
  });

  it("moves the steps in the motion's time and on its smooth curve, GSAP's power2.out written for CSS", () => {
    expect(token('--q-step-duration')).toBe('400ms');
    expect(token('--q-step-easing')).toBe('cubic-bezier(0.333, 1, 0.667, 1)');
  });

  it("turns every duration off when the user prefers reduced motion, but the loading spinner's pulse, which plays then in place of its turn, and its wait, which is not motion", () => {
    const block = /@media \(prefers-reduced-motion: reduce\)\s*\{(?:\s*:root\s*\{)?([^}]*)\}/;
    const reduced = [tokensSource, landingSource]
      .map((source) => block.exec(source)?.[1] ?? '')
      .join('');
    const kept = { '--q-loading-pulse-duration': '2s', '--q-loading-delay-duration': '1000ms' };
    const durations = [...tokens()]
      .filter(
        ([name, value]) =>
          (name.includes('-duration') || /^(\d+|\d*\.\d+)m?s$/.test(value)) && !(name in kept),
      )
      .map(([name]) => name);
    expect(durations.length).toBeGreaterThan(0);
    for (const name of durations) {
      expect(reduced, name).toMatch(new RegExp(`${name}\\s*:\\s*0ms`));
    }
    for (const [name, value] of Object.entries(kept)) {
      expect(reduced).not.toContain(name);
      expect(token(name)).toBe(value);
    }
  });
});
