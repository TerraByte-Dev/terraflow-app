import { useEffect, useState } from "react";
import { font, t, accentA } from "../tokens/values";
import { Icon } from "./icons";

// The Hub runs with decorations(false), so this bar IS the window chrome: it
// carries the drag region, the window controls, and — the whole point — the
// settings gear sitting inline with them rather than buried in a nav list.
// Same arrangement as TerraPlayer's TitleBar.

async function win() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

function TitleButton({
  children,
  onClick,
  title,
  active,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  active?: boolean;
}) {
  const rest = active ? t.accent : t.inkDim;
  return (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={active}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 26,
        height: 22,
        borderRadius: 3,
        color: rest,
        background: "transparent",
        border: "none",
        cursor: "pointer",
        transition: "color 120ms, background 120ms",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.color = "var(--accent)";
        e.currentTarget.style.background = accentA(0.1);
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.color = rest;
        e.currentTarget.style.background = "transparent";
      }}
    >
      {children}
    </button>
  );
}

// Minimise/maximise take the accent treatment; close takes red, because closing
// is the one control here you cannot undo by clicking again.
function WinControl({
  children,
  onClick,
  title,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  danger?: boolean;
}) {
  const c = danger
    ? { bg: "rgb(var(--red-rgb) / 0.06)", bd: "rgb(var(--red-rgb) / 0.25)", fg: "rgb(var(--red-rgb) / 0.75)", hbg: "rgb(var(--red-rgb) / 0.20)", hfg: "var(--red)" }
    : { bg: accentA(0.06), bd: accentA(0.25), fg: "var(--ink-dim)", hbg: accentA(0.16), hfg: "var(--accent)" };
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 20,
        height: 18,
        background: c.bg,
        border: `1px solid ${c.bd}`,
        borderRadius: 2,
        color: c.fg,
        cursor: "pointer",
        padding: 0,
        transition: "color 120ms, background 120ms",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.color = c.hfg;
        e.currentTarget.style.background = c.hbg;
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.color = c.fg;
        e.currentTarget.style.background = c.bg;
      }}
    >
      {children}
    </button>
  );
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function stamp(d: Date) {
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} · ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function TitleBar({
  onOpenSettings,
  settingsActive,
  engine,
}: {
  onOpenSettings: () => void;
  settingsActive: boolean;
  engine: string;
}) {
  const [clock, setClock] = useState(() => stamp(new Date()));
  const [crtOff, setCrtOff] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setClock(stamp(new Date())), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("crt-off", crtOff);
  }, [crtOff]);

  return (
    <div
      className="drag-region"
      onMouseDown={(e) => {
        // Only a bare primary-button press on the bar itself starts a drag —
        // otherwise the buttons inside it stop working.
        if (e.button === 0 && e.target === e.currentTarget) void win().then((w) => w.startDragging());
      }}
      style={{
        position: "relative",
        zIndex: 1,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        height: 30,
        background: t.bg0,
        borderBottom: `1px solid ${accentA(0.18)}`,
        userSelect: "none",
      }}
    >
      {/* Brand */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 12px", pointerEvents: "none" }}>
        <span
          className="phosphor-glow"
          style={{ fontFamily: font.lcd, fontSize: 13, letterSpacing: "0.16em", color: t.accent }}
        >
          TERRAFLOW
        </span>
        <span style={{ fontFamily: font.lcd, fontSize: 10, letterSpacing: "0.12em", color: t.accentDeep }}>
          {engine.toUpperCase()}
        </span>
      </div>

      {/* Drag spacer — this is the element the mousedown handler above tests for. */}
      <div style={{ flex: 1, height: "100%" }} />

      {/* Controls. Settings sits with the window buttons, not in the nav. */}
      <div className="no-drag" style={{ display: "flex", alignItems: "center", gap: 4, paddingRight: 6 }}>
        <span
          style={{ fontFamily: font.lcd, fontSize: 10.5, letterSpacing: "0.08em", color: t.accent2, marginRight: 4 }}
        >
          {clock}
        </span>

        <TitleButton
          title={crtOff ? "CRT off — click to enable" : "CRT on — click to disable"}
          onClick={() => setCrtOff((v) => !v)}
          active={!crtOff}
        >
          <Icon name="insights" size={13} />
        </TitleButton>

        <TitleButton title="Settings" onClick={onOpenSettings} active={settingsActive}>
          <Icon name="settings" size={13} />
        </TitleButton>

        <div style={{ display: "flex", alignItems: "center", gap: 3, marginLeft: 4 }}>
          <WinControl title="Minimise" onClick={() => void win().then((w) => w.minimize())}>
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
              <path d="M1 4h6" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </WinControl>
          <WinControl title="Maximise" onClick={() => void win().then((w) => w.toggleMaximize())}>
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
              <rect x="1" y="1" width="6" height="6" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </WinControl>
          <WinControl title="Close" danger onClick={() => void win().then((w) => w.close())}>
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
              <path d="M1.5 1.5l5 5M6.5 1.5l-5 5" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </WinControl>
        </div>
      </div>
    </div>
  );
}
