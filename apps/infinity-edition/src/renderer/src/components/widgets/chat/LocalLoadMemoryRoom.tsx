// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalLoadMemoryRoom — "here is what holds the memory, and the levers to free it."
 *
 * Shown inside the local-model load dialog when free RAM is below the model's
 * weight. Field report 2026-09-27: the dialog refused Ministral 3 3B for 0.3 GB
 * and offered nothing but Close — « faudrait un bouton libérer de la mémoire, et
 * aller plus loin sur la mémoire du PC, afficher ce que l'on peut enlever ».
 *
 * Two halves, deliberately unequal:
 *
 *  - **What Mnemosyne holds** — its own resident models (runtime:list), each
 *    with an unload, plus « free everything idle ». Unloading is never
 *    deleting: the weights stay on disk and re-warm on next use. This is the
 *    orb's memory gate (VoiceMemoryModal) reused through RuntimeRows, whose
 *    rules (— never 0, busy never offered) must not exist twice.
 *  - **Other programs on this PC** — read only (runtime:otherApps). ⛔ No
 *    close button: only the person knows what unsaved work sits in a browser
 *    tab. The list says who weighs what; the human closes, then re-checks.
 *
 * 🎭 Three states per list: reading, unreadable, read. An unreadable list is
 * said, never shown as « nothing to free ».
 *
 * @module widgets/chat/LocalLoadMemoryRoom
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import RuntimeRows, { type LoadedRuntime } from '../../ui/RuntimeRows';
import { runtimeSizeLabel } from '../../ui/runtimeSizeLabels';

interface OtherAppRow { name: string; bytes: number; processes: number }

export interface LocalLoadMemoryRoomProps {
  t: (key: string) => string;
  /** Called after every lever pulled, and on « re-check »: the dialog re-reads free RAM. */
  onChanged: () => void;
}

