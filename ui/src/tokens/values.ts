// TerraFlow design tokens — TerraByte house system, phosphor green.
//
// THE CSS IS THE SOURCE OF TRUTH for every themed colour. `src/styles/index.css`
// declares them on :root and overrides them under html[data-theme="…"], which is
// the only reason twelve themes cost nothing: a derived rgb(var(--accent-rgb)/a)
// recolours on its own when the attribute changes.
//
// This file therefore exports *references* (`var(--accent)`), not literals — a
// literal copied out of the CSS would freeze on the default theme and silently
// stop tracking. The one exception is `readToken()` at the bottom: the waveform
// canvas paints with the 2D context, which cannot resolve a CSS variable, so it
// has to ask the document for the resolved value at draw time.
//
// Geometry and motion below are SPEC-derived, not aesthetic. They survived the
// rebrand untouched and should keep surviving it.

/** Themed colour tokens. Every one of these tracks html[data-theme]. */
export const t = {
  accent: "var(--accent)", // carrier — live mic, focus, active nav
  accent2: "var(--accent2)", // second channel — confirmations, stats
  accentDeep: "var(--accent-deep)", // dim — axis labels, disabled, gauge track
  ink: "var(--ink)", // body text
  inkDim: "var(--ink-dim)",
  inkFaint: "var(--ink-faint)",

  bg0: "var(--bg-0)", // the void
  bg1: "var(--bg-1)", // raised panels
  bg2: "var(--bg-2)", // hover / panel-on-panel
  bgLcd: "var(--bg-lcd)", // readout surface

  onAccent: "var(--on-accent)", // ink ON an accent fill — the only "white" we have
  rule: "var(--rule)",
  ruleDim: "var(--rule-dim)",

  // Theme-invariant semantics. See the note in index.css: these deliberately do
  // NOT recolour, because "red = recording" is learned once.
  red: "var(--red)",
  green: "var(--green)",
  amber: "var(--amber)",
} as const;

/** Alpha ramps off the accent. Use these instead of writing rgba() by hand — a
 *  literal rgba() resolves once and stays green under all twelve themes. */
export const accentA = (a: number) => `rgb(var(--accent-rgb) / ${a})`;
export const accent2A = (a: number) => `rgb(var(--accent2-rgb) / ${a})`;
export const inkA = (a: number) => `rgb(var(--ink-rgb) / ${a})`;

export const font = {
  /** VT323 — headings, the wordmark, anything that should read as a CRT. */
  display: '"VT323", "Share Tech Mono", monospace',
  /** Share Tech Mono — readouts, labels, buttons, stat values. The workhorse. */
  lcd: '"Share Tech Mono", "VT323", monospace',
  /** IBM Plex Mono — real mono: file paths, hotkeys, transcript text. */
  mono: '"IBM Plex Mono", "Share Tech Mono", monospace',
  /** Inter — long-form prose ONLY (help copy, onboarding paragraphs). */
  body: '"Inter", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
} as const;

/** The floating pill's surface. Kept as its own object because the overlay window
 *  is transparent — the pill paints its own ground and nothing inherits it. */
export const pillFill = {
  base: "var(--bg-1)",
  raised: "var(--bg-2)",
  border: "rgb(var(--accent-rgb) / 0.35)",
  shadow: "0 8px 28px rgba(0,0,0,0.75), 0 0 18px rgb(var(--accent-rgb) / 0.18)",
} as const;

/** Status ring stops, accent-derived so the ring recolours with the theme. */
export const ringStops = [
  "rgb(var(--accent-rgb) / 0.25)",
  "var(--accent)",
  "var(--accent2)",
  "var(--accent)",
  "rgb(var(--accent-rgb) / 0.25)",
] as const;

// Geometry, verbatim from the SPEC (logical px). Not aesthetic — do not retune
// these to suit a palette.
export const geometry = {
  morphMs: 420,
  idleBar: { w: 50, h: 30 },
  restNub: { w: 30, h: 6, r: 6 },
  miniPill: { w: 330, h: 32, r: 22.5 },
  card: { w: 380, h: 130, r: 24 },
  wave: { minBars: 5, maxBars: 7, minH: 8, maxH: 24 },
  border: 2,
  overlayWindow: { w: 440, h: 320 },
} as const;

export const motion = {
  ease: "cubic-bezier(0.05, 0.6, 0.4, 0.95)",
  springDurationS: 0.2,
} as const;

/** Corner radii. The house radius is 4px — this is hardware, not a rounded app.
 *  The pill is the one exception: it is a physical lozenge and stays fully round. */
export const radius = { base: 4, sm: 3, pill: 9999 } as const;

/**
 * Resolve a CSS custom property to a real colour string.
 *
 * Canvas 2D cannot take `var(--accent)` as a fillStyle, so the waveform has to
 * read the computed value. Call this inside the draw loop, not once at module
 * load — otherwise the canvas keeps painting the theme that was active when the
 * overlay booted.
 */
export function readToken(name: string, fallback = "#00FF88"): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
