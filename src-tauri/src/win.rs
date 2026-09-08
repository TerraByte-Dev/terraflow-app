//! Windows platform layer for TerraFlow: a low-level keyboard hook for
//! push-to-talk, clipboard+SendInput text injection, and foreground-app detection,
//! plus the same dictation pipeline (audio → Whisper ASR → cleanup LLM → paste) and
//! the Hub-facing settings/stats/dictionary functions the Tauri commands call.
//!
//! ⚠️ UNVERIFIED: this module was written on macOS and has **never been compiled or
//! run on Windows**. The shared crates (audio, ASR, cleanup, core) are
//! cross-platform, but this Win32 glue will almost certainly need fixes before it
//! builds and runs. It is `cfg(target_os = "windows")` so it does not affect — and
//! is not checked by — the macOS build. Treat it as a starting point, not a
//! shipping port. Default push-to-talk key: Right Ctrl.

#![cfg(target_os = "windows")]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::ProcessStatus::GetModuleBaseNameW;
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
    VK_RCONTROL, VK_V,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, SetWindowsHookExW,
    HHOOK, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
};

use terraflow_core::state::timing;
use terraflow_core::{AsrEngine, CleanupContext, CleanupMode, CleanupProvider, StatsSummary};

const OVERLAY_LABEL: &str = "terraflow_bar";
/// Push-to-talk key. Right Ctrl by default (Ctrl+Win chords land in a later pass).
const PTT_VK: u16 = VK_RCONTROL.0;

static APP: OnceLock<AppHandle> = OnceLock::new();
static CLOCK: OnceLock<Instant> = OnceLock::new();
static RECORDING: AtomicBool = AtomicBool::new(false);

/// Push-to-talk state. Windows does not route through the shared state machine
/// in terraflow-core (that port is still open work), so the *wiring* lives here
/// — but the POLICY does not: every threshold below comes from
/// `terraflow_core::state::timing`, so hold/tap/double-tap behave the same on
/// both platforms and only have to be tuned in one place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Ptt {
    /// Nothing happening.
    Idle,
    /// Key is down; still deciding whether this is a hold or a tap.
    Holding { down_at: u64 },
    /// Released quickly. Capture is STILL RUNNING while we wait to see if a
    /// second tap arrives — that is what makes the audio continuous across a
    /// double-tap instead of losing the gap between the two presses.
    PendingTap { since: u64 },
    /// Hands-free. Capture continues with no key held; the next tap ends it.
    Locked,
}

static PTT: Mutex<Ptt> = Mutex::new(Ptt::Idle);
/// Set when a key-down has already been fully handled (it locked, or it ended a
/// lock), so the key-up that follows it is not also acted on.
static SWALLOW_UP: AtomicBool = AtomicBool::new(false);
/// Set once at startup if no Whisper model file exists on disk at all —
/// distinct from "still loading". Mirrors the macOS flag in `hotkey.rs`.
static ASR_MODEL_MISSING: AtomicBool = AtomicBool::new(false);
static CAPTURE: OnceLock<Mutex<Option<terraflow_audio::CaptureHandle>>> = OnceLock::new();
static ASR: OnceLock<Arc<terraflow_asr::WhisperEngine>> = OnceLock::new();
static LOCAL: OnceLock<Mutex<Option<crate::local_llm::LocalWorker>>> = OnceLock::new();
static OPENAI: OnceLock<Mutex<Option<terraflow_cleanup::OpenAiProvider>>> = OnceLock::new();
/// Ollama speaks the OpenAI wire format, so it reuses OpenAiProvider — it is a
/// separate slot only so switching engines doesn't require rebuilding both.
static OLLAMA: OnceLock<Mutex<Option<terraflow_cleanup::OpenAiProvider>>> = OnceLock::new();
static SETTINGS: OnceLock<Mutex<terraflow_core::Settings>> = OnceLock::new();
static DICTIONARY: OnceLock<Mutex<terraflow_core::DictionaryStore>> = OnceLock::new();
static STATS: OnceLock<Mutex<terraflow_core::StatsStore>> = OnceLock::new();