export default function LocalLoadMemoryRoom({ t, onChanged }: LocalLoadMemoryRoomProps) {
  const [runtimes, setRuntimes] = useState<LoadedRuntime[] | null>(null);
  const [runtimesFailed, setRuntimesFailed] = useState(false);
  const [apps, setApps] = useState<OtherAppRow[] | null>(null);
  const [appsFailed, setAppsFailed] = useState(false);
  const [unloadingId, setUnloadingId] = useState<string | null>(null);
  const [busyIdle, setBusyIdle] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const readRuntimes = useCallback(async function readRuntimesImpl() {
    try {
      const res = await window.mnemo.runtime.list();
      if (!aliveRef.current) return;
      if (res?.success && res.data) { setRuntimes(res.data.runtimes); setRuntimesFailed(false); }
      else setRuntimesFailed(true);
    } catch (err) {
      console.error('[LOAD-MEM] runtime list failed:', err);
      if (aliveRef.current) setRuntimesFailed(true);
    }
  }, []);

  const readApps = useCallback(async function readAppsImpl() {
    try {
      const res = await window.mnemo.runtime.otherApps();
      if (!aliveRef.current) return;
      // `apps: null` = the OS could not be enumerated. Said as such.
      if (res?.success && res.data && res.data.apps !== null) { setApps(res.data.apps); setAppsFailed(false); }
      else setAppsFailed(true);
    } catch (err) {
      console.error('[LOAD-MEM] other apps read failed:', err);
      if (aliveRef.current) setAppsFailed(true);
    }
  }, []);

  useEffect(() => {
    void readRuntimes();
    void readApps();
  }, [readRuntimes, readApps]);

  const recheck = useCallback(() => {
    setNote(null);
    void readRuntimes();
    void readApps();
    onChanged();
  }, [readRuntimes, readApps, onChanged]);

  const handleUnload = useCallback(async function handleUnloadImpl(id: string) {
    setUnloadingId(id);
    setNote(null);
    try {
      const res = await window.mnemo.runtime.unload(id);
      if (!aliveRef.current) return;
      if (res?.success && res.data) {
        setRuntimes(res.data.runtimes);
        // A refusal is reported, not turned green (the runtime was busy).
        if (!res.data.dropped) setNote(t('devDiagnostics.runtime.stillBusy'));
      } else if (res?.error) {
        setNote(res.error);
      }
    } catch (err) {
      console.error('[LOAD-MEM] unload failed:', err);
      if (aliveRef.current) setNote(err instanceof Error ? err.message : String(err));
    } finally {
      if (aliveRef.current) setUnloadingId(null);
      onChanged();
    }
  }, [onChanged, t]);

  const handleUnloadIdle = useCallback(async function handleUnloadIdleImpl() {
    setBusyIdle(true);
    setNote(null);
    try {
      const res = await window.mnemo.runtime.unloadIdle();
      if (!aliveRef.current) return;
      if (res?.success && res.data) {
        setRuntimes(res.data.runtimes);
        if (res.data.unloaded.length === 0) setNote(t('chat.memoryRoom.nothingIdle'));
      } else if (res?.error) {
        setNote(res.error);
      }
    } catch (err) {
      console.error('[LOAD-MEM] unload idle failed:', err);
      if (aliveRef.current) setNote(err instanceof Error ? err.message : String(err));
    } finally {
      if (aliveRef.current) setBusyIdle(false);
      onChanged();
    }
  }, [onChanged, t]);

  const idleCount = runtimes?.filter(r => !r.busy).length ?? 0;

  return (
    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {/* ── What Mnemosyne holds ─────────────────────────────────────────── */}
      <div style={sectionLabel}>{t('chat.memoryRoom.ours')}</div>
      {runtimes === null ? (
        <div style={muted}>{runtimesFailed ? t('chat.memoryRoom.unreadable') : t('chat.memoryRoom.reading')}</div>
      ) : (
        <RuntimeRows
          runtimes={runtimes}
          unloadingId={unloadingId}
          onUnload={id => void handleUnload(id)}
          rowStyle={rowStyle}
          btnStyle={smallBtn}
          emptyStyle={muted}
          t={t}
        />
      )}
      {idleCount > 0 && (
        <button type="button" onClick={() => void handleUnloadIdle()} disabled={busyIdle} style={{ ...primaryBtn, opacity: busyIdle ? 0.6 : 1 }}>
          {t('chat.memoryRoom.freeIdle')}
        </button>
      )}
      {note && <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>{note}</div>}

      {/* ── Other programs on this PC — read only ─────────────────────────── */}
      <div style={{ ...sectionLabel, marginTop: 8 }}>{t('chat.memoryRoom.others')}</div>
      {apps === null ? (
        <div style={muted}>{appsFailed ? t('chat.memoryRoom.othersUnreadable') : t('chat.memoryRoom.othersReading')}</div>
      ) : apps.length === 0 ? (
        <div style={muted}>{t('chat.memoryRoom.othersNone')}</div>
      ) : (
        <>
          {apps.map(a => (
            <div key={a.name} style={rowStyle}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 11.5, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {a.name}
                {a.processes > 1 && (
                  <span style={{ color: 'var(--text-muted)' }}> · {t('chat.memoryRoom.processes').replace('{n}', String(a.processes))}</span>
                )}
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                {runtimeSizeLabel(a.bytes)}
              </span>
            </div>
          ))}
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('chat.memoryRoom.othersHint')}</div>
        </>
      )}

      <button type="button" onClick={recheck} style={{ ...smallBtn, alignSelf: 'flex-start', marginTop: 4 }}>
        {t('chat.memoryRoom.recheck')}
      </button>
    </div>
  );
}

const sectionLabel: React.CSSProperties = {
  fontSize: 9.5, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)',
};
const muted: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' };
const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10,
  padding: '5px 0', borderBottom: '1px solid var(--border-subtle)',
};
const smallBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
  padding: '4px 10px', borderRadius: 6,
  background: 'transparent', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)', fontSize: 10.5, cursor: 'pointer',
};
const primaryBtn: React.CSSProperties = {
  padding: '7px 12px', borderRadius: 8, cursor: 'pointer',
  fontSize: 11.5, fontWeight: 600,
  background: 'var(--accent-info-bg)', border: '1px solid var(--accent-info-border)',
  color: 'var(--accent-info-text)',
};
