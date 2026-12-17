// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CalibrateDialog — reading a few sentences aloud so the app learns your voice.
 *
 * The panel could only enrol from a recording somebody had already made, which
 * is the wrong shape for the thing people come here to do. Field report:
 * « je veux pas récupérer un enregistrement, je veux calibrer ma voix, alors
 * une modale apparaît, bouton record et le texte dans la langue ».
 *
 * 🚨 The text to read is the ONE in the app (`voice.cloneScript`), the same
 * four sentences the voice-cloning card shows. Same act, same words: a second
 * script would be a second thing to translate into seven languages and to keep
 * the same length.
 *
 * 🚨 The microphone never outlives this dialog. Closing it, or the panel behind
 * it, stops the capture and the stream — a recorder running behind a closed
 * window is the worst thing this feature could do.
 *
 * 🎭 What it says while recording is a CLOCK, not a percentage: the clock
 * cannot be wrong. Thirty seconds is the target, the floor is well below it,
 * and both are named rather than enforced in silence.
 *
 * @module widgets/recorder/CalibrateDialog
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, Square, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { blobToPcm16k, pcmToWav } from '../chat/audioDecode';
import { openMic } from '../chat/micDevice';

interface Props {
  /** A note the person can attach, e.g. "with a cold". */
  label: string;
  /** Passed through when the second factor is on; main refuses without it. */
  code?: string;
  /** The sample landed. The panel re-reads its status. */
  onDone: () => void;
  onClose: () => void;
}

/** What one sample uses, and what main will clip to anyway. */
const TARGET_SECONDS = 30;

/**
 * Below this the app refuses, so the button says so rather than letting
 * somebody record two seconds and read `TOO_SHORT` afterwards.
 *
 * ⚠️ Three, where main's floor is 1.5 s. The extra is the gap between "the
 * embedding can be computed" and "the sample is worth keeping".
 */
const MIN_SECONDS = 3;

