// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesVaultPicker — the one list of vaults the Notes app offers as a
 * destination for a folder.
 *
 * There were two, both `vaultList.map(...)`: the 🔗 in the explorer header and
 * the vault menu on a folder row. Neither grouped, neither searched, and the
 * header's had no height cap — at twenty-five vaults it ran off the window.
 * Two copies of a list is also two places for a rule to drift, and the rule
 * here is not obvious (see vaultPickerModel.ts).
 *
 * What the panel promises, in order of how badly it hurts to get wrong:
 *
 * - It opens on the vaults that **already receive notes from here**, because
 *   that is the answer nineteen times out of twenty. The others are one press
 *   away, never gone: linking a folder to a fresh vault is the whole point of
 *   the first link, and a picker that forbids it is broken in a way nobody
 *   would report as a filter bug.
 * - The reveal row states a COUNT it can deliver. "6 others" that opens onto
 *   two is worse than no row.
 * - 🎭 While the bindings are unread nothing is filtered and nothing is
 *   claimed. "No vault receives notes" and "we have not looked" render
 *   identically and mean opposite things.
 *
 * @module widgets/notes/NotesVaultPicker
 */
import React from 'react';
import { ChevronDown, ChevronRight, Eye, Search } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { useI18n } from '../../../i18n/useI18n';
import { withAlpha } from '../vaultTileUtils';
import {
  buildVaultPickerGroups, initialOpenFamilies, SEARCH_FROM,
  type PickerNode, type PickerVault,
} from './vaultPickerModel';

export interface NotesVaultPickerProps {
  /** Every vault the app can see, with its family and its parent. */
  vaults: ReadonlyArray<PickerVault>;
  /** Ids already receiving notes from here — null while unread (filters nothing). */
  receivingNotes: ReadonlySet<string> | null;
  /** The vault this folder currently feeds. Always offered, whatever the filter. */
  currentVaultId?: string | null;
  /** The line above the list: what is about to be linked. Omitted when embedded. */
  heading?: string;
  /**
   * Drawn inside a menu that already has its own frame and its own dismissal.
   *
   * Chrome, the cancel row and the outside-press listener are the HOST's then:
   * a listener of our own would treat that menu's other buttons as "outside"
   * and close the panel on the way to pressing Unbind.
   */
  embedded?: boolean;
  /** A bind is in flight: rows stay readable but refuse a second press. */
  busy?: boolean;
  /** The vault roster is still being read — said, never implied. */
  loading?: boolean;
  /**
   * The vault scan FAILED.
   *
   * 🎭 Its own state, because "you have no vaults" is what an empty list says
   * and it is alarming, wrong, and points at the wrong fix. Three outcomes,
   * three sentences: reading, could not read, nothing there.
   *
   * 🚨 Said whether or not a roster is already in memory. It used to be drawn
   * only when the list came back EMPTY, so a refresh that failed after a
   * successful one — which is every failure after the first bind — left a
   * possibly stale list on screen with nothing about it.
   */
  error?: string | null;
  onPick: (vault: PickerVault) => void;
  onCancel: () => void;
  /**
   * The control that opened this. Counts as "inside" for the dismiss rule —
   * without it, pressing the trigger would close the panel and the same press
   * would re-open it, so it would never appear.
   */
  triggerRef?: React.RefObject<HTMLElement | null>;
  /** Placement is the caller's business: this component draws the panel only. */
  style?: React.CSSProperties;
  /**
   * Open on EVERY vault instead of the ones already receiving notes.
   *
   * Linking a folder is usually "one more folder for a vault I already use",
   * so the short list fits. Choosing the vault of a NOTE is not: the answer is
   * often a vault that has no notes yet, and the short list hid exactly that
   * (field report 2026-09-23: 3 shown, 41 behind a reveal row).
   */
  showAllInitially?: boolean;
}

