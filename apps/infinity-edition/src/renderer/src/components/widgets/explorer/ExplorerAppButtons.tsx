// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerAppButtons — one button per installed program that can open this
 * file, beside « open with the default program » (doc 174 §16).
 *
 * Main decides what is offered (Obsidian inside one of its vaults, VS Code for
 * text) and builds the URL; the window only names the program it was offered.
 * While main is asked, and when it offers nothing, nothing is drawn: these
 * buttons are a shortcut, the default program stays reachable either way.
 *
 * @module components/widgets/explorer/ExplorerAppButtons
 */
import { useEffect, useRef, useState } from 'react';
import { AppWindow, Loader2 } from 'lucide-react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { sayError } from './explorerView';
import { glassButton } from './explorerStyles';

type AppId = 'obsidian' | 'vscode';

interface Props {
  path: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  /** A refusal or a failure, as a sentence for the window's notice line. */
  onError: (line: string) => void;
}

export default function ExplorerAppButtons({ path, t, onError }: Props) {
  const [apps, setApps] = useState<Array<{ id: AppId; name: string }>>([]);
  const [busy, setBusy] = useState<AppId | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    setApps([]);
    withIpcTimeout(window.mnemo.explorer.noteApps({ path }), 'explorer.noteApps')
      .then(res => {
        if (!current) return;
        if (res?.success && res.data) setApps(res.data.apps);
        else console.warn('[Explorer] programs for this file unknown:', res?.error);
      })
      .catch((err: unknown) => console.warn('[Explorer] programs for this file unknown:', err));
    return () => { current = false; };
  }, [path]);

  const open = async (id: AppId) => {
    setBusy(id);
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.openInApp({ path, app: id }), 'explorer.openInApp');
      if (aliveRef.current && !res?.success) onError(sayError(t, res?.error));
    } catch (err) {
      console.error('[Explorer] openInApp failed:', err);
      if (aliveRef.current) onError(sayError(t, err instanceof Error ? err.message : String(err)));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  return (
    <>
      {apps.map(a => (
        <button
          key={a.id}
          type="button"
          style={{ ...glassButton, height: 30, padding: '0 10px' }}
          title={t('explorer.openIn', { app: a.name })}
          aria-label={t('explorer.openIn', { app: a.name })}
          disabled={busy !== null}
          onClick={() => { void open(a.id); }}
        >
          {busy === a.id ? <Loader2 size={13} className="mnemo-spin" /> : <AppWindow size={13} />}{a.name}
        </button>
      ))}
    </>
  );
}
