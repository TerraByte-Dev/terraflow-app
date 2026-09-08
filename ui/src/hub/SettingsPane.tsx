import { useEffect, useState } from "react";
import { font } from "../tokens/values";
import { theme } from "./theme";
import { Button, Card, Dot, PageTitle, Segmented } from "./ui";
import {
  requestAccessibility,
  requestInputMonitoring,
  requestMicrophone,
  listInputDevices,
  setApiKey,
  type CleanupLevel,
  type CleanupMode,
  type Settings,
  type Status,
} from "./api";

// The engine picker is two levels on purpose. The top level is the decision that
// actually matters — does my voice leave this machine — and the cloud providers
// live one click in, behind CLOUD, so a local-only setup never renders an API key
// field it will never use.
type EnginePreset = "raw" | "local" | "ollama" | "cloud";

const PRESETS: { value: EnginePreset; label: string; hint: string }[] = [
  { value: "raw", label: "Raw", hint: "Paste exactly what was said. No model, no cleanup, instant." },
  { value: "local", label: "Local", hint: "Bundled llama.cpp worker, in-process, from a GGUF on disk. Offline — but CPU-only on Windows, so it is the slow local path." },
  { value: "ollama", label: "Ollama", hint: "Your Ollama install, over its OpenAI-compatible endpoint. Still fully local and still no API key — and Ollama uses the GPU, so this is the fast local path." },
  { value: "cloud", label: "Cloud", hint: "Sends the transcript (never the audio) to a provider you pick." },
];

const CLOUD_MODES: { value: CleanupMode; label: string }[] = [
  { value: "open_ai", label: "OpenAI-compatible" },
  { value: "anthropic", label: "Anthropic" },
];

function presetOf(mode: CleanupMode): EnginePreset {
  return mode === "open_ai" || mode === "anthropic" ? "cloud" : (mode as EnginePreset);
}

const LEVELS: { value: CleanupLevel; label: string; hint: string }[] = [
  { value: "none", label: "None", hint: "Transcribe exactly what you said, including mistakes." },
  { value: "light", label: "Light", hint: "Clean up filler words and grammar. (Recommended)" },
  { value: "medium", label: "Medium", hint: "Edit for clarity and conciseness." },
  { value: "high", label: "High", hint: "Rewrite for brevity and polish." },
];

// win.rs stubs trigger_hands_free(), stop_dictation() and cancel_dictation() to
// empty fns — the Windows driver never routes through the shared state machine
// the macOS layer uses. So on Windows the hands-free hotkey does nothing, and
// offering a recorder for it is the UI telling a lie. Show the truth instead.
const IS_WINDOWS = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 15, fontWeight: 600, color: theme.textStrong }}>{children}</div>
      {sub && <div style={{ color: theme.textMuted, fontSize: 13, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

// A physical key from a KeyboardEvent.code, as a Tauri accelerator key name.
// Returns null for a bare modifier press (so the recorder keeps listening) and
// for keys we don't want to bind.
function keyNameFromCode(code: string): string | null {
  if (code === "Space") return "Space";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F[0-9]{1,2}$/.test(code)) return code;
  return null;
}

// A KeyboardEvent → a Tauri accelerator string ("CmdOrCtrl+Shift+Space"), or
// null if it isn't a valid global shortcut yet (no non-modifier key, or no
// modifier — a bare key makes a terrible global hotkey).
function acceleratorFromEvent(e: KeyboardEvent): string | null {
  const key = keyNameFromCode(e.code);
  if (!key) return null;
  const parts: string[] = [];
  if (e.metaKey) parts.push("CmdOrCtrl");
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (parts.length === 0) return null;
  parts.push(key);
  return parts.join("+");
}

const ACCELERATOR_SYMBOLS: Record<string, string> = {
  CmdOrCtrl: "⌘",
  Cmd: "⌘",
  Command: "⌘",
  Super: "⌘",
  Ctrl: "⌃",
  Control: "⌃",
  Alt: "⌥",
  Option: "⌥",
  Shift: "⇧",
};

function prettyAccelerator(accelerator: string): string {
  if (!accelerator.trim()) return "Off";
  return accelerator
    .split("+")
    .map((part) => ACCELERATOR_SYMBOLS[part] ?? part)
    .join(" ");
}

// "Speak without having to hold down fn … a combination of buttons … with
// customization in settings" (Publik Test 2). Click to record a new shortcut;
// the next modifier+key you press becomes it. Esc while recording cancels.
function HandsFreeHotkeyRow({
  value,
  onChange,
}: {
  value: string;
  onChange: (accelerator: string) => void;
}) {
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecording(false);
        return;
      }
      const accelerator = acceleratorFromEvent(e);
      if (accelerator) {
        onChange(accelerator);
        setRecording(false);
      }
      // Otherwise a bare modifier is still held — keep listening for the key.
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recording, onChange]);

  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: theme.textStrong }}>
            Hands-free shortcut
          </div>
          <div style={{ color: theme.textMuted, fontSize: 13, marginTop: 4 }}>
            Press it once to start talking with no key held, again to stop. Holding Fn
            (push-to-talk) and double-tapping Fn still work too.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: "0 0 auto" }}>
          <Button onClick={() => setRecording((on) => !on)}>
            {recording ? "Press keys…" : prettyAccelerator(value)}
          </Button>
          {value.trim() !== "" && !recording && (
            <Button onClick={() => onChange("")}>Off</Button>
          )}
        </div>
      </div>
    </Card>
  );
}