export default function NotesVaultPicker({
  vaults, receivingNotes, currentVaultId = null, heading,
  busy = false, loading = false, error = null, embedded = false,
  onPick, onCancel, triggerRef, style, showAllInitially = false,
}: NotesVaultPickerProps) {
  const { t } = useI18n();
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [query, setQuery] = React.useState('');
  const [showAll, setShowAll] = React.useState(showAllInitially);
  const [folded, setFolded] = React.useState<Set<string> | null>(null);

  const insideRefs = React.useMemo(
    () => (triggerRef ? [panelRef, triggerRef] : [panelRef]),
    [triggerRef],
  );
  useDismissOnOutside(!embedded, onCancel, insideRefs);

  const model = React.useMemo(
    () => buildVaultPickerGroups(vaults, {
      receivingNotes, showAll, query, currentVaultId,
    }),
    [vaults, receivingNotes, showAll, query, currentVaultId],
  );

  // Which families start open is computed from the model, once it holds
  // something. Seeding on mount would fold everything shut for good: the vault
  // roster arrives asynchronously, so the first model is empty.
  const open = React.useMemo(() => {
    const keys = new Set(model.groups.map(g => g.key));
    if (folded) return new Set([...keys].filter(k => !folded.has(k)));
    return new Set(initialOpenFamilies(model, currentVaultId, { queried: query.trim().length > 0 }));
  }, [model, folded, currentVaultId, query]);

  const toggleFamily = (key: string): void => {
    setFolded(prev => {
      const next = new Set(prev ?? model.groups.filter(g => !open.has(g.key)).map(g => g.key));
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  /*
   * 🚨 Revealing the rest UNFOLDS everything, or the row lies.
   *
   * Caught by the wiring test: with three families and nothing bound, only the
   * first family is open — so "show 22 more" produced nine rows and two closed
   * headings. A count in a promise has to be a count on screen. Asking to see
   * every vault is also, plainly, asking to see them.
   */
  const revealAll = (): void => {
    setShowAll(true);
    setFolded(new Set());
  };

  const familyLabel = (key: string): string =>
    key === 'apps' ? t('vaultWidget.sectionApps') : t(`vaultWidget.typeLabels.${key}`);

  const renderNode = (node: PickerNode, depth: number, tint: string): React.ReactNode => {
    const v = node.vault;
    const isCurrent = currentVaultId === v.id;
    const dot = v.color || tint;
    return (
      <React.Fragment key={v.id}>
        <button
          onClick={() => { if (!isCurrent && !busy) onPick(v); }}
          disabled={busy || isCurrent}
          title={isCurrent ? `${v.absolutePath} — ${t('notes.vaultPicker.current')}` : v.absolutePath}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
            padding: '5px 6px', paddingLeft: `${6 + depth * 12}px`,
            background: isCurrent ? 'var(--bg-surface-hover, rgba(255,255,255,0.06))' : 'transparent',
            border: 'none', borderRadius: '4px', textAlign: 'left', fontSize: '11px',
            color: isCurrent ? 'var(--text-primary)' : 'var(--text-secondary)',
            cursor: isCurrent || busy ? 'default' : 'pointer',
          }}
          onMouseEnter={e => { if (!isCurrent && !busy) e.currentTarget.style.background = 'var(--bg-surface-hover, rgba(255,255,255,0.06))'; }}
          onMouseLeave={e => { if (!isCurrent) e.currentTarget.style.background = 'transparent'; }}
        >
          <span style={{
            width: '8px', height: '8px', borderRadius: '50%', flexShrink: 0, background: dot,
          }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {v.name}
          </span>
          {/* A row kept only because something under it receives notes says so,
              rather than passing for a match of its own. */}
          {node.viaDescendant && !isCurrent && (
            <span
              title={t('notes.vaultPicker.viaSub')}
              style={{ marginLeft: 'auto', fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}
            >
              ↳
            </span>
          )}
          {isCurrent && (
            <span style={{ marginLeft: 'auto', fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}>✓</span>
          )}
        </button>
        {node.children.map(child => renderNode(child, depth + 1, tint))}
      </React.Fragment>
    );
  };

  const searchable = vaults.length > SEARCH_FROM;

  return (
    <div
      ref={panelRef}
      data-notes-vault-picker=""
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        ...(embedded ? {} : {
          background: 'var(--bg-menu, #1c1c22)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          padding: '6px',
          minWidth: '210px',
          maxWidth: '280px',
        }),
        ...style,
      }}
    >
      {heading && (
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', padding: '2px 4px', wordBreak: 'break-word' }}>
          {heading}
        </div>
      )}

      {searchable && (
        <div style={{ position: 'relative' }}>
          <Search size={10} style={{
            position: 'absolute', left: '6px', top: '50%', transform: 'translateY(-50%)',
            color: 'var(--text-muted)',
          }} />
          <input
            type="text"
            /*
             * 🪤 Not when embedded. The folder-row menu lives inside the
             * scrolling tree and only exists while the row is hovered, so
             * focusing an input near the bottom scrolls the container, the row
             * slides out from under the pointer, and the menu unmounts as it
             * opens.
             */
            autoFocus={!embedded}
            value={query}
            onChange={e => {
              const next = e.target.value;
              /*
               * 🚨 Starting a search opens every family, once.
               *
               * Folds are the human's, and they survive — but a family folded
               * before the query was typed would keep a match hidden, which is
               * a search box that answers "nothing". Only the transition into
               * searching unfolds, so folding mid-query still works.
               */
              if (!query.trim() && next.trim()) setFolded(new Set());
              setQuery(next);
            }}
            placeholder={t('notes.vaultPicker.search')}
            aria-label={t('notes.vaultPicker.search')}
            style={{
              width: '100%', boxSizing: 'border-box', padding: '4px 6px 4px 20px',
              borderRadius: '4px', background: 'var(--bg-void)',
              border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
              fontSize: '11px', outline: 'none',
            }}
          />
        </div>
      )}

      {/* A failed scan is said even when a roster survives from the previous
          one: the list may be stale, and only this line can say so. */}
      {error && (
        <span style={{
          fontSize: '10px', lineHeight: 1.4, padding: '3px 4px', wordBreak: 'break-word',
          color: 'var(--accent-danger, #ff1744)',
        }}>
          {t('notes.vaultPicker.scanFailed')}: {error}
        </span>
      )}

      {/* The list is capped and scrolls: the header picker had no cap at all,
          which is how twenty-five vaults left the window. */}
      <div style={{ maxHeight: '240px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {vaults.length === 0 && error ? null : vaults.length === 0 ? (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '6px' }}>
            {loading ? t('notes.vaultPicker.reading') : t('notes.noVaultsAvailable')}
          </span>
        ) : model.groups.length === 0 ? (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '6px' }}>
            {t('notes.vaultPicker.noMatch')}
          </span>
        ) : (
          model.groups.map(g => {
            const isOpen = open.has(g.key);
            return (
              <div key={g.key} style={{ display: 'flex', flexDirection: 'column' }}>
                <button
                  onClick={() => toggleFamily(g.key)}
                  aria-expanded={isOpen}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '4px', width: '100%',
                    padding: '3px 4px', border: 'none', borderRadius: '4px',
                    background: withAlpha(g.tint, 0.08), color: 'var(--text-secondary)',
                    cursor: 'pointer', fontSize: '9px', fontWeight: 600,
                    letterSpacing: '0.06em', textTransform: 'uppercase', textAlign: 'left',
                  }}
                >
                  {isOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {familyLabel(g.key)}
                  </span>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{g.count}</span>
                </button>
                {isOpen && g.nodes.map(node => renderNode(node, 0, g.tint))}
              </div>
            );
          })
        )}
      </div>

      {/* 🎭 Only drawn when a measurement actually hid something. An unread
          roster hides nothing and says nothing about notes. */}
      {model.measured && model.hidden > 0 && (
        <button
          onClick={revealAll}
          style={{
            display: 'flex', alignItems: 'center', gap: '5px', width: '100%',
            padding: '4px 6px', border: 'none', borderTop: '1px solid var(--border-subtle)',
            background: 'transparent', color: 'var(--text-muted)',
            cursor: 'pointer', fontSize: '10px', textAlign: 'left', lineHeight: 1.35,
          }}
        >
          <Eye size={10} style={{ flexShrink: 0 }} />
          <span>{t('notes.vaultPicker.showAll', { count: model.hidden })}</span>
        </button>
      )}
      {model.measured && showAll && (
        <button
          onClick={() => setShowAll(false)}
          style={{
            width: '100%', padding: '3px 6px', border: 'none', background: 'transparent',
            color: 'var(--text-muted)', cursor: 'pointer', fontSize: '10px', textAlign: 'left',
          }}
        >
          {t('notes.vaultPicker.showReceivingOnly')}
        </button>
      )}

      {!embedded && (
        <button
          onClick={onCancel}
          style={{
            fontSize: '10px', padding: '3px 6px', border: 'none', background: 'transparent',
            color: 'var(--text-muted)', cursor: 'pointer', textAlign: 'left',
          }}
        >
          {t('vaultManager.cancel')}
        </button>
      )}
    </div>
  );
}