fn support_dir() -> std::path::PathBuf {
    // %APPDATA%\TerraFlow
    let base = std::env::var("APPDATA").unwrap_or_default();
    std::path::PathBuf::from(base).join("TerraFlow")
}
fn settings_path() -> std::path::PathBuf {
    support_dir().join("settings.json")
}
fn dict_path() -> std::path::PathBuf {
    support_dir().join("dictionary.json")
}
fn stats_path() -> std::path::PathBuf {
    support_dir().join("stats.json")
}
fn whisper_model_path() -> std::path::PathBuf {
    let dir = support_dir().join("models");
    for name in ["ggml-medium.en.bin", "ggml-small.en.bin", "ggml-base.en.bin"] {
        let p = dir.join(name);
        if p.exists() {
            return p;
        }
    }
    dir.join("ggml-base.en.bin")
}

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn now_ms() -> u64 {
    CLOCK.get().map(|c| c.elapsed().as_millis() as u64).unwrap_or(0)
}

fn emit_bar(state: &'static str) {
    if let Some(app) = APP.get() {
        #[derive(Clone, serde::Serialize)]
        struct P {
            state: &'static str,
        }
        let _ = app.emit_to(OVERLAY_LABEL, "terraflow://flowbar/state", P { state });

        // Click-through at rest, clickable while there is something to click.
        // The overlay floats over every window, so an idle chip that can eat a
        // click is a bug; but once Stop/X are on screen they have to be
        // reachable. Toggling per state gets both.
        let interactive = matches!(state, "recording" | "locked" | "error");
        if let Some(w) = app.get_webview_window(OVERLAY_LABEL) {
            let _ = w.set_ignore_cursor_events(!interactive);
        }
    }
}

/// The foreground process's executable name (e.g. "chrome.exe"), for per-app
/// cleanup formatting — the Windows analogue of the macOS bundle id.
fn foreground_app() -> Option<String> {
    unsafe {
        let hwnd: HWND = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }
        let handle =
            OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid).ok()?;
        let mut buf = [0u16; 260];
        let len = GetModuleBaseNameW(handle, None, &mut buf);
        if len == 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }
}

// ── Text injection: clipboard + Ctrl+V via SendInput ────────────────────────────

fn key_event(vk: u16, up: bool) -> INPUT {
    let mut ki = KEYBDINPUT {
        wVk: VIRTUAL_KEY(vk),
        ..Default::default()
    };
    if up {
        ki.dwFlags = KEYEVENTF_KEYUP;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: windows::Win32::UI::Input::KeyboardAndMouse::INPUT_0 { ki },
    }
}

pub fn paste_text(text: &str) -> anyhow::Result<()> {
    use arboard::Clipboard;
    let mut cb = Clipboard::new()?;
    let saved = cb.get_text().ok();
    cb.set_text(text.to_string())?;
    std::thread::sleep(Duration::from_millis(60));
    let inputs = [
        key_event(VK_CONTROL.0, false),
        key_event(VK_V.0, false),
        key_event(VK_V.0, true),
        key_event(VK_CONTROL.0, true),
    ];
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
    std::thread::sleep(Duration::from_millis(150));
    if let Some(prev) = saved {
        let _ = cb.set_text(prev);
    }
    Ok(())
}

// ── Cleanup (shared, cross-platform building blocks) ────────────────────────────

fn current_settings_inner() -> terraflow_core::Settings {
    SETTINGS
        .get()
        .map(|m| m.lock().unwrap().clone())
        .unwrap_or_default()
}

