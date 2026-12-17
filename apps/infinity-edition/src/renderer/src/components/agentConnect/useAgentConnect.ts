// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAgentConnect — the state and the three actions of AgentConnectPanel
 * (status read, connect one agent, copy one line), moved out of the panel
 * unchanged so the panel only lays rows out.
 * @module agentConnect/useAgentConnect
 */
import { useCallback, useEffect, useState } from 'react';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { copyToClipboard } from '../../utils/clipboard';

export type AgentConnectStatus = NonNullable<Awaited<ReturnType<Window['mnemo']['agentConnect']['status']>>['data']>;

type Translate = (key: string, params?: Record<string, string | number>) => string;

export function useAgentConnect(t: Translate) {
  const [status, setStatus] = useState<AgentConnectStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  /** The line whose copy the clipboard refused: said under it, the button stays « Copy ». */
  const [copyRefused, setCopyRefused] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await withIpcTimeout(window.mnemo.agentConnect.status(), 'agentConnect.status');
      if (r.success && r.data) { setStatus(r.data); setLoadError(null); }
      else { console.error('[AgentConnectPanel] status refused:', r.error); setLoadError(r.error ?? '?'); }
    } catch (err) {
      console.error('[AgentConnectPanel] status failed:', err);
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const connect = useCallback(async (id: string) => {
    setBusy(id);
    setRowError((prev) => ({ ...prev, [id]: '' }));
    try {
      const r = await withIpcTimeout(window.mnemo.agentConnect.connect(id), 'agentConnect.connect');
      if (!r.success) {
        const codeName = (r.error ?? '').split(':')[0] ?? '';
        const known = ['UNREADABLE_CONFIG', 'UNSTABLE_PATH', 'DEV_BUILD', 'NO_BUNDLE', 'WRITE_FAILED'];
        setRowError((prev) => ({ ...prev, [id]: known.includes(codeName) ? t(`agentConnect.err.${codeName}`) : (r.error ?? '?') }));
      }
    } catch (err) {
      console.error('[AgentConnectPanel] connect failed:', err);
      setRowError((prev) => ({ ...prev, [id]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(null);
      void refresh();
    }
  }, [refresh, t]);

  // A refused copy is said on its line: pasting would otherwise give the
  // terminal whatever the clipboard held before.
  const copy = useCallback(async (text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(text);
      setCopyRefused(null);
    } else {
      console.warn('[AgentConnectPanel] copy refused by the clipboard');
      setCopyRefused(text);
    }
  }, []);

  return { status, loadError, busy, rowError, copied, copyRefused, connect, copy };
}

export type AgentConnectState = ReturnType<typeof useAgentConnect>;
