// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerSeen — « Montre-moi » inside a folder of the explorer (doc 174 §8,
 * lot 3): the pictures Theia found by what they SHOW, beside the files found
 * by their name.
 *
 * 🚨 The two lists stay apart and named. A score never says « nothing found »
 * (§8.2: a control question scored above a right answer), so the window
 * cannot merge a ranked guess into a name match and call both « results ».
 * And when no search ran, the line says why (no image memory, engine warming,
 * the folder not in memory) instead of showing an empty row.
 *
 * @module components/widgets/explorer/ExplorerSeen
 */
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { sayError, type SeenState } from './explorerView';
import { glass, MEMORY } from './explorerStyles';

interface Props {
  seen: SeenState;
  t: (key: string, params?: Record<string, string | number>) => string;
  onOpen: (index: number) => void;
}

export default function ExplorerSeen({ seen, t, onOpen }: Props) {
  // A thumbnail that does not draw falls back to the file's name, never a broken image.
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  if (seen.state === 'idle') return null;
  const line = (text: string) => <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{text}</div>;
  return (
    <section style={{ ...glass, borderRadius: 12, padding: '9px 11px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ color: MEMORY }}>∞</span>{t('explorer.seenTitle')}
        {seen.state === 'loading' && <Loader2 size={12} className="mnemo-spin" />}
      </h3>
      {seen.state === 'name-only' && line(t('explorer.seenNameOnly'))}
      {seen.state === 'error' && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)' }}>{sayError(t, seen.code)}</div>}
      {seen.state === 'transient' && line(t(`explorer.seenTransient.${seen.reason}`))}
      {seen.state === 'absent' && line(t(`explorer.seenAbsent.${seen.reason}`))}
      {seen.state === 'searched' && seen.items.length === 0 && line(seen.elsewhere > 0
        ? t('explorer.seenNoneHere', { count: seen.elsewhere })
        : t('explorer.seenNone'))}
      {seen.state === 'searched' && seen.items.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
            {seen.items.map((it, i) => (
              <button
                key={it.path}
                type="button"
                title={it.name}
                onClick={() => onOpen(i)}
                className="mnemo-explorer-tile"
                style={{ flex: '0 0 auto', width: 84, height: 84, padding: 0, borderRadius: 9, overflow: 'hidden', cursor: 'pointer', background: 'var(--bg-void)', border: '1px solid color-mix(in srgb, var(--text-primary) 12%, transparent)' }}
              >
                {it.thumb && !broken.has(it.path)
                  ? <img src={it.thumb} alt="" draggable={false} onError={() => setBroken(prev => new Set(prev).add(it.path))} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  : <span style={{ fontSize: 10.5, color: 'var(--text-muted)', padding: 4, display: 'block', wordBreak: 'break-word' }}>{it.name}</span>}
              </button>
            ))}
          </div>
          {line(t('explorer.seenRankNote'))}
        </>
      )}
    </section>
  );
}