export default function CalibrateDialog({ label, code, onDone, onClose }: Props) {
  const { t } = useI18n();
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const tickRef = useRef<number | null>(null);
  const capRef = useRef<number | null>(null);
  /**
   * 🪤 RE-ARMED here, not only cleared. A cleanup does not run at unmount
   * alone: React tears an effect down and builds it back when it hides and
   * reveals a subtree, and StrictMode does both on the first mount. Written
   * one way, this ref stays false for a dialog that is on screen, and the
   * Record button then opens the microphone, drops the stream and returns
   * without a word (doc 119 §14.6).
   */
  const alive = useRef(true);

  const clearTimers = () => {
    if (tickRef.current) { window.clearInterval(tickRef.current); tickRef.current = null; }
    if (capRef.current) { window.clearTimeout(capRef.current); capRef.current = null; }
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimers();
      // 🚨 Rule 10. The capture goes with the dialog, always.
      try { recRef.current?.stop(); } catch { /* already stopped */ }
    };
  }, []);

  const stop = useCallback(() => {
    if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop();
  }, []);

  const start = useCallback(async () => {
    setError(null);
    let stream: MediaStream | null = null;
    try {
      // The label names what the title-bar light says: this is a voice sample,
      // not an output test.
      stream = await openMic('voice sample');
      // 🚨 The permission prompt pends for as long as the person takes to
      // answer, and the dialog may be gone by then. Without this the recorder
      // would run its full cap behind a closed window and then write a sample.
      if (!alive.current) { stream.getTracks().forEach(tr => tr.stop()); return; }
      const rec = new MediaRecorder(stream);
      recRef.current = rec;
      const open = stream;
      const chunks: Blob[] = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = async () => {
        open.getTracks().forEach(tr => tr.stop());
        recRef.current = null;
        clearTimers();
        setRecording(false);
        setSaving(true);
        try {
          // 16 kHz mono, the rate the recorder's own microphone track uses and
          // the one the speaker model was measured at.
          const pcm = await blobToPcm16k(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
          const res = await window.mnemo.voiceprint.enrolFromWav({
            wav: pcmToWav(pcm), label, code,
          });
          if (!alive.current) return;
          if (res.success) { onDone(); return; }
          setError(res.error ?? 'ENROL_FAILED');
        } catch (err) {
          if (alive.current) setError(err instanceof Error ? err.message : String(err));
        } finally {
          if (alive.current) setSaving(false);
        }
      };
      rec.start();
      setRecording(true);
      setSecs(0);
      tickRef.current = window.setInterval(() => setSecs(s => s + 1), 1000);
      capRef.current = window.setTimeout(() => {
        if (recRef.current?.state !== 'inactive') stop();
      }, TARGET_SECONDS * 1000);
    } catch (err) {
      // `new MediaRecorder` can throw AFTER the microphone is open; without
      // this the stream has no owner left and the light stays on.
      if (stream) stream.getTracks().forEach(tr => tr.stop());
      recRef.current = null;
      clearTimers();
      setRecording(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [label, code, onDone, stop]);

  const tooShort = recording && secs < MIN_SECONDS;

  return (
    <div
      data-testid="calibrate-dialog"
      role="dialog"
      aria-label={t('voiceprint.calibrateTitle')}
      style={{
        position: 'absolute', inset: 0, zIndex: 40, display: 'flex',
        alignItems: 'center', justifyContent: 'center', padding: 12,
        background: 'var(--overlay-scrim, rgba(0, 0, 0, 0.5))', backdropFilter: 'blur(4px)',
      }}
    >
      {/* 🚨 `--bg-panel`, which is opaque. `--bg-surface` is
          `rgba(255,255,255,0.04)` in the dark theme: used as a dialog's
          background it made the panel behind read straight through the text,
          which is what « enlève la transparence » was about. The scrim and the
          blur are the ones every other modal in the app uses. */}
      <div style={{
        display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '100%', overflowY: 'auto',
        padding: 14, borderRadius: 12, background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-widget)',
        color: 'var(--text-primary)', width: '100%', maxWidth: 420,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 13, flex: 1 }}>{t('voiceprint.calibrateTitle')}</strong>
          {/* Closing is offered even while recording: it stops the capture. */}
          <button
            type="button"
            data-testid="calibrate-close"
            aria-label={t('voiceprint.cancel')}
            onClick={() => { stop(); onClose(); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
          >
            <X size={15} />
          </button>
        </div>

        <span style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          {t('voiceprint.calibrateHow', { seconds: String(TARGET_SECONDS) })}
        </span>

        {/* The text to read, in the language the app is in. */}
        <div
          data-testid="calibrate-script"
          style={{
            padding: '10px 12px', borderRadius: 8, background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)', display: 'flex',
            flexDirection: 'column', gap: 4,
          }}
        >
          {t('voice.cloneScript').split('\n').map(sentence => (
            <span key={sentence} style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-primary)' }}>
              {sentence}
            </span>
          ))}
        </div>

        {error && (
          <span data-testid="calibrate-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
            {t('voiceprint.failed')} <code>{error}</code>
          </span>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {saving ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <Loader2 className="mnemo-spin" size={13} /> {t('voiceprint.calibrateSaving')}
            </span>
          ) : recording ? (
            <>
              <button
                type="button"
                data-testid="calibrate-stop"
                disabled={tooShort}
                onClick={stop}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px',
                  borderRadius: 8, fontSize: 12, cursor: tooShort ? 'default' : 'pointer',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
                  color: 'var(--text-primary)', opacity: tooShort ? 0.5 : 1,
                }}
              >
                <Square size={12} /> {t('voiceprint.calibrateStop')}
              </button>
              {/* 🎭 A clock, which cannot be wrong, and the target beside it. */}
              <span
                data-testid="calibrate-clock"
                style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}
              >
                {secs}s / {TARGET_SECONDS}s
              </span>
              {tooShort && (
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  {t('voiceprint.calibrateFloor', { seconds: String(MIN_SECONDS) })}
                </span>
              )}
            </>
          ) : (
            <button
              type="button"
              data-testid="calibrate-start"
              onClick={() => void start()}
              style={{
                display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px',
                borderRadius: 8, fontSize: 12, cursor: 'pointer', fontWeight: 600,
                border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
              }}
            >
              <Mic size={13} strokeWidth={1.7} /> {t('voiceprint.calibrateStart')}
            </button>
          )}
        </div>

        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          <Check size={9} style={{ verticalAlign: 'middle' }} /> {t('voiceprint.calibrateLocal')}
        </span>
      </div>
    </div>
  );
}
