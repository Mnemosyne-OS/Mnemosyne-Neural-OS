// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatMicButton — voice input control for the composer.
 *
 * Main button records the mic and transcribes (hybrid local/cloud via
 * useSpeechToText). A caret opens a popover to pick the engine and download the
 * local Whisper model. Greyed out when no engine is available.
 */
import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2, ChevronDown, Check } from 'lucide-react';
import { useSpeechToText, type SttEngine } from './useSpeechToText';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';

interface ChatMicButtonProps {
  t: (key: string) => string;
  lang: string | undefined;
  onTranscript: (text: string) => void;
  /** Live partial text (streaming STT) — fills the composer as you speak. */
  onPartial?: (text: string) => void;
}

export function ChatMicButton({ t, lang, onTranscript, onPartial }: ChatMicButtonProps) {
  const stt = useSpeechToText();
  const [menuOpen, setMenuOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useDismissOnOutside(menuOpen, () => setMenuOpen(false), [rootRef]);

  // Seconds spent waiting (engine start or final transcription): a counter
  // proves the wait is alive where a spinner alone reads as a frozen button.
  const waiting = stt.starting || stt.transcribing;
  const [waitSecs, setWaitSecs] = useState(0);
  useEffect(() => {
    if (!waiting) { setWaitSecs(0); return; }
    const t0 = Date.now();
    const id = window.setInterval(() => setWaitSecs(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [waiting]);

  // Auto-clear transient errors so the chip doesn't linger.
  useEffect(() => {
    if (!err) return;
    const id = window.setTimeout(() => setErr(null), 4500);
    return () => window.clearTimeout(id);
  }, [err]);

  const handleMic = () => {
    // While waiting, the same button cancels the wait.
    if (waiting) { stt.abort(); return; }
    setErr(null);
    stt.toggle(lang, onTranscript, (code) => setErr(sttErrorText(code, t)), onPartial);
  };

  const busy = stt.recording || waiting;
  const micColor = stt.recording ? 'hsla(0,75%,62%,1)' : waiting ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)';
  const stageText = stageTextOf(stt, t);

  const tooltip = tooltipOf(stt, waiting, t);

  const radioRow = (e: SttEngine, label: string, ready: boolean, sub: string) => (
    <button
      onClick={() => { stt.setEngine(e); }}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '7px 9px',
        borderRadius: 7, cursor: 'pointer', background: 'transparent', border: 'none', textAlign: 'left',
        color: 'var(--text-secondary)',
      }}
      onMouseEnter={ev => (ev.currentTarget.style.background = 'var(--bg-surface-hover)')}
      onMouseLeave={ev => (ev.currentTarget.style.background = 'transparent')}
    >
      <span style={{ width: 14, flexShrink: 0, color: 'var(--accent-violet, #7c4dff)' }}>{stt.engine === e ? <Check size={14} /> : null}</span>
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span style={{ fontSize: 12 }}>{label}</span>
        <span style={{ fontSize: 9.5, color: ready ? 'var(--accent-success-text, #7dd3a0)' : 'var(--text-muted)' }}>{sub}</span>
      </span>
    </button>
  );

  return (
    <div ref={rootRef} style={{ position: 'relative', flexShrink: 0, display: 'flex', alignItems: 'center' }}>
      {/* Mic */}
      <button
        onClick={handleMic}
        disabled={!stt.available}
        title={tooltip}
        style={{
          width: 30, height: 30, borderRadius: 8,
          cursor: !stt.available ? 'not-allowed' : 'pointer',
          opacity: !stt.available ? 0.35 : 1,
          background: stt.recording ? 'rgba(255,68,81,0.12)' : 'transparent',
          border: 'none', color: micColor,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 150ms',
          animation: stt.recording ? 'cursor-blink 1.1s ease-in-out infinite' : undefined,
        }}
        onMouseEnter={ev => { if (stt.available && !busy) ev.currentTarget.style.color = 'var(--text-primary)'; }}
        onMouseLeave={ev => { if (!busy) ev.currentTarget.style.color = 'var(--text-muted)'; }}
      >
        {waiting ? <Loader2 size={16} className="mnemo-spin" /> : stt.recording ? <Square size={14} /> : <Mic size={16} />}
      </button>

      {/* Engine caret */}
      <button
        onClick={() => { setMenuOpen(o => !o); stt.refreshStatus(); }}
        title={t('chat.voiceEngine') || 'Voice engine'}
        style={{
          width: 14, height: 30, cursor: 'pointer', background: 'transparent', border: 'none',
          color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
        }}
      ><ChevronDown size={12} /></button>

      {/* What the wait is, and for how long (click the button to cancel) */}
      {stageText && !menuOpen && (
        <div style={{
          position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 60, whiteSpace: 'nowrap',
          padding: '5px 10px', borderRadius: 8, fontSize: 11, lineHeight: 1.4,
          background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)', boxShadow: '0 6px 22px rgba(0,0,0,0.45)',
        }}>{stageText} · {waitSecs} s · {t('chat.voiceCancel')}</div>
      )}

      {/* Transient error chip (visible even when the menu is closed) */}
      {err && !menuOpen && (
        <div style={{
          position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 60, maxWidth: 240,
          padding: '6px 10px', borderRadius: 8, fontSize: 11, lineHeight: 1.4,
          background: 'var(--bg-menu)', border: '1px solid var(--accent-danger-hover, rgba(255,80,80,0.4))',
          color: 'var(--accent-danger-hover, #ff6666)', boxShadow: '0 6px 22px rgba(0,0,0,0.45)',
        }}>⚠ {err}</div>
      )}

      {menuOpen && <EngineMenu stt={stt} err={err} radioRow={radioRow} t={t} />}
    </div>
  );
}

