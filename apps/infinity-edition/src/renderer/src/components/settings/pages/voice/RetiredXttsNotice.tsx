// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RetiredXttsNotice — what Settings › Voice says about the retired XTTS
 * (doc 31 §13.6): why it left, that the recorded voice stays, and the disk it
 * still occupies, with one button that frees it.
 *
 * Drawn only when there is something to say: XTTS is still on the disk, or a
 * stored choice of it found no installed cloning engine to move to. Nothing is
 * erased without the click, and the click is asked twice: it removes several
 * gigabytes that take a long download to get back.
 *
 * @module settings/pages/voice/RetiredXttsNotice
 */
import { useEffect, useState } from 'react';
import { humanBytes } from '../../../../lib/humanBytes';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { explainIpcError, orNoReason } from '../../../../lib/ipcErrors';
import { readRetiredNotice } from '../../../widgets/chat/localTtsEngines';
import { VOICE_ERROR_KEYS } from './voiceErrors';

/** Measuring the venv walks tens of thousands of small files. */
const MEASURE_TIMEOUT_MS = 120_000;
/** Removing ~7 GB of small files can take minutes on a slow disk. */
const FREE_TIMEOUT_MS = 600_000;

/**
 * The retired-XTTS card of Settings › Voice: null when there is nothing to
 * say, otherwise why XTTS left, what it still occupies, and the two-step
 * button that frees it.
 */
export function RetiredXttsNotice({ t }: { t: (key: string) => string }) {
  // undefined = still measuring; null = nothing of XTTS on this disk.
  const [bytes, setBytes] = useState<number | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const [freeing, setFreeing] = useState(false);
  const [freed, setFreed] = useState<number | null>(null);
  const noEngine = readRetiredNotice() === 'xtts';

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.tts.xttsLeftover(), 'tts.xttsLeftover', MEASURE_TIMEOUT_MS)
      .then((r) => {
        if (!alive) return;
        if (r?.success) setBytes(r.data?.bytes ?? null);
        else { setBytes(null); setErr(explainIpcError(r?.error, t, orNoReason(t), VOICE_ERROR_KEYS)); }
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setBytes(null);
        setErr(e instanceof Error ? e.message : String(e));
      });
    return () => { alive = false; };
    // `t` changes identity with the language; the measurement does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const free = async () => {
    if (!armed) { setArmed(true); return; }
    setFreeing(true); setErr(null);
    try {
      const r = await withIpcTimeout(window.mnemo.tts.xttsFree(), 'tts.xttsFree', FREE_TIMEOUT_MS);
      if (r?.success) { setFreed(r.data?.freedBytes ?? 0); setBytes(null); }
      else setErr(explainIpcError(r?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setFreeing(false); setArmed(false); }
  };

  const onDisk = typeof bytes === 'number' && bytes > 0;
  // Still measuring with nothing else to say: draw nothing rather than flash a card.
  if (!onDisk && !noEngine && freed === null && !err) return null;

  return (
    <div
      data-testid="retired-xtts"
      style={{
        fontSize: 11, padding: '10px 12px', borderRadius: 8, lineHeight: 1.45,
        background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
        color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: 6,
      }}
    >
      <div style={{ fontWeight: 600, color: 'var(--accent-warning-text)' }}>{t('voice.retiredTitle')}</div>
      <div style={{ color: 'var(--text-secondary)' }}>{t('voice.retiredBody')}</div>
      {noEngine && <div style={{ color: 'var(--text-secondary)' }}>{t('voice.retiredNoEngine')}</div>}
      {onDisk && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--text-secondary)' }}>{t('voice.xttsLeftover').replace('{size}', humanBytes(bytes))}</span>
          <button
            onClick={() => { void free(); }}
            disabled={freeing}
            style={{
              fontSize: 11, padding: '4px 10px', borderRadius: 7, cursor: freeing ? 'default' : 'pointer',
              background: armed ? 'var(--accent-danger-bg)' : 'var(--bg-void)',
              border: `1px solid ${armed ? 'var(--accent-danger-hover)' : 'var(--border-subtle)'}`,
              color: 'var(--text-primary)',
            }}
          >
            {freeing ? t('voice.xttsFreeing') : armed ? t('voice.xttsFreeConfirm') : t('voice.xttsFree').replace('{size}', humanBytes(bytes))}
          </button>
        </div>
      )}
      {freed !== null && (
        <div style={{ color: 'var(--accent-positive)' }}>{t('voice.xttsFreed').replace('{size}', humanBytes(freed))}</div>
      )}
      {err && <div style={{ color: 'var(--accent-danger-hover)', wordBreak: 'break-word' }}>⚠ {err}</div>}
    </div>
  );
}