function KeyField({
  label,
  configured,
  onSave,
}: {
  label: string;
  configured: boolean;
  onSave: (key: string) => void;
}) {
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontSize: 13, marginBottom: 7, display: "flex", alignItems: "center", color: theme.textBody }}>
        <Dot ok={configured} />
        {label} {configured ? "— configured" : "— not set"}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          type="password"
          value={value}
          placeholder={configured ? "Enter a new key to replace" : "Paste your API key"}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          style={{
            flex: 1,
            background: theme.cardBgSubtle,
            border: `1px solid ${theme.border}`,
            borderRadius: 10,
            padding: "9px 12px",
            color: theme.textBody,
            fontFamily: font.mono,
            fontSize: 13,
            outline: "none",
          }}
        />
        <Button
          onClick={() => {
            onSave(value);
            setValue("");
            setSaved(true);
          }}
        >
          Save
        </Button>
      </div>
      {saved && <div style={{ fontSize: 12, color: theme.accentDeep, marginTop: 6 }}>Saved to keychain ✓</div>}
    </div>
  );
}

function Field({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
}) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 6, fontFamily: font.lcd, letterSpacing: "0.05em", textTransform: "uppercase" }}>
        {label}
      </div>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", padding: "9px 12px", fontFamily: font.mono, fontSize: 13, boxSizing: "border-box" }}
      />
    </div>
  );
}

// A virtual bus fed by nothing sounds exactly like a broken microphone, and
// that is the single most likely reason dictation "does nothing" on a machine
// with Voicemeeter or VB-Cable installed. So the picker says which entries are
// loopback buses rather than listing thirteen names and wishing you luck.
function deviceHint(name: string): string | null {
  if (/voicemeeter/i.test(name)) return "Voicemeeter bus — silent unless you route audio into it";
  if (/^cable output|vb-audio/i.test(name)) return "VB-Cable — silent unless an app outputs to CABLE Input";
  if (/steam streaming/i.test(name)) return "Steam virtual device";
  if (/nvidia/i.test(name)) return "NVIDIA virtual device";
  return null;
}

