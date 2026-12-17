// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FreeAgentMemory — « tout est à l'arrêt, libérer la mémoire ? » (doc 110 §13.1).
 *
 * Offered at the foot of the finished-cards dock, and only when no card says
 * `working`. The machine proposes, the human decides:
 *
 *   1. the press MEASURES first (what would go, and how much) and changes nothing;
 *   2. the confirmation says what it saw and carries the warning Tony asked for
 *      (« attention, soyez certain que plus rien n'est en attente »): an agent
 *      waiting on the model looks idle to every signal we have;
 *   3. only « Libérer » kills, and the result says what the OS confirmed.
 *
 * 🎭 A scan that finds nothing says so in words, never a dialog about zero.
 * Windows only (the layout it frees was measured there): elsewhere nothing is drawn.
 */
import { useEffect, useRef, useState } from 'react';
import { MemoryStick } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

/** Freeing is one taskkill per process; a dozen of them stay well under this. */
const FREE_TIMEOUT_MS = 60_000;
const SCAN_TIMEOUT_MS = 20_000;

type Counts = { sessions: number; busy: number; hosts: number; bytes: number };
type Phase =
  | { kind: 'idle' }
  | { kind: 'scanning' }
  | { kind: 'confirm'; counts: Counts }
  | { kind: 'freeing' }
  | { kind: 'said'; text: string; error?: boolean };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('TIMEOUT')), ms);
    p.then(v => { clearTimeout(id); resolve(v); }, e => { clearTimeout(id); reject(e); });
  });
}

const mb = (bytes: number) => String(Math.round(bytes / 1048576));

export default function FreeAgentMemory({ waiting, fs }: {
  /** Cards still saying `waiting` or `blocked` — named in the confirmation. */
  waiting: number;
  fs: number;
}) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const api = window.mnemo?.cockpit;
  if (window.mnemo?.window?.platform !== 'win32' || !api?.agentMemoryScan) return null;

  const fail = (code: string) => {
    if (aliveRef.current) setPhase({ kind: 'said', text: t('cockpit.freeMemory.error', { code }), error: true });
  };

  const scan = async () => {
    setPhase({ kind: 'scanning' });
    try {
      const res = await withTimeout(api.agentMemoryScan(), SCAN_TIMEOUT_MS);
      if (!aliveRef.current) return;
      if (!res.success || !res.data) { fail(res.error ?? 'UNKNOWN'); return; }
      if (res.data.sessions + res.data.hosts === 0) {
        setPhase({ kind: 'said', text: t('cockpit.freeMemory.nothing') });
        return;
      }
      setPhase({ kind: 'confirm', counts: res.data });
    } catch (err) {
      console.warn('[cockpit] agent memory scan failed:', err);
      fail(err instanceof Error ? err.message : String(err));
    }
  };

  const free = async () => {
    setPhase({ kind: 'freeing' });
    try {
      const res = await withTimeout(api.agentMemoryFree(), FREE_TIMEOUT_MS);
      if (!aliveRef.current) return;
      if (!res.success || !res.data) { fail(res.error ?? 'UNKNOWN'); return; }
      setPhase({
        kind: 'said',
        text: t('cockpit.freeMemory.done', {
          mb: mb(res.data.bytes), sessions: String(res.data.sessions), hosts: String(res.data.hosts),
        }),
      });
    } catch (err) {
      console.warn('[cockpit] agent memory free failed:', err);
      fail(err instanceof Error ? err.message : String(err));
    }
  };

  const btn: React.CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
    padding: '5px 8px', borderRadius: 8, cursor: 'pointer', fontSize: fs, fontWeight: 500,
    background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  };
  const line: React.CSSProperties = { margin: 0, fontSize: fs - 1, lineHeight: 1.4 };

  return (
    <div data-cockpit-free-memory="" style={{ padding: 6, borderTop: '1px solid var(--border-subtle)' }}>
      {phase.kind === 'idle' && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); void scan(); }}
          title={t('cockpit.freeMemory.hint')}
          style={{ ...btn, width: '100%' }}
        >
          <MemoryStick size={fs + 2} strokeWidth={2} />
          <span>{t('cockpit.freeMemory.button')}</span>
        </button>
      )}

      {(phase.kind === 'scanning' || phase.kind === 'freeing') && (
        <p role="status" style={{ ...line, color: 'var(--text-secondary)' }}>
          {t(phase.kind === 'scanning' ? 'cockpit.freeMemory.scanning' : 'cockpit.freeMemory.freeing')}
        </p>
      )}

      {phase.kind === 'confirm' && (
        <div role="alertdialog" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <p style={line}>
            {t('cockpit.freeMemory.confirm', {
              sessions: String(phase.counts.sessions), hosts: String(phase.counts.hosts), mb: mb(phase.counts.bytes),
            })}
          </p>
          <p style={{ ...line, color: 'var(--accent-danger-text)' }}>{t('cockpit.freeMemory.warn')}</p>
          {waiting > 0 && (
            <p style={{ ...line, color: 'var(--accent-danger-text)' }}>
              {t('cockpit.freeMemory.waiting', { n: String(waiting) })}
            </p>
          )}
          {phase.counts.busy > 0 && (
            <p style={{ ...line, color: 'var(--text-secondary)' }}>
              {t('cockpit.freeMemory.busy', { n: String(phase.counts.busy) })}
            </p>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" onClick={e => { e.stopPropagation(); setPhase({ kind: 'idle' }); }} style={{ ...btn, flex: 1 }}>
              {t('cockpit.freeMemory.cancel')}
            </button>
            <button
              type="button"
              data-cockpit-free-memory-go=""
              onClick={e => { e.stopPropagation(); void free(); }}
              style={{ ...btn, flex: 1, border: '1px solid var(--accent-danger-border)', color: 'var(--accent-danger-text)' }}
            >
              {t('cockpit.freeMemory.go')}
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'said' && (
        <button
          type="button"
          role="status"
          onClick={e => { e.stopPropagation(); setPhase({ kind: 'idle' }); }}
          style={{
            ...line, width: '100%', textAlign: 'left', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer',
            color: phase.error ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
          }}
        >
          {phase.text}
        </button>
      )}
    </div>
  );
}
