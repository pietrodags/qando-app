# Design tokens

Every colour, typeface, size, spacing, radius, shadow, layer and motion value of the web app comes from the tokens of [`apps/web/src/styles/_tokens.scss`](../apps/web/src/styles/_tokens.scss), whose raw colours are those of the palette, [`apps/web/src/styles/_palette.scss`](../apps/web/src/styles/_palette.scss), as CSS custom properties on `:root` with the `--q-` prefix. Components never write a colour or a length by hand: they use a token, or a value built from tokens in their own stylesheet.

## Files

| File | What it holds |
|---|---|
| `src/styles/_palette.scss` | The palette: the raw colours, named by their hue |
| `src/styles/_tokens.scss` | All the other tokens, and their reduced-motion values |
| `src/styles/_landing.scss` | The landing's own tokens, on top of the app's (its call button, its sizes, its tour's and its demo cards', and the sand its waves turn from and to green): mixins that only the landing includes, so that no other page downloads them |
| `src/styles/_breakpoints.scss` | Breakpoints as Sass values and mixins (media queries cannot read custom properties) |
| `src/styles/_base.scss` | Base element styles: page background, default text, focus ring, reduced motion |
| `src/styles/_tokens.scss` (`--q-waves-*`) | The animated waves behind every page (`src/app/core/layout/waves-background`): the ribbons' and lines' colours, the paper grain (`--q-waves-grain`, `--q-waves-grain-opacity`), the pause button's size, margin and icon (`--q-waves-toggle-margin`) and its layer (`--q-z-background-toggle`) |
| `src/styles.scss` | Loads tokens and base styles once for the whole app |

The brand typeface, Comfortaa, is served from our own domain (`@fontsource-variable/comfortaa`, one variable file for weights 300–700). The browser downloads only the subset it needs, and no request leaves `qando.app`, so the Content Security Policy can stay limited to our origin.

## Two levels

1. **Palette** (`--q-grey-700`, `--q-green-200`, `--q-salmon-300`…): raw colours, in `_palette.scss`. Only the tokens file reads them: `npm run check:palette` (part of `npm run check`, `tools/guide-check`) fails when another stylesheet does.
2. **Semantic tokens**: what the value is for. Components use these.