fn clean_transcript(raw: &str) -> String {
    let settings = current_settings_inner();
    let level = settings.cleanup_level;
    if matches!(settings.cleanup_mode, CleanupMode::Raw) || level.bypasses_llm() {
        return raw.to_string();
    }
    let raw_norm = terraflow_core::cleanup::pre_normalize_layout(raw);
    let raw_out = terraflow_core::cleanup::post_process(&raw_norm);
    let vocab = DICTIONARY
        .get()
        .map(|d| d.lock().unwrap().prefilter(&raw_norm, 15))
        .unwrap_or_default();
    let ctx = CleanupContext {
        level,
        vocab,
        app_bundle_id: foreground_app(),
        ..Default::default()
    };
    let run_local = || -> Option<anyhow::Result<String>> {
        LOCAL.get().and_then(|m| {
            m.lock().unwrap().as_mut().map(|w| {
                let messages = terraflow_core::cleanup::build_messages(&raw_norm, &ctx);
                w.cleanup(&messages)
            })
        })
    };
    let result = match settings.cleanup_mode {
        CleanupMode::OpenAi => OPENAI
            .get()
            .and_then(|m| m.lock().unwrap().as_ref().map(|p| p.cleanup(&raw_norm, &ctx)))
            .or_else(run_local),
        CleanupMode::Ollama => OLLAMA
            .get()
            .and_then(|m| m.lock().unwrap().as_ref().map(|p| p.cleanup(&raw_norm, &ctx)))
            .or_else(run_local),
        CleanupMode::Local => run_local(),
        _ => run_local(),
    };
    match result {
        Some(Ok(cleaned)) => {
            let cleaned = terraflow_core::cleanup::post_process(&cleaned);
            if terraflow_core::cleanup::evaluate_gates(&raw_out, &cleaned, level).passed() {
                cleaned
            } else {
                raw_out
            }
        }
        _ => raw_out,
    }
}

fn record_dictation(text: &str, duration_secs: f32, app: Option<String>) {
    let words = terraflow_core::stats::count_words(text);
    if words == 0 {
        return;
    }
    if let Some(m) = STATS.get() {
        let mut store = m.lock().unwrap();
        let duration_ms = (duration_secs.max(0.0) * 1000.0) as u32;
        let chars = text.chars().count() as u32;
        store.record(words, duration_ms, chars, unix_now(), text.to_string(), app);
        let _ = store.save(&stats_path());
    }
}

// ── The push-to-talk pipeline ───────────────────────────────────────────────────

/// Open the mic and start buffering. Idempotent via RECORDING.
fn begin_capture() {
    if RECORDING.swap(true, Ordering::SeqCst) {
        return; // already recording
    }
    let dev = current_settings_inner().input_device;
    std::thread::spawn(move || match terraflow_audio::start(Some(dev), |_: &[f32]| {}) {
        Ok(handle) => {
            *CAPTURE.get_or_init(|| Mutex::new(None)).lock().unwrap() = Some(handle);
        }
        Err(e) => eprintln!("[terraflow:win] mic capture failed: {e}"),
    });
}

/// Drop the buffered audio without transcribing — a lone tap that never became
/// a double-tap, so the user never actually asked for anything.
fn discard_capture() {
    if !RECORDING.swap(false, Ordering::SeqCst) {
        return;
    }
    let handle = CAPTURE.get().and_then(|slot| slot.lock().unwrap().take());
    std::thread::spawn(move || {
        drop(handle.and_then(|h| h.stop()));
    });
}

fn on_ptt_down() {
    let now = now_ms();
    let mut st = PTT.lock().unwrap();
    match *st {
        // Second tap inside the window: lock hands-free. Capture has been
        // running since the first tap, so nothing is lost in the gap.
        Ptt::PendingTap { since } if now.saturating_sub(since) <= timing::DOUBLE_TAP_MS => {
            *st = Ptt::Locked;
            SWALLOW_UP.store(true, Ordering::SeqCst);
            emit_bar("locked");
            eprintln!("[terraflow:win] hands-free ON — tap Right Ctrl again to stop");
        }
        // A tap while locked ends the session and transcribes it.
        Ptt::Locked => {
            *st = Ptt::Idle;
            SWALLOW_UP.store(true, Ordering::SeqCst);
            drop(st);
            eprintln!("[terraflow:win] hands-free OFF — finalizing");
            finalize_capture();
        }
        // Stale pending tap: treat this as a fresh press, reusing the capture
        // that is already open.
        Ptt::PendingTap { .. } => {
            *st = Ptt::Holding { down_at: now };
            emit_bar("recording");
        }
        Ptt::Idle => {
            *st = Ptt::Holding { down_at: now };
            drop(st);
            emit_bar("recording");
            begin_capture();
        }
        Ptt::Holding { .. } => {} // key repeat
    }
}

