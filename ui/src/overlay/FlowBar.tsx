import { useEffect, useRef, useState } from "react";
import { font, t, accentA, geometry, pillFill, readToken } from "../tokens/values";

// Visual states, mirroring the Rust `BarState`.
export type BarState =
  | "idle"
  | "recording"
  | "locked"
  | "transcribing"
  | "done"
  | "cancelled"
  | "error";

type StateEvent = { state: BarState };
type WaveformEvent = { bars: number[] };
// Mirrors `diag::ErrorDto` in src-tauri/src/diag.rs.
type ErrorEvent = { headline: string; detail: string };

async function tauriListen<T>(event: string, cb: (payload: T) => void): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<T>(event, (e) => cb(e.payload as T));
  } catch {
    return () => {};
  }
}

// Fire a backend command. Used by the pill's Stop/Cancel buttons, which were
// decorative before Publik Test 2 ("the X button doesn't work and neither does
// the red with the square in it") — they had no handler and there was no command
// to reach the dictation state machine.
async function tauriInvoke(command: string): Promise<void> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke(command);
  } catch {
    // No-op outside a Tauri webview (e.g. a plain browser preview).
  }
}

// A row of dot-like rounded bars driven by mic RMS — Wispr's dotted-waveform look:
// small dots when quiet, rising into a waveform when speaking.
function DottedWaveform({ bars }: { bars: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const barsRef = useRef<number[]>(bars);
  barsRef.current = bars;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const N = 16;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const dotW = 2.4;
      const gap = (w - N * dotW) / (N - 1);
      const t = performance.now();
      ctx.fillStyle = readToken("--accent");
      for (let i = 0; i < N; i++) {
        const real = barsRef.current[barsRef.current.length - 1 - (i % barsRef.current.length)];
        // Idle shimmer so the dotted line reads as "listening" even in near-silence.
        const shimmer = 0.12 + 0.06 * Math.abs(Math.sin(t / 260 + i * 0.7));
        const amp = Math.max(shimmer, real ?? 0);
        const bh = 3 + amp * 20; // 3px dot → up to ~23px bar
        const x = i * (dotW + gap);
        const y = (h - bh) / 2;
        ctx.beginPath();
        ctx.roundRect(x, y, dotW, bh, dotW / 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} style={{ width: "100%", height: 28 }} />;
}

// The resting state. A mic outline at 11px — small enough to ignore, specific
// enough that you know what it is when you notice it.
function MicGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden>
      <rect x="4.2" y="1" width="3.6" height="6.2" rx="1.8" stroke="currentColor" strokeWidth="1.1" />
      <path d="M2.6 5.8a3.4 3.4 0 0 0 6.8 0M6 9.2V11" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

function CancelButton() {
  return (
    <div
      title="Cancel (Esc)"
      role="button"
      onClick={() => void tauriInvoke("cancel_dictation")}
      style={{
        flex: "0 0 auto",
        width: 26,
        height: 26,
        borderRadius: 9999,
        background: accentA(0.14),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: t.ink,
        fontSize: 15,
        lineHeight: 1,
        cursor: "pointer",
      }}
    >
      ✕
    </div>
  );
}

function StopButton() {
  return (
    <div
      title="Stop"
      role="button"
      className="signal-pulse"
      onClick={() => void tauriInvoke("stop_dictation")}
      style={{
        flex: "0 0 auto",
        width: 26,
        height: 26,
        borderRadius: 9999,
        background: t.red,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
      }}
    >
      <div style={{ width: 9, height: 9, borderRadius: 2, background: t.onAccent }} />
    </div>
  );
}

export function FlowBar() {
  const [state, setState] = useState<BarState>("idle");
  const [bars, setBars] = useState<number[]>([]);
  // Set by `terraflow://error`, shown while state === "error". Falls back to a
  // generic line if the error-state event somehow arrives without one (e.g.
  // an older build, or a future ShowBar(Error) call that doesn't go through
  // `diag::report`).
  const [errorText, setErrorText] = useState<ErrorEvent | null>(null);

  useEffect(() => {
    let un1: (() => void) | undefined;
    let un2: (() => void) | undefined;
    let un3: (() => void) | undefined;
    tauriListen<StateEvent>("terraflow://flowbar/state", (p) => setState(p.state)).then((u) => (un1 = u));
    tauriListen<WaveformEvent>("terraflow://audio/waveform", (p) => setBars(p.bars)).then((u) => (un2 = u));
    tauriListen<ErrorEvent>("terraflow://error", (p) => setErrorText(p)).then((u) => (un3 = u));
    return () => {
      un1?.();
      un2?.();
      un3?.();
    };
  }, []);

  const recording = state === "recording" || state === "locked";
  const isIdle = state === "idle";
  const processing = state === "transcribing";
  const isError = state === "error";
  const statusText =
    state === "transcribing"
      ? "Cleaning up…"
      : isError
        ? errorText?.headline ?? "Something's off"
        : state === "cancelled"
          ? "Discarded"
          : "Done";

  // Pill dimensions per state. Error gets extra width so the specific
  // headline (e.g. "Accessibility permission needed") isn't clipped —
  // truncating it back down to "Something's off" would defeat the point.
  // Idle is a small round MIC CHIP, not a bar in a box. This thing floats over
  // every window all day; at rest it should read as a status light, and only
  // become a surface with controls once there is something to say.
  const dims = isIdle
    ? { w: 22, h: 22 }
    : recording
      ? { w: 250, h: 44 }
      : isError
        ? { w: 280, h: 36 }
        : { w: 180, h: 36 };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: font.lcd,
        userSelect: "none",
      }}
    >
      <div
        aria-label={`TerraFlow ${state}${isError && errorText ? `: ${errorText.detail}` : ""}`}
        title={isError ? errorText?.detail : undefined}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: recording ? "space-between" : "center",
          gap: 10,
          height: dims.h,
          width: dims.w,
          padding: recording ? "0 8px" : 0,
          background: isIdle ? "rgb(var(--accent-rgb) / 0.10)" : pillFill.base,
          border: isIdle ? `1px solid ${accentA(0.30)}` : `1px solid ${pillFill.border}`,
          borderRadius: 9999,
          boxShadow: isIdle ? "none" : pillFill.shadow,
          opacity: isIdle ? 0.55 : 1,
          color: t.ink,
          transition: `width ${geometry.morphMs}ms ${motionEase}, height ${geometry.morphMs}ms ${motionEase}, opacity ${geometry.morphMs}ms ${motionEase}, background ${geometry.morphMs}ms ${motionEase}`,
          overflow: "hidden",
          fontSize: 13,
        }}
      >
        {isIdle ? (
          <MicGlyph />
        ) : recording ? (
          <>
            <CancelButton />
            <div style={{ flex: 1, minWidth: 0 }}>
              <DottedWaveform bars={bars} />
            </div>
            <StopButton />
          </>
        ) : processing ? (
          <span style={{ color: t.inkDim, fontFamily: font.lcd, letterSpacing: "0.06em", textTransform: "uppercase", fontSize: 12 }}>
            {statusText}
          </span>
        ) : (
          <span style={{ color: t.inkDim, fontFamily: font.lcd, letterSpacing: "0.06em", textTransform: "uppercase", fontSize: 12 }}>
            {statusText}
          </span>
        )}
      </div>
    </div>
  );
}

const motionEase = "cubic-bezier(0.05,0.6,0.4,0.95)";
