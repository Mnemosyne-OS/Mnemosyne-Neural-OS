// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceMemoryModal — "there may not be room for this; here is what is holding it."
 *
 * Shown when the press on the orb is about to load more than the machine has
 * free. It does not decide for the human: it shows the measured free memory,
 * the floor of what is about to start, and everything currently resident with
 * an unload beside each line. Which of those matters right now is something
 * only the person working knows — the image engine is dead weight while you
 * talk and the whole point of the session five minutes later.
 *
 * Three rules it does not break:
 *
 *  1. **Nothing here is invented.** Free memory is measured; the floor is the
 *     sum of what the catalogues declare, shown as "at least" because the
 *     pieces that declare nothing are genuinely not in it.
 *  2. **Unloading is never deleting.** The button stops a process. The weights
 *     stay on disk and the runtime re-warms on its next request, so the worst
 *     case of a wrong drop is latency.
 *  3. **A refusal is reported, not hidden.** `runtime:unload` answers
 *     `dropped: false` for something in flight; the line stays loaded and says
 *     why, rather than turning green on a drop that did not happen.
 *
 * And it never blocks: "talk anyway" is always there. A memory reading is a
 * reason to warn, not a reason to stand between someone and their assistant.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import RuntimeRows, { type LoadedRuntime } from '../../ui/RuntimeRows';
import { gb, type MemoryVerdict } from './voiceMemoryGate';

export interface VoiceMemoryModalProps {
  /** The verdict that opened this — 'short' is the only one that gets here. */
  verdict: Extract<MemoryVerdict, { kind: 'short' }>;
  onCancel: () => void;
  /** Wake her anyway. The human read the numbers and chose. */
  onProceed: () => void;
  t: (key: string) => string;
}

/** The memory warning before the orb wakes. 🎭 An unread list or RAM reading
 *  is shown as unknown, never as empty or as a number; proceeding is always offered. */
export default function VoiceMemoryModal({ verdict, onCancel, onProceed, t }: VoiceMemoryModalProps) {
  const [runtimes, setRuntimes] = useState<LoadedRuntime[] | null>(null);
  const [freeGb, setFreeGb] = useState<number | null>(verdict.freeGb);
  const [unloadingId, setUnloadingId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** The list could not be read. "Reading…" forever is a lie of its own. */
  const [listFailed, setListFailed] = useState(false);

  /** Latest list, for the closure below — never a stale "still unread". */
  const runtimesRef = useRef<LoadedRuntime[] | null>(null);
  runtimesRef.current = runtimes;

  /** Re-read both sides. A drop that frees nothing must be visible as such. */
  const refresh = useCallback(async () => {
    try {
      const rt = await window.mnemo.runtime.list();
      if (rt?.success && rt.data) { setRuntimes(rt.data.runtimes); setListFailed(false); }
      // A failed read keeps the previous list: "nothing is loaded" is a claim.
      else if (runtimesRef.current === null) setListFailed(true);
    } catch (err) {
      console.error('[VOICE-MEM] runtime list failed:', err);
      if (runtimesRef.current === null) setListFailed(true);
    }
    try {
      // Returns the pair bare, not the {success,data} envelope — os.freemem()
      // straight through, which is the only reader trustworthy for a fit
      // decision (metrics:get falls back to a hardcoded 16 GB total).
      const ram = await window.mnemo.model.getSystemRam();
      setFreeGb(typeof ram?.freeGb === 'number' && Number.isFinite(ram.freeGb) ? ram.freeGb : null);
    } catch (err) {
      // Unknown, and rendered as unknown — never as a plausible number.
      console.error('[VOICE-MEM] ram read failed:', err);
      setFreeGb(null);
    }
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  useEffect(() => { void refresh(); }, []);

  // Esc closes, like every other dialog here.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const handleUnload = useCallback(async (id: string) => {
    setUnloadingId(id);
    setNote(null);
    try {
      const res = await window.mnemo.runtime.unload(id);
      if (res?.success && res.data) {
        setRuntimes(res.data.runtimes);
        if (!res.data.dropped) setNote(t('devDiagnostics.runtime.stillBusy'));
      } else if (res?.error) {
        setNote(res.error);
      }
    } catch (err) {
      console.error('[VOICE-MEM] unload failed:', err);
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setUnloadingId(null);
      await refresh();
    }
  }, [refresh, t]);

  const enough = freeGb != null && freeGb >= verdict.floorGb;

  return createPortal(
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0, zIndex: 13500,
        background: 'var(--overlay-scrim, rgba(8,8,12,0.55))',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: 'mnemoTipFade 160ms ease',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(460px, 92vw)', maxHeight: '82vh', overflowY: 'auto',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          borderRadius: 12, padding: '18px 18px 14px',
          boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)',
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('voiceMemory.title')}
        </div>
        <p style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: '6px 0 12px', lineHeight: 1.5 }}>
          {t('voiceMemory.lead')}
        </p>

        {/* The two numbers, side by side. The floor says "at least" because the
            pieces that declare no size are not in it — an honest lower bound
            beats a total that looks complete and is not. */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          <Figure
            label={t('voiceMemory.free')}
            value={freeGb == null ? '—' : `${gb(freeGb)} GB`}
            tone={freeGb == null ? 'muted' : enough ? 'ok' : 'warn'}
          />
          <Figure
            label={t('voiceMemory.needed')}
            value={`≥ ${gb(verdict.floorGb)} GB`}
            tone="muted"
          />
        </div>

        <div style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 8 }}>
          {t('voiceMemory.holding')}
        </div>
        {runtimes === null ? (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {/* Unreadable is its own answer. A spinner that never resolves says
                "wait", which is not what happened. */}
            {listFailed ? t('voiceMemory.unreadable') : t('voiceMemory.reading')}
          </div>
        ) : (
          <RuntimeRows
            runtimes={runtimes}
            unloadingId={unloadingId}
            onUnload={id => void handleUnload(id)}
            rowStyle={rowStyle}
            btnStyle={smallBtnStyle}
            t={t}
          />
        )}
        {note && (
          <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 8 }}>{note}</div>
        )}

        <p style={{ fontSize: 10.5, color: 'var(--text-muted)', margin: '12px 0 0', lineHeight: 1.5 }}>
          {t('voiceMemory.unloadHint')}
        </p>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          <button onClick={onCancel} style={{ ...smallBtnStyle, padding: '7px 14px' }}>
            {t('voiceMemory.cancel')}
          </button>
          <button
            onClick={onProceed}
            style={{
              ...smallBtnStyle, padding: '7px 14px',
              borderColor: 'var(--widget-active-border)',
              color: 'var(--text-primary)',
            }}
          >
            {t('voiceMemory.proceed')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone: 'ok' | 'warn' | 'muted' }) {
  const color = tone === 'ok' ? 'var(--accent-success-text)'
    : tone === 'warn' ? 'var(--accent-danger-text, var(--text-primary))'
      : 'var(--text-primary)';
  return (
    <div style={{
      flex: 1, padding: '8px 10px', borderRadius: 8,
      border: '1px solid var(--border-subtle)',
    }}>
      <div style={{ fontSize: 9.5, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
        {label}
      </div>
      <div style={{ fontSize: 16, fontWeight: 600, color, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
        {value}
      </div>
    </div>
  );
}

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10,
  padding: '7px 0',
  borderBottom: '1px solid var(--border-subtle)',
};

const smallBtnStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
  padding: '5px 10px', borderRadius: 8,
  background: 'transparent', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)', fontSize: 11,
  fontFamily: 'var(--font-family)', cursor: 'pointer',
};
