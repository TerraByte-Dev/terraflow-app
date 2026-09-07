// Hub surface theme.
//
// Upstream shipped a LIGHT Hub (warm paper #F6F4EF) against a dark overlay pill.
// That split is gone: the TerraByte house rule is neon-on-black, backgrounds
// constant across every theme, and TerraFlow does not get a light mode. The key
// names below are unchanged from upstream on purpose — every pane imports them,
// and repointing the values was the whole edit.
//
// Nothing here is a literal. Each value resolves to a CSS variable declared in
// ../styles/index.css, so all twelve themes recolour the Hub for free.

import { t, accentA, inkA } from "../tokens/values";

export const theme = {
  // Surfaces
  pageBg: t.bg0, // the void
  sidebarBg: t.bg1, // paired with the .term-grid class for the vector grid
  cardBg: t.bg1,
  cardBgSubtle: t.bg2,
  track: accentA(0.12), // segmented-control / gauge track
  hover: accentA(0.08),

  // Borders
  border: t.ruleDim,
  borderStrong: t.ruleDim,

  // Text — phosphor ink on black, never pure white
  textStrong: t.accent, // headline / active value: the thing that glows
  textBody: t.ink,
  textMuted: t.inkDim,
  textFaint: t.accentDeep,

  // Accent
  accent: t.accent,
  accentDeep: t.accentDeep,
  accentBright: t.accent2,
  accentSoft: accentA(0.12),
  accentSoftHover: accentA(0.2),
  accentSoftBorder: accentA(0.35),

  // Ink on an accent fill. Upstream hardcoded a pure white at eleven call sites; on a
  // 0.9-luminance cyan that is unreadable, so those all point here now.
  onAccent: t.onAccent,

  // Elevation. NOT a glow — glowing every container is what made the first pass
  // unreadable. In TerraPlayer a card is a thin rule on the void and nothing
  // more; the halo is reserved for .lcd-panel and live meters. Containers get a
  // hairline, full stop.
  shadow: `inset 0 0 0 1px ${accentA(0.06)}`,
  shadowSoft: `inset 0 0 0 1px ${inkA(0.05)}`,

  // Banner gradient — was slate900→slate700, now an LCD wash.
  bannerFrom: t.bgLcd,
  bannerVia: t.bg1,
  bannerTo: t.bg0,

  // Semantics, theme-invariant.
  danger: t.red,
  ok: t.green,
  warn: t.amber,
} as const;