function InputDeviceRow({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [devices, setDevices] = useState<string[]>([]);
  useEffect(() => {
    void listInputDevices().then(setDevices);
  }, []);
  const hint = value ? deviceHint(value) : null;

  return (
    <Card style={{ marginBottom: 16 }}>
      <SectionTitle sub="Which device dictation listens to. The system default is often a silent virtual bus on a machine running Voicemeeter or VB-Cable — pick your real mic explicitly.">
        Input
      </SectionTitle>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", padding: "8px 10px", fontFamily: font.mono, fontSize: 12 }}
      >
        <option value="">System default</option>
        {devices.map((d) => (
          <option key={d} value={d}>
            {d}
            {deviceHint(d) ? "  ·  virtual" : ""}
          </option>
        ))}
      </select>
      {hint && (
        <div style={{ marginTop: 8, fontSize: 12, color: theme.warn }}>
          {hint}. Fine if that is deliberate — it is how you capture a call.
        </div>
      )}
      <div style={{ marginTop: 10, fontSize: 12, color: theme.textMuted, lineHeight: 1.5 }}>
        To transcribe a Discord / Meet / speakerphone call, point this at a loopback bus and route
        that call's audio into it. A mic entry captures only your voice.
      </div>
    </Card>
  );
}

function KeyRow({ k, what, live }: { k: string; what: string; live?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
      <span
        style={{
          flex: "0 0 150px",
          fontFamily: font.mono,
          fontSize: 12,
          color: live ? theme.accent : theme.textFaint,
          textDecoration: live ? "none" : "line-through",
        }}
      >
        {k}
      </span>
      <span style={{ color: live ? theme.textBody : theme.textMuted }}>{what}</span>
    </div>
  );
}

function PermRow({
  ok,
  label,
  detail,
  onClick,
}: {
  ok: boolean;
  label: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", fontSize: 13 }}>
        <Dot ok={ok} />
        <span style={{ color: theme.textBody }}>
          <b>{label}</b> <span style={{ color: theme.textMuted }}>— {detail}</span>
        </span>
      </div>
      {ok ? (
        <span style={{ color: theme.accentDeep, fontSize: 13, fontWeight: 600 }}>Granted</span>
      ) : (
        <Button variant="ghost" size="sm" onClick={onClick}>
          Grant
        </Button>
      )}
    </div>
  );
}

export function SettingsPane({
  settings,
  onChange,
  status,
  refresh,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  status: Status;
  refresh: () => void;
}) {
  return (
    <div style={{ maxWidth: 720 }}>
      <PageTitle>Settings</PageTitle>

      <Card style={{ marginBottom: 16 }}>
        <SectionTitle sub="Where your dictation is cleaned up before it is typed.">Cleanup Engine</SectionTitle>
        <Segmented
          options={PRESETS.map((m) => ({ value: m.value, label: m.label }))}
          value={presetOf(settings.cleanup_mode)}
          onChange={(v) =>
            onChange({
              ...settings,
              // CLOUD is a UI grouping, not a backend mode — landing on it picks
              // whichever provider was last configured, defaulting to OpenAI.
              cleanup_mode: v === "cloud" ? (settings.cleanup_mode === "anthropic" ? "anthropic" : "open_ai") : (v as CleanupMode),
            })
          }
        />
        <div style={{ color: theme.textMuted, fontSize: 12.5, marginTop: 10 }}>
          {PRESETS.find((m) => m.value === presetOf(settings.cleanup_mode))?.hint}
        </div>

        {presetOf(settings.cleanup_mode) === "ollama" && (
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <Field
              label="Model tag"
              value={settings.ollama_model}
              placeholder="terraflow-cleanup"
              onChange={(v) => onChange({ ...settings, ollama_model: v })}
            />
            <Field
              label="Endpoint"
              value={settings.ollama_base_url}
              placeholder="http://localhost:11434/v1"
              onChange={(v) => onChange({ ...settings, ollama_base_url: v })}
            />
          </div>
        )}

        {presetOf(settings.cleanup_mode) === "cloud" && (
          <div style={{ marginTop: 16 }}>
            <Segmented
              options={CLOUD_MODES}
              value={settings.cleanup_mode}
              onChange={(v) => onChange({ ...settings, cleanup_mode: v })}
            />
            {settings.cleanup_mode === "open_ai" ? (
              <>
                <KeyField
                  label="API key"
                  configured={status.has_openai_key}
                  onSave={(k) => {
                    setApiKey("openai", k);
                    setTimeout(refresh, 400);
                  }}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <Field
                    label="Base URL — blank means OpenAI itself"
                    value={settings.openai_base_url}
                    placeholder="https://openrouter.ai/api/v1"
                    onChange={(v) => onChange({ ...settings, openai_base_url: v })}
                  />
                  <Field
                    label="Model"
                    value={settings.openai_model}
                    placeholder="gpt-4o-mini"
                    onChange={(v) => onChange({ ...settings, openai_model: v })}
                  />
                </div>
              </>
            ) : (
              <KeyField
                label="API key"
                configured={status.has_anthropic_key}
                onSave={(k) => {
                  setApiKey("anthropic", k);
                  setTimeout(refresh, 400);
                }}
              />
            )}
          </div>
        )}
      </Card>

      <Card style={{ marginBottom: 16 }}>
        <SectionTitle>Auto Cleanup</SectionTitle>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {LEVELS.map((l) => {
            const selected = settings.cleanup_level === l.value;
            return (
              <button
                key={l.value}
                onClick={() => onChange({ ...settings, cleanup_level: l.value })}
                style={{
                  textAlign: "left",
                  cursor: "pointer",
                  borderRadius: 12,
                  padding: "12px 14px",
                  fontFamily: font.lcd,
                  background: selected ? theme.accentSoft : theme.cardBgSubtle,
                  border: `1px solid ${selected ? theme.accentSoftBorder : theme.border}`,
                  color: theme.textBody,
                }}
              >
                <div style={{ fontSize: 14, fontWeight: 600, color: theme.textStrong }}>{l.label}</div>
                <div style={{ fontSize: 12.5, color: theme.textMuted, marginTop: 2 }}>{l.hint}</div>
              </button>
            );
          })}
        </div>
      </Card>

      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: theme.textStrong }}>
            Play a sound when recording starts
          </div>
          <Segmented
            options={[
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ]}
            value={settings.sound_on_start ? "on" : "off"}
            onChange={(v) => onChange({ ...settings, sound_on_start: v === "on" })}
          />
        </div>
      </Card>

      <InputDeviceRow
        value={settings.input_device ?? ""}
        onChange={(v) => onChange({ ...settings, input_device: v })}
      />

      {IS_WINDOWS ? (
        <Card style={{ marginBottom: 16 }}>
          <SectionTitle sub="Hold Right Ctrl, speak, release. That is the whole interface on Windows today.">
            Keys
          </SectionTitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 12.5 }}>
            <KeyRow k="Right Ctrl" what="Hold to record. Release to transcribe, clean up and paste at the cursor." live />
            <KeyRow k="Hands-free toggle" what="Not wired on Windows — trigger_hands_free() is a stub in win.rs." />
            <KeyRow k="Esc to cancel" what="Not wired on Windows. Release Right Ctrl and delete the text instead." />
            <KeyRow k="Pill Stop / X buttons" what="Not wired on Windows. They are live on macOS only." />
          </div>
        </Card>
      ) : (
        <HandsFreeHotkeyRow
          value={settings.hands_free_hotkey ?? ""}
          onChange={(accelerator) => onChange({ ...settings, hands_free_hotkey: accelerator })}
        />
      )}

      <Card>
        <SectionTitle sub="Grant these to TerraFlow — dots update automatically within a few seconds.">
          Permissions
        </SectionTitle>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <PermRow
            ok={status.accessibility}
            label="Accessibility"
            detail={
              status.accessibility
                ? "granted — Fn works everywhere + types your words"
                : "the key one: makes Fn work in EVERY app AND types your words"
            }
            onClick={() => {
              requestAccessibility();
              setTimeout(refresh, 800);
            }}
          />
          <PermRow
            ok={status.microphone}
            label="Microphone"
            // Same honesty as the setup screen: when macOS is judging this as
            // some other app, say so instead of pointing at a switch that
            // cannot move this dot.
            detail={
              status.microphone
                ? "granted"
                : (status.microphone_hint ?? "hears what you say")
            }
            onClick={() => {
              requestMicrophone();
              setTimeout(refresh, 1000);
            }}
          />
          <PermRow
            ok={status.input_monitoring}
            label="Input Monitoring"
            detail="optional — extra reliability for key detection"
            onClick={() => {
              requestInputMonitoring();
              setTimeout(refresh, 1000);
            }}
          />
        </div>
      </Card>
    </div>
  );
}