fn on_ptt_up() {
    if SWALLOW_UP.swap(false, Ordering::SeqCst) {
        return; // this up belongs to a press that already did its work
    }
    let now = now_ms();
    let mut st = PTT.lock().unwrap();
    match *st {
        Ptt::Locked => return, // hands-free: the key is not holding anything
        Ptt::Holding { down_at } if now.saturating_sub(down_at) < timing::HOLD_MIN_MS => {
            // Too short to be a hold. Keep capturing and wait out the
            // double-tap window; if no second tap lands, a timer discards it.
            *st = Ptt::PendingTap { since: now };
            drop(st);
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(timing::DOUBLE_TAP_MS + 20));
                let mut st = PTT.lock().unwrap();
                if matches!(*st, Ptt::PendingTap { since } if since == now) {
                    *st = Ptt::Idle;
                    drop(st);
                    discard_capture();
                    emit_bar("idle");
                }
            });
            return;
        }
        Ptt::Holding { .. } => {
            *st = Ptt::Idle;
            drop(st);
        }
        Ptt::Idle | Ptt::PendingTap { .. } => return,
    }
    finalize_capture();
}

/// Stop the mic, transcribe, clean up and paste.
fn finalize_capture() {
    if !RECORDING.swap(false, Ordering::SeqCst) {
        return; // wasn't recording
    }
    emit_bar("idle");
    let app = foreground_app();
    let handle = CAPTURE.get().and_then(|slot| slot.lock().unwrap().take());
    std::thread::spawn(move || {
        // Below ~600ms is very likely an accidental brief tap, so don't alarm
        // the user over it — only surface a loud diagnostic for holds long
        // enough to be a real, intentional dictation attempt. Bug fix: this
        // whole function used to fail silently on every one of these paths
        // (no eprintln, no UI signal, nothing) — indistinguishable from
        // "held the key, spoke, nothing happened".
        let Some(res) = handle.and_then(|h| h.stop()) else {
            eprintln!("[terraflow:win] no audio captured");
            return;
        };
        let was_real_attempt = res.duration_secs() >= 0.6;
        let peak = res.samples.iter().fold(0f32, |m, &s| m.max(s.abs()));
        if peak < 0.005 {
            eprintln!("[terraflow:win] ⚠ audio is silent — the mic isn't being captured");
            if was_real_attempt {
                if let Some(app) = APP.get() {
                    crate::diag::report(app, terraflow_core::InjectionFailure::NoAudioCaptured);
                }
            }
            return;
        }
        let Some(asr) = ASR.get().cloned() else {
            eprintln!("[terraflow:win] ASR not ready (model still loading or missing)");
            if was_real_attempt && ASR_MODEL_MISSING.load(Ordering::SeqCst) {
                if let Some(app) = APP.get() {
                    crate::diag::report(app, terraflow_core::InjectionFailure::AsrUnavailable);
                }
            }
            return;
        };
        let pcm = terraflow_audio::resample_to_16k(&res.samples, res.sample_rate);
        match asr.transcribe(&pcm) {
            Ok(t) => {
                let text = clean_transcript(&t.text);
                if !text.is_empty() {
                    if let Err(e) = paste_text(&text) {
                        eprintln!("[terraflow:win] paste failed: {e}");
                        if let Some(app) = APP.get() {
                            crate::diag::report(app, terraflow_core::InjectionFailure::ClipboardUnavailable);
                        }
                    } else {
                        crate::diag::clear_last_error();
                    }
                    record_dictation(&text, res.duration_secs(), app);
                } else if was_real_attempt {
                    if let Some(app) = APP.get() {
                        crate::diag::report(app, terraflow_core::InjectionFailure::EmptyTranscript);
                    }
                }
            }
            Err(e) => {
                eprintln!("[terraflow:win] ASR error: {e}");
                if was_real_attempt {
                    if let Some(app) = APP.get() {
                        crate::diag::report(app, terraflow_core::InjectionFailure::AsrUnavailable);
                    }
                }
            }
        }
    });
}

