import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { font, t, accentA } from "../tokens/values";
import { theme } from "./theme";
import { getStats, type StatsSummary, EMPTY_STATS } from "./api";

// ── Card ─────────────────────────────────────────────────────────────────────
export function Card({
  children,
  style,
  pad = 22,
}: {
  children: ReactNode;
  style?: CSSProperties;
  pad?: number;
}) {
  return (
    <div
      style={{
        background: theme.cardBg,
        border: `1px solid ${theme.border}`,
        borderRadius: 16,
        padding: pad,
        boxShadow: theme.shadow,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

// ── Status dot ───────────────────────────────────────────────────────────────
export function Dot({ ok, size = 9 }: { ok: boolean; size?: number }) {
  return (
    <span
      style={{
        display: "inline-block",
        width: size,
        height: size,
        borderRadius: 9999,
        background: ok ? t.green : t.red,
        boxShadow: ok ? `0 0 0 3px ${theme.accentSoft}` : "none",
        marginRight: 8,
        flex: "0 0 auto",
      }}
    />
  );
}

// ── Button ───────────────────────────────────────────────────────────────────
export function Button({
  children,
  onClick,
  variant = "dark",
  size = "md",
  disabled = false,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "dark" | "accent" | "ghost";
  size?: "sm" | "md";
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  const pad = size === "sm" ? "6px 12px" : "9px 16px";
  const fontSize = size === "sm" ? 12.5 : 13.5;
  const palettes: Record<string, CSSProperties> = {
    dark: { background: disabled ? theme.textFaint : t.bg1, color: theme.onAccent, border: "none" },
    accent: { background: disabled ? theme.textFaint : theme.accentDeep, color: theme.onAccent, border: "none" },
    ghost: {
      background: "transparent",
      color: theme.textBody,
      border: `1px solid ${theme.borderStrong}`,
    },
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      style={{
        cursor: disabled ? "default" : "pointer",
        borderRadius: 10,
        padding: pad,
        fontSize,
        fontWeight: 600,
        fontFamily: font.lcd,
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        whiteSpace: "nowrap",
        transition: "opacity 120ms ease",
        ...palettes[variant],
      }}
    >
      {children}
    </button>
  );
}

// ── Segmented control ────────────────────────────────────────────────────────
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  full = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  full?: boolean;
}) {
  return (
    <div
      style={{
        display: full ? "grid" : "inline-flex",
        gridTemplateColumns: full ? `repeat(${options.length}, 1fr)` : undefined,
        background: theme.track,
        borderRadius: 11,
        padding: 3,
        gap: 3,
      }}
    >
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            style={{
              border: "none",
              cursor: "pointer",
              borderRadius: 8,
              padding: "7px 14px",
              fontSize: 13,
              fontFamily: font.lcd,
              textAlign: "center",
              color: active ? theme.accentDeep : theme.textMuted,
              background: active ? theme.onAccent : "transparent",
              fontWeight: active ? 600 : 500,
              boxShadow: active ? `0 0 10px ${accentA(0.35)}` : "none",
              transition: "color 120ms ease",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ── Page heading ─────────────────────────────────────────────────────────────
export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <h1
        style={{
          fontFamily: font.display,
          fontSize: 30,
          fontWeight: 600,
          letterSpacing: -0.4,
          margin: 0,
          color: theme.textStrong,
        }}
      >
        {children}
      </h1>
      {sub && (
        <p style={{ color: theme.textMuted, fontSize: 14, lineHeight: 1.5, margin: "8px 0 0" }}>{sub}</p>
      )}
    </div>
  );
}

// ── Live stats hook (polls every ~4s so numbers climb while dictating) ───────
export function useStats(): StatsSummary {
  const [stats, setStats] = useState<StatsSummary>(EMPTY_STATS);
  useEffect(() => {
    let alive = true;
    const load = () => getStats().then((s) => alive && setStats(s));
    load();
    const id = setInterval(load, 4000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return stats;
}