| Group | Tokens | Use |
|---|---|---|
| Surfaces | `--q-page-bg` (the drawing's paper, shown until the drawing loads), `--q-surface`, `--q-card-bg`, `--q-card-highlight`, `--q-tab-bg`, `--q-button-bg`, `--q-success-bg`, `--q-toast-bg`, `--q-menu-item-hover-bg`, `--q-scrim`, `--q-mask-opaque`, `--q-scrollbar-room`, `--q-scrollbar-thumb` | Backgrounds of the page, cards, buttons, menu items and overlays; the colour of a mask's layers, whose alpha alone counts; the near-black grey of the room the page keeps for its scrollbars on each side, where they take room, framing the drawing, and the thumb of the scrollbar on it |
| Votes | `--q-available-bg`, `--q-available-soft-bg`, `--q-preferred-bg`, `--q-unavailable-bg`, `--q-unavailable-strike`, `--q-saved-overlay-bg`, `--q-lit`, `--q-range-cut`, `--q-hover-tint`, `--q-swatch-ring` | Days, times and result bars by answer; `--q-lit`, the wizard's green on what the hand is on (a day or a saved time under the mouse, where a drag began, the hours being drawn), the preferred answer's green without its meaning; `--q-range-cut`, the dashed edge where a range of days goes on in another row; `--q-swatch-ring`, the ring round each answer's swatch in the voting page's legend |
| Text | `--q-text` (default), `-strong`, `-heading`, `-emph`, `-label`, `-muted`, `-subtle`, `-typed`, `-day-header`, `-option-flexible`, `-option-choose`, `-action`, `-danger`, `-confirm-danger`, `-disabled`, `-inactive` | Text on neutral surfaces; `-confirm-danger`, the "Sí" of the button that asks first |
| Text on colour | `--q-on-available`, `--q-on-preferred`, `--q-on-lit`, `--q-on-range-middle`, `--q-on-unavailable`, `--q-on-unavailable-range-middle`, `--q-on-unavailable-bar`, `--q-on-toast`, `--q-on-scrim`, `--q-on-notice-info`, `--q-on-notice-error`, `--q-on-success-subtle`, `--q-on-cta` (the landing's) | Text drawn on a coloured surface ("Hora de Madrid" on the green cards: the quiet text that reads on them; "Editar" on the scrim over a column of the wizard's summary; `--q-on-lit`, the text on the wizard's `--q-lit`; `--q-on-cta`, the words and the icon of the landing's salmon button) |
| Accents | `--q-step-dot`, `--q-page-dot`; `--q-accent-blue`, `-teal`, `-amber` | `--q-step-dot`: the dot beside every step's label, in the wizard, the voting page and "Editar opciones", **never as text**. `--q-page-dot`: the dot beside the corner label of the management and results pages ("gestión", "resultados"), **never as text**. `--q-accent-blue`, `-teal`, `-amber`: the dev playground's sample content |
| Indicators | `--q-focus-color`, `--q-focus-width`, `--q-focus-offset`, `--q-danger`, `--q-engaged`, `--q-holiday-national`, `--q-holiday-local`, `--q-success-icon`, `--q-success-check`, `--q-ended-glyph`, `--q-spinner-arc`, `--q-loading-arc`, `--q-loading-track`, `--q-ring-*`, `--q-trash` | Focus ring, destructive hover, the app's one trash, a control shown in place of the button that asked for it (the red "+" of the ranges without a mouse), holiday dots, the thank-you check (white on its green circle), the drawing of an ended event's icon (white on the circle of each end), hover glows; `--q-spinner-arc` the mint arc of the small spinners on a card or a button, `--q-loading-arc` and `--q-loading-track` the spinner of a page loading, alone on the drawing: its arc in the strongest text grey, 3:1 on every colour of the drawing, on a ring that shades what lies behind it |
| Type | `--q-font-ui`, `--q-font-brand`, `--q-font-google` (only Google's button); sizes `--q-fs-3xs` (8 px) … `--q-fs-display` (45 px) in `rem`; weights `--q-fw-light` … `--q-fw-bold`; line heights `--q-lh-none` … `--q-lh-loose` | Sizes are in `rem`, so they follow the user's browser text size |
| Spacing | `--q-space-1` (2 px) … `--q-space-12` (45 px), `--q-container-max` (650 px), `--q-page-gutter`; sizes `--q-field-max` (380 px, a centred text field), `--q-choice-max` (200 px, side-by-side choice buttons), `--q-logo-height` (20 px), `--q-icon-size` (24 px, header icons), `--q-icon-size-sm` (18 px, icons inside buttons), `--q-touch-target` (44 px, the room a small icon alone keeps for a finger: the management card's trash), `--q-spinner-size` (40 px), `--q-spinner-stroke` (4 px), `--q-toast-padding`, `--q-toast-rise` (100 px, the toast's slide), `--q-confirm-bubble-max` (340 px, the vote confirmation's text), `--q-success-icon-size` (100 px), `--q-success-check-stroke` (5 px), `--q-thanks-change-max` (420 px, the thank-you card's edit block), `--q-account-menu-min-width` (220 px) and `--q-account-menu-max-width` (310 px, the header's account menu); the smart calendar's microphone: `--q-mic-size` (34 px, its button), `--q-mic-icon-size` (16 px), `--q-mic-room` (52 px, where the text ends before it), and its five bars, `--q-mic-bar-width` (3 px), `--q-mic-bar-gap` (2.5 px), `--q-mic-bar-radius` (2 px), `--q-mic-bar-height-1` … `-5` (8, 14, 10, 16, 8 px) | Margins, paddings, gaps and fixed sizes |
| Radii | `--q-radius-none` … `--q-radius-card` (24 px), `--q-radius-xl`, `--q-radius-pill`, `--q-radius-circle` | Corners |
| Elevation | `--q-shadow-card`, `-raised`, `-popover`, `-well`, `-well-sm`, `-track`, `-thumb`, `-outline-soft`, `-notice`; `--q-border-edge`, `--q-border-raised`, `--q-border-menu-divider` (the lines between the parts of a menu) | The soft raised and sunken (neumorphic) look |
| Layers | `--q-z-below`, `-cell`, `-cell-raised`, `-cell-overlay`, `-range`, `-drag`, `-toast`, `-overlay`, `-popover` | Named stacking order instead of loose numbers |
| Motion | `--q-duration-instant` (100 ms) … `--q-duration-celebrate` (700 ms), `--q-duration-spin` (1 s, one spinner turn), `--q-loading-pulse-duration` (2 s, with reduced motion the loading spinner's arc fading into its ring and back, in place of its turn: not cut then), `--q-loading-delay-duration` (1 s, how long a page waits before its spinner shows: a wait, not motion, so not cut either); easings `--q-ease`, `-in-out`, `-out`, `-page`, `-substep`, `-curtain`; the microphone's bars: `--q-mic-listening-duration` (1.2 s, one swing while it listens), `--q-mic-hearing-duration` (0.6 s, while words come), `--q-mic-bar-beat` (50 ms, what the bars' swings are apart by, in multiples) | Transitions and animations |
| Step stack | `--q-step-duration` (400 ms), `-easing` (the motion's smooth curve), `-enter-offset`, `-tab-height`, `-tab-scale` | The shared step-card stack of the wizard and the vote |
| Ways to vote | `--q-landscape-height` (76 px), `-point-size` (11 px), `-sky`, `-tap`; `--q-shadow-landscape`, `-spot`, `-point` | The drawing of the last step of the wizard (`VoterLandscape`): its frame and its dots; its ground is drawn in the greens of the waves |

A value used by a single component (the geometry of a date range, a tooltip arrow) stays in that component's stylesheet, built from tokens. It becomes a token when a second component needs it.

## Breakpoints

Styles are written for phones first and grow at two widths:

```scss
@use 'breakpoints' as bp;

.grid {
  gap: var(--q-space-3);

  @include bp.from-tablet { gap: var(--q-space-5); }   // 650 px and wider
  @include bp.from-desktop { gap: var(--q-space-8); }  // 1024 px and wider
}
```

## Accessibility rules, enforced by tests

`src/styles/tokens.spec.ts` reads the tokens files and fails the build when:

- a text token is below **4.5:1** contrast (WCAG 2.2 AA, 1.4.3) on any surface it is drawn on; gradients are checked at every colour stop and translucent colours are blended first, layer by layer (a field's translucent white on a card); the white text on the scrim (`--q-on-scrim`) is checked on the scrim laid over white, the worst case for light text. Text is drawn only in text tokens, which the table checks: an indicator's colour (`--q-danger`) is checked at 3:1 only. The only things drawn straight on the page are the header's logo, icons and "Entrar", on the drawing's paper, `--q-page-bg`, and the waves' button, at 3:1 on the drawing; every page's words sit in a card, a page being built too, since the drawing's waves would fall behind words on some screens, but the landing's, which `e2e/layout/landing-page.spec.ts` measures on the colours behind them; a page loading shows only its spinner there, its words for screen readers alone, its arc at 3:1 on every colour of the drawing (`e2e/layout/background.spec.ts` measures the colours behind them). `--q-text-subtle`, `-typed` and `-day-header` do not reach 4.5:1 on the paper, so they are checked only on the surfaces they are drawn on;
- a new text token (`--q-text-*`, `--q-on-*`) is added without listing the surfaces it is drawn on. Only `-disabled` and `-inactive` text (days that cannot be chosen) is exempt;
- a text token is a listed **exception** (`contrastExceptions`, with its reason) but no longer below 4.5:1. The exceptions are `--q-on-range-middle` and `--q-on-unavailable-range-middle`: the middle days of a date range, available or answered "No puedo", are drawn light on purpose so the range ends stand out, like a disabled control;
- a colour stop of the cards' or the steps' tabs' background (`--q-card-bg`, `--q-tab-bg`) is as blue as it is red or bluer: they stay white warmed a touch, as the drawing's paper behind them;
- a colour stop of the green cards' background (`--q-success-bg`: the thanks and a confirmed date) their icon (`--q-success-icon`) or the ring round a chosen date (`--q-ring-confirm`, also round "Enviar" under the mouse) is not one of the drawing's own colours (`--q-waves-*`): they are drawn in its greens, so they sit in it;
- the focus ring, the destructive colour, the ring round a chosen date (on its white well), the trash (on the cards), the thank-you check or the drawing of an ended event's icon (on their circles) is below **3:1** (1.4.11, non-text contrast);
- the trash (`--q-trash`) is not the grey of the text around it (`--q-text`): the app has one trash;
- the room of the page's scrollbars (`--q-scrollbar-room`) is not the near-black grey `#222`, or the scrollbar's thumb (`--q-scrollbar-thumb`) is below **3:1** on it;
- a duration token keeps a non-zero value when the user asks for **reduced motion**. Under `prefers-reduced-motion: reduce` every duration but those two of the loading spinner is `0ms`, and the base styles also stop animations that do not use the tokens.

The sample page (`features/create/create-page`) is checked to use only tokens: its stylesheet may not contain colours, lengths or durations written by hand (`src/styles/token-usage.ts`).