// ── Low-level keyboard hook ─────────────────────────────────────────────────────

unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        let vk = kb.vkCode as u16;
        if vk == PTT_VK {
            match wparam.0 as u32 {
                WM_KEYDOWN | WM_SYSKEYDOWN => on_ptt_down(),
                WM_KEYUP | WM_SYSKEYUP => on_ptt_up(),
                _ => {}
            }
        }
    }
    CallNextHookEx(HHOOK::default(), code, wparam, lparam)
}

/// Install the hook on a dedicated thread with its own message pump (required for
/// WH_KEYBOARD_LL to deliver events).
///
/// Bug fix: this used to try `SetWindowsHookExW` exactly once and, on failure,
/// give up FOREVER with only an `eprintln!` — Right Ctrl would then do nothing
/// for the rest of the run, indistinguishable from "text isn't typed" with no
/// visible explanation. Now it reports the failure loudly (once) and keeps
/// retrying, so recovering (e.g. after whatever was holding a conflicting
/// global hook closes) doesn't require relaunching TerraFlow.
fn spawn_hook_thread() {
    std::thread::spawn(|| unsafe {
        let hinst = GetModuleHandleW(None).unwrap_or_default();
        let mut reported = false;
        let hook = loop {
            match SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), hinst, 0) {
                Ok(h) => break h,
                Err(_) => {
                    eprintln!("[terraflow:win] failed to install keyboard hook — retrying…");
                    if !reported {
                        if let Some(app) = APP.get() {
                            crate::diag::report(app, terraflow_core::InjectionFailure::HotkeyTapFailed);
                        }
                        reported = true;
                    }
                    std::thread::sleep(Duration::from_secs(5));
                }
            }
        };
        if reported {
            eprintln!("[terraflow:win] keyboard hook recovered — Right Ctrl is live now.");
            crate::diag::clear_last_error();
        }
        let _ = hook; // keeps the hook alive for the lifetime of this thread
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool() {}
    });
}

// ── Public surface (mirrors the macOS `hotkey::` functions the commands call) ────

pub fn install(app: AppHandle) {
    let _ = APP.set(app);
    let _ = CLOCK.set(Instant::now());
    let _ = SETTINGS.set(Mutex::new(terraflow_core::Settings::load(&settings_path())));
    let _ = DICTIONARY.set(Mutex::new(terraflow_core::DictionaryStore::load(&dict_path())));
    let _ = STATS.set(Mutex::new(terraflow_core::StatsStore::load(&stats_path())));
    let _ = OPENAI.set(Mutex::new(None));
    let _ = OLLAMA.set(Mutex::new(None));
    let _ = LOCAL.set(Mutex::new(None));
    rebuild_providers();

    // Load Whisper.
    std::thread::spawn(|| {
        let path = whisper_model_path();
        if !path.exists() {
            eprintln!("[terraflow:win] ASR model not found at {}", path.display());
            ASR_MODEL_MISSING.store(true, Ordering::SeqCst);
            return;
        }
        match terraflow_asr::WhisperEngine::load(&path) {
            Ok(engine) => {
                let _ = ASR.set(Arc::new(engine));
                eprintln!("[terraflow:win] ASR ready");
            }
            Err(e) => {
                eprintln!("[terraflow:win] ASR load failed: {e}");
                ASR_MODEL_MISSING.store(true, Ordering::SeqCst);
            }
        }
    });
    // Start the local cleanup worker.
    std::thread::spawn(|| {
        if let Some(w) = crate::local_llm::spawn_default() {
            if let Some(slot) = LOCAL.get() {
                *slot.lock().unwrap() = Some(w);
            }
        }
    });

    spawn_hook_thread();
    eprintln!("[terraflow:win] keyboard hook installed (push-to-talk: Right Ctrl)");
}

pub fn current_settings() -> terraflow_core::Settings {
    current_settings_inner()
}

pub fn update_settings(new: terraflow_core::Settings) {
    if let Some(m) = SETTINGS.get() {
        *m.lock().unwrap() = new.clone();
    }
    let _ = new.save(&settings_path());
    rebuild_providers();
}

