// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerSidebar — the explorer's places, grouped by what memory does with
 * them (doc 174 §4): in memory, not in memory, never in memory.
 *
 * A folder moves between the groups by itself: the group is DERIVED from the
 * vaults and the places file every time main answers, never stored here.
 *
 * Each group folds on its title (§14.1, a long « in memory » list buried the
 * others). The fold is remembered; a folded group still shows the folder that
 * is open, so the column never hides where you are.
 *
 * @module components/widgets/explorer/ExplorerSidebar
 */
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, EyeOff, Folder, FolderPlus, X } from 'lucide-react';
import type { ExplorerPlaces } from './explorerTypes';
import { CHOSEN, glassButton, iconButton, MEMORY, NEVER } from './explorerStyles';

interface Props {
  places: ExplorerPlaces;
  current: string | null;
  busy: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
  onOpen: (path: string) => void;
  onAdd: () => void;
  onRemove: (path: string) => void;
}

interface Row { path: string; name: string; sub: string | null; removable: boolean }

const same = (a: string | null, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

/**
 * One row per folder. Two vaults can watch (or exclude) the same folder, and
 * main lists it once per vault: shown twice, React met two rows with the same
 * key (field 2026-11-18). The row stays once and names every vault.
 */
const oncePerPath = (rows: Row[]): Row[] => {
  const byPath = new Map<string, Row>();
  for (const r of rows) {
    const k = r.path.toLowerCase();
    const seen = byPath.get(k);
    if (!seen) { byPath.set(k, { ...r }); continue; }
    if (r.sub && seen.sub !== r.sub && !(seen.sub ?? '').split(' · ').includes(r.sub)) {
      seen.sub = seen.sub ? `${seen.sub} · ${r.sub}` : r.sub;
    }
    seen.removable = seen.removable || r.removable;
  }
  return [...byPath.values()];
};

type GroupId = 'mem' | 'none' | 'never';
const FOLD_KEY = 'mnemo:explorer-folded';
const GROUP_IDS: readonly GroupId[] = ['mem', 'none', 'never'];

const readFolded = (): Set<GroupId> => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((g): g is GroupId => GROUP_IDS.includes(g as GroupId)) : []);
  } catch (err) {
    console.warn('[Explorer] folded groups unreadable:', err);
    return new Set();
  }
};
const writeFolded = (folded: ReadonlySet<GroupId>): void => {
  try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folded])); } catch (err) { console.warn('[Explorer] folded groups not saved:', err); }
};

export default function ExplorerSidebar({ places, current, busy, t, onOpen, onAdd, onRemove }: Props) {
  const [folded, setFolded] = useState<Set<GroupId>>(readFolded);
  const toggle = (id: GroupId) => setFolded(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    writeFolded(next);
    return next;
  });
  const watchedPaths = new Set(places.watched.map(w => w.path.toLowerCase()));
  const mem: Row[] = oncePerPath([
    ...places.watched.map(w => ({ path: w.path, name: w.name, sub: w.vaultName, removable: false })),
    ...places.declared.filter(d => d.memory === 'mem' && !watchedPaths.has(d.path.toLowerCase()))
      .map(d => ({ path: d.path, name: d.name, sub: null, removable: true })),
  ]);
  const none: Row[] = oncePerPath(places.declared.filter(d => d.memory === 'none')
    .map(d => ({ path: d.path, name: d.name, sub: d.exists ? null : t('explorer.placeMissing'), removable: true })));
  // A declared place turned « never » is in both lists: once, as the removable place.
  const declaredNever = places.declared.filter(d => d.memory === 'excluded');
  const declaredPaths = new Set(declaredNever.map(d => d.path.toLowerCase()));
  const never: Row[] = oncePerPath([
    ...places.excluded.filter(x => !declaredPaths.has(x.path.toLowerCase()))
      .map(x => ({ path: x.path, name: x.name, sub: x.vaultName, removable: false })),
    ...declaredNever.map(d => ({ path: d.path, name: d.name, sub: null, removable: true })),
  ]);

  const group = (id: GroupId, title: string, glyph: ReactNode, rows: Row[]) => {
    const isFolded = folded.has(id);
    const shown = isFolded ? rows.filter(r => same(current, r.path)) : rows;
    const Chevron = isFolded ? ChevronRight : ChevronDown;
    return (
    <section style={{ marginTop: 10 }}>
      <h4 style={{ margin: '0 0 4px' }}>
        <button
          type="button"
          aria-expanded={!isFolded}
          onClick={() => toggle(id)}
          style={{
            width: '100%', padding: '3px 8px', fontSize: 10.5, letterSpacing: '0.1em', textTransform: 'uppercase',
            color: 'var(--text-muted)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6,
            background: 'transparent', border: 'none', borderRadius: 7, cursor: 'pointer', textAlign: 'left',
          }}
        >
          <Chevron size={12} style={{ flex: '0 0 auto' }} />
          {glyph}
          <span style={{ flex: 1, minWidth: 0 }}>{title}</span>
          <span style={{ letterSpacing: 0, fontWeight: 400, fontVariantNumeric: 'tabular-nums' }}>{rows.length}</span>
        </button>
      </h4>
      {!isFolded && rows.length === 0 && <div style={{ padding: '2px 8px 4px 28px', fontSize: 11.5, color: 'var(--text-muted)' }}>—</div>}
      {shown.map(r => {
        const on = same(current, r.path);
        return (
          <div key={r.path} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              title={r.path}
              aria-current={on ? 'true' : undefined}
              onClick={() => onOpen(r.path)}
              style={{
                flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 8px',
                borderRadius: 9, cursor: 'pointer', textAlign: 'left', color: 'var(--text-primary)',
                background: on ? `color-mix(in srgb, ${CHOSEN} 18%, transparent)` : 'transparent',
                border: `1px solid ${on ? `color-mix(in srgb, ${CHOSEN} 55%, transparent)` : 'transparent'}`,
              }}
            >
              <Folder size={14} style={{ color: 'var(--text-secondary)', flex: '0 0 auto' }} />
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                {r.sub && <span style={{ fontSize: 10.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.sub}</span>}
              </span>
            </button>
            {r.removable && (
              <button
                type="button"
                title={t('explorer.removePlace')}
                aria-label={t('explorer.removePlace')}
                disabled={busy}
                onClick={() => onRemove(r.path)}
                style={{ ...iconButton, width: 24, height: 24 }}
              ><X size={12} /></button>
            )}
          </div>
        );
      })}
    </section>
    );
  };

  return (
    <nav aria-label={t('explorer.places')} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {!places.placesReadable && (
        <div role="alert" style={{ margin: '6px 4px', fontSize: 11.5, color: NEVER }}>{t('explorer.error.PLACES_UNREADABLE')}</div>
      )}
      {group('mem', t('explorer.groupMem'), <span style={{ color: MEMORY, fontSize: 13 }}>∞</span>, mem)}
      {group('none', t('explorer.groupNone'), <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, border: '1.5px solid var(--text-muted)' }} />, none)}
      {group('never', t('explorer.groupNever'), <EyeOff size={11} style={{ color: NEVER }} />, never)}
      <button type="button" onClick={onAdd} disabled={busy || !places.placesReadable} style={{ ...glassButton, marginTop: 14, justifyContent: 'center' }}>
        <FolderPlus size={14} />{t('explorer.addPlace')}
      </button>
    </nav>
  );
}
