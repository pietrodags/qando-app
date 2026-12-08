export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

// The patterns live inside the functions, not at the top of the module: a value built when the
// module loads is a static mutant, which mutation testing can only check by running every test.

export function parseColor(css: string): Rgba {
  const value = css.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
  if (hex !== undefined) {
    const full = hex.length === 3 ? hex.replace(/./g, (digit) => digit + digit) : hex;
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(value);
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: Number(rgb[4] ?? 1) };
  }
  throw new Error(`Unsupported colour: ${css.trim()}`);
}

function channelLuminance(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance({ r, g, b }: Rgba): number {
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

function blend(top: Rgba, bottom: Rgba): Rgba {
  const mix = (front: number, back: number) => front * top.a + back * (1 - top.a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

function opaque(background: string): Rgba {
  const bg = parseColor(background);
  if (bg.a !== 1) {
    throw new Error(`Background must be opaque: ${background.trim()}`);
  }
  return bg;
}

/** Contrast ratio (1–21) of a text colour, translucent or not, over an opaque background. */
export function contrastRatio(text: string, background: string): number {
  const bg = opaque(background);
  const a = luminance(blend(parseColor(text), bg));
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The colour `top`, translucent or not, laid over the opaque `bottom`, as `rgb()`. */
export function over(top: string, bottom: string): string {
  const { r, g, b } = blend(parseColor(top), opaque(bottom));
  return `rgb(${[r, g, b].map((channel) => String(Math.round(channel))).join(', ')})`;
}

/**
 * Custom properties declared in a stylesheet, with `var()` references resolved.
 * The first declaration of a name wins, so overrides inside media queries are ignored.
 */
export function readCustomProperties(css: string): Map<string, string> {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const raw = new Map<string, string>();
  for (const [, name, value] of source.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
    if (name !== undefined && value !== undefined && !raw.has(name)) {
      raw.set(name, value.trim());
    }
  }
  const resolve = (value: string): string =>
    value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
      const referenced = raw.get(name);
      if (referenced === undefined) {
        throw new Error(`Undeclared custom property: ${name}`);
      }
      return resolve(referenced);
    });
  return new Map([...raw].map(([name, value]) => [name, resolve(value)]));
}