/// Stop / cancel the overlay pill's current recording. The Windows dictation
/// driver does not route through the shared `handle_input` state machine the
/// macOS layer uses, so these are inert here for now — the pill's Stop/✕ buttons
/// are wired on macOS (Publik Test 2); a Windows equivalent is separate work.
/// Pill Stop (red square): finalize whatever is recording, in either mode.
pub fn stop_dictation() {
    *PTT.lock().unwrap() = Ptt::Idle;
    finalize_capture();
}

/// Pill X / Esc: throw the audio away without transcribing.
pub fn cancel_dictation() {
    *PTT.lock().unwrap() = Ptt::Idle;
    discard_capture();
    emit_bar("cancelled");
    emit_bar("idle");
}

/// Toggle hands-free from a global shortcut, without the double-tap.
pub fn trigger_hands_free() {
    let mut st = PTT.lock().unwrap();
    match *st {
        Ptt::Locked => {
            *st = Ptt::Idle;
            drop(st);
            finalize_capture();
        }
        _ => {
            *st = Ptt::Locked;
            drop(st);
            begin_capture();
            emit_bar("locked");
        }
    }
}

pub fn rebuild_providers() {
    let settings = current_settings_inner();
    let model = settings.openai_model;
    let base_url = settings.openai_base_url;
    let key = keyring::Entry::new("vip.terrabyte.terraflow", "openai_api_key")
        .ok()
        .and_then(|e| e.get_password().ok())
        .filter(|k| !k.trim().is_empty());
    if let Some(slot) = OPENAI.get() {
        *slot.lock().unwrap() = key.map(|k| {
            terraflow_cleanup::OpenAiProvider::with_base_url(k, model, Some(base_url))
        });
    }
    // Ollama needs no credential, but the provider filters empty keys, so it
    // gets a placeholder. Ollama ignores the Authorization header entirely.
    if let Some(slot) = OLLAMA.get() {
        *slot.lock().unwrap() = Some(terraflow_cleanup::OpenAiProvider::with_base_url(
            "ollama".to_string(),
            settings.ollama_model,
            Some(settings.ollama_base_url),
        ));
    }
}

pub fn stats_summary(tz_offset_minutes: i32) -> StatsSummary {
    STATS
        .get()
        .map(|m| m.lock().unwrap().summary(tz_offset_minutes, unix_now()))
        .unwrap_or_else(|| terraflow_core::StatsStore::default().summary(tz_offset_minutes, unix_now()))
}

pub fn history(limit: usize) -> Vec<terraflow_core::HistoryItem> {
    STATS.get().map(|m| m.lock().unwrap().history(limit)).unwrap_or_default()
}

pub fn dictionary_entries() -> Vec<crate::hotkey::DictEntryDto> {
    DICTIONARY
        .get()
        .map(|m| {
            m.lock()
                .unwrap()
                .entries
                .iter()
                .map(|e| crate::hotkey::DictEntryDto {
                    correct: e.correct.clone(),
                    mishears: e.mishears.clone(),
                    auto: matches!(e.source, terraflow_core::DictSource::Auto),
                })
                .collect()
        })
        .unwrap_or_default()
}

pub fn dictionary_add(correct: String, mishears: Vec<String>) {
    if let Some(m) = DICTIONARY.get() {
        let mut store = m.lock().unwrap();
        store.add(correct, mishears, terraflow_core::DictSource::Manual);
        let _ = store.save(&dict_path());
    }
}

pub fn dictionary_remove(correct: &str) {
    if let Some(m) = DICTIONARY.get() {
        let mut store = m.lock().unwrap();
        if store.remove(correct) {
            let _ = store.save(&dict_path());
        }
    }
}

pub fn dictionary_learn(correct: String, mishears: Vec<String>) {
    if let Some(m) = DICTIONARY.get() {
        let mut store = m.lock().unwrap();
        store.add(correct, mishears, terraflow_core::DictSource::Auto);
        let _ = store.save(&dict_path());
    }
}