type Stt = ReturnType<typeof useSpeechToText>;
type Translate = ChatMicButtonProps['t'];

/** An engine's error code as a sentence; a code with no sentence is shown as is. */
function sttErrorText(code: string, t: Translate): string {
  const map: Record<string, string> = {
    'no-speech': t('chat.voiceNoSpeech') || 'No speech detected — check your mic and speak a bit louder.',
    'mic-denied': t('chat.voiceMicDenied') || 'Microphone access denied.',
    'no-engine': t('chat.voiceNoEngine') || 'No voice engine available.',
    // The engine runs in its own process: a crash ends it, not the app.
    ENGINE_CRASHED: t('chat.voiceEngineCrashed'),
    // Same sentence: to the person, an engine that never started also stopped.
    ENGINE_NOT_STARTED: t('chat.voiceEngineCrashed'),
    ENGINE_BUSY: t('chat.voiceEngineBusy'),
    // [DOC-31 §12.11] Another window took the sidecar's one stream.
    STREAM_TAKEN_OVER: t('chat.voiceEngineBusy'),
    ENGINE_TIMEOUT: t('chat.voiceEngineTimeout'),
  };
  return map[code] ?? code;
}

/** What the wait is: starting (checking, loading) or transcribing; null when nothing is awaited. */
function stageTextOf(stt: Stt, t: Translate): string | null {
  return stt.starting
    ? (stt.startStage === 'checking' ? t('chat.voiceStageChecking')
      : stt.startStage === 'loading' ? t('chat.voiceStageLoading')
      : t('chat.voiceStageStarting'))
    : stt.transcribing ? t('chat.voiceTranscribing') : null;
}

/** The mic's tooltip: no engine, cancel the wait, stop, or start. */
function tooltipOf(stt: Stt, waiting: boolean, t: Translate): string {
  return !stt.available
    ? (t('chat.voiceNoEngine') || 'No voice engine — configure a cloud key or download the local model')
    : waiting ? t('chat.voiceCancel')
    : stt.recording ? (t('chat.voiceStop') || 'Stop & transcribe')
    : (t('chat.voiceInput') || 'Voice input');
}

/** The engine popover: local or cloud, each with its readiness. */
function EngineMenu({ stt, err, radioRow, t }: {
  stt: Stt;
  err: string | null;
  radioRow: (e: SttEngine, label: string, ready: boolean, sub: string) => JSX.Element;
  t: Translate;
}) {
  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 60, width: 210, padding: 4,
        borderRadius: 10, background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
        boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
      }}
    >
      <div style={{ fontSize: 9.5, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', padding: '5px 9px 3px' }}>
        {t('chat.voiceEngine') || 'Voice engine'}
      </div>
      {radioRow('local', t('chat.voiceLocal') || 'Local (Whisper)',
        stt.status.localReady,
        stt.status.localReady ? (t('chat.voiceReady') || 'Ready') : (t('chat.voiceNotDownloaded') || 'Not downloaded'))}
      {radioRow('cloud', t('chat.voiceCloud') || 'Cloud',
        stt.status.cloudReady,
        stt.status.cloudReady ? `${t('chat.voiceReady') || 'Ready'} · ${stt.status.cloudProvider}` : (t('chat.voiceNoKey') || 'No API key'))}

      {/* Model management lives in Settings → Voice */}
      <div style={{ fontSize: 9.5, color: 'var(--text-muted)', padding: '6px 9px 3px', lineHeight: 1.4 }}>
        {t('voice.manageInSettings') || 'Download / choose local models in Settings → Voice.'}
      </div>

      {err && <div style={{ fontSize: 10, color: 'var(--accent-danger-hover, #ff6666)', padding: '2px 9px 2px' }}>⚠ {err}</div>}
    </div>
  );
}
