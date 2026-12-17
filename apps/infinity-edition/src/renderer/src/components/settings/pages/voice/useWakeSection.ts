// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useWakeSection — the state of WakeWordSection (main's status, the install,
 * the spelling field, the live listener and its clock) and its three actions
 * (read, save, install), moved out of the section unchanged.
 * @module settings/pages/voice/useWakeSection
 */
import { useCallback, useEffect, useState } from 'react';
import { useWakeListenerState, WAKE_REFRESH_EVENT } from '../../../../lib/wake/wakeStateStore';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function useWakeSection(t: Translate) {
  const [status, setStatus] = useState<WakeStatusDTO | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [install, setInstall] = useState<{ pct: number; stage: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [spelling, setSpelling] = useState('');
  const live = useWakeListenerState();
  const [now, setNow] = useState(() => Date.now());

  const read = useCallback(() => {
    withIpcTimeout(window.mnemo.wake.get(), 'wake.get')
      .then((r) => {
        if (r.success && r.data) { setStatus(r.data); setSpelling(r.data.settings.spokenAs); setReadError(null); }
        else setReadError(r.error ?? t('common.errNoReason'));
      })
      .catch((err: unknown) => setReadError(err instanceof Error ? err.message : String(err)));
  }, [t]);

  useEffect(() => {
    read();
    const offSettings = window.mnemo.wake.onSettingsChanged(() => read());
    const offSystem = window.mnemo.wake.onSystem(() => read());
    const offProgress = window.mnemo.wake.onInstallProgress((p) => setInstall(p.stage === 'done' ? null : { pct: p.pct, stage: p.stage }));
    return () => { offSettings(); offSystem(); offProgress(); };
  }, [read]);

  // A wake was decided: main counted it, so today's counts are read again.
  useEffect(() => {
    if (live?.lastWake) read();
  }, [live?.lastWake, read]);

  // The « il y a N s » of the last wake moves only while there is one to show.
  useEffect(() => {
    if (!live?.lastWake) return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [live?.lastWake]);

  const save = async (next: WakeSettingsDTO) => {
    setActionError(null);
    try {
      const r = await withIpcTimeout(window.mnemo.wake.set(next), 'wake.set');
      // 🎭 Success or not, the answer carries the state in force: show that one.
      if (r.data) { setStatus(r.data); setSpelling(r.data.settings.spokenAs); }
      if (!r.success) setActionError(r.error ?? t('common.errNoReason'));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  // No ceiling here, on purpose: the install is a download and a pip run that
  // take minutes. Main watches it instead (the download worker's stall guard,
  // pip's 10-minute inactivity watchdog), and the person has « Cancel ».
  const runInstall = async () => {
    setActionError(null);
    setInstall({ pct: 0, stage: 'python' });
    try {
      const r = await window.mnemo.wake.install();
      if (r.data) setStatus(r.data);
      if (!r.success) setActionError(r.error ?? t('common.errNoReason'));
      window.dispatchEvent(new Event(WAKE_REFRESH_EVENT));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstall(null);
    }
  };

  return { status, readError, install, actionError, setActionError, spelling, setSpelling, live, now, read, save, runInstall };
}

export type WakeSection = ReturnType<typeof useWakeSection>;
