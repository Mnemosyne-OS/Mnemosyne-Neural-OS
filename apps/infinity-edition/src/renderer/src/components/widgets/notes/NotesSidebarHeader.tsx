// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesSidebarHeader — the top of the notes file tree: the vault name, the
 * refresh button, and the three notices that must never be silent.
 *
 * A refresh that says nothing reads as a dead button, so this block reports
 * three separate outcomes: when the last refresh happened, that the listing
 * FAILED if it did, and how many entries are being hidden because they were
 * deindexed. An empty tree with no explanation is indistinguishable from a
 * broken one.
 */
import { useRef, useState } from 'react';
import { RefreshCw, Link2, FileText, Search, SlidersHorizontal, Tag, Filter, LocateFixed } from 'lucide-react';
import { HIGHLIGHT_COLORS, HIGHLIGHT_SWATCH as FILTER_SWATCH, type HighlightColor } from './noteHighlights';
import NotesVaultPicker from './NotesVaultPicker';
import type { PickerVault } from './vaultPickerModel';

export interface NotesSidebarHeaderProps {
  /** [FOLLOW-ACTIVE] Whether the tree follows the note being read. */
  followActive: boolean;
  toggleFollowActive: () => void;
  refreshing: boolean;
  handleRefresh: () => void;
  /** When the last manual refresh completed, or null before the first. */
  lastRefreshAt: string;
  /** Non-empty when the last listing failed — shown, never swallowed. */
  deindexedCount: number;
  handleLinkToVault: (vault: { id: string; name: string; absolutePath: string; color?: string }) => void;
  handlePickLinkFolder: () => void;
  setPendingLinkPath: (p: string | null) => void;
  setShowLinkPicker: (v: boolean) => void;
  restoreDeindexed?: () => void;
  /** The vaults offered by the link picker, each carrying its family and parent. */
  vaultList: PickerVault[];
  /**
   * Vault ids already receiving notes from here — the list the picker opens on.
   * 🎭 null while the bindings are unread: it must filter nothing then.
   */
  receivingNotes: ReadonlySet<string> | null;
  /** The vault roster is still being scanned. */
  vaultsLoading?: boolean;
  /** Why the vault scan produced nothing — never folded into "no vaults". */
  vaultScanError?: string | null;
  showLinkPicker: boolean;
  pendingLinkPath: string | null;
  linking: boolean;
  /** Non-empty when the explorer itself failed to open. */
  explorerError: string | null | undefined;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  searchMode: 'title' | 'full';
  /** Highlight colours the tree is filtered on (empty = no colour filter). */
  highlightFilter: HighlightColor[];
  setHighlightFilter: (colors: HighlightColor[]) => void;
  /** Hidden until the workspace actually holds a highlight to filter on. */
  colorFilterAvailable?: boolean;
  setSearchMode: (m: 'title' | 'full') => void;
  /** Shared styles from the sidebar, so both halves stay identical. */
  actionBtnStyle: React.CSSProperties;
  searchFieldStyle: React.CSSProperties;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function NotesSidebarHeader(p: NotesSidebarHeaderProps) {
  const {
    followActive, toggleFollowActive,
    refreshing, handleRefresh, lastRefreshAt, deindexedCount, handleLinkToVault,
    handlePickLinkFolder, setPendingLinkPath, setShowLinkPicker, restoreDeindexed,
    vaultList, receivingNotes, vaultsLoading = false, vaultScanError = null,
    showLinkPicker, pendingLinkPath, linking, explorerError,
    searchQuery, setSearchQuery, searchMode, setSearchMode,
    highlightFilter, setHighlightFilter, colorFilterAvailable = false,
    actionBtnStyle, searchFieldStyle, t,
  } = p;
  // The 🔗 counts as "inside" the picker: without it the press that opens the
  // panel would also dismiss it, and the panel would never appear.
  const linkBtnRef = useRef<HTMLButtonElement>(null);

  /*
   * The search REFINEMENTS — scope (title / all text) and the colour chips —
   * live behind one control instead of two permanent rows.
   *
   * 🚨 But only while they are in their default state. A filter that is ON and
   * out of sight is a tree quietly missing files with nothing on screen to
   * explain it, which is exactly the confusion this header already spends
   * three notices avoiding. So: folded when it changes nothing, pinned open
   * the moment it does.
   */
  const [refineOpen, setRefineOpen] = useState(false);
  /*
   * 🚨 Which of the two scopes NARROWS, read off the matcher (notesFilter):
   * `mode === 'full'` ADDS a way to match (name OR content), so it is the
   * widest setting and can never be the reason a file is missing. `'title'` is
   * the narrowing one. A colour filter narrows whether or not a query is
   * typed — it is checked before the empty-query early return.
   *
   * Written the other way round first, on the assumption that 'title' was the
   * shipped default. It is `'full'` (NotesAppContent), so `filtersActive` was
   * true on every launch and these rows never folded for anyone — the whole
   * point of the control, inert. Field-caught, and my own test had encoded the
   * same misreading by using 'title' as its baseline.
   */
  const filtersActive = searchMode === 'title' || highlightFilter.length > 0;
  const showRefinements = refineOpen || filtersActive;
  return (
    <div style={{
      padding: '12px 14px',
      borderBottom: '1px solid var(--border-subtle)',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: '10px', fontWeight: 600, letterSpacing: '0.1em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
          {t('notes.filesExplorer')}
        </span>
        <div style={{ display: 'flex', gap: '2px', position: 'relative' }}>
          <button
            onClick={toggleFollowActive}
            data-tip={t(followActive ? 'notes.followActiveOn' : 'notes.followActiveOff')}
            aria-label={t(followActive ? 'notes.followActiveOn' : 'notes.followActiveOff')}
            aria-pressed={followActive}
            className="tip-bl"
            style={{
              ...actionBtnStyle,
              color: followActive ? 'var(--synapse-pink, #ff007f)' : undefined,
            }}
          >
            <LocateFixed size={11} />
          </button>
          <button
            ref={linkBtnRef}
            onClick={handlePickLinkFolder}
            data-tip={t('notes.linkFolder')}
            aria-label={t('notes.linkFolder')}
            className="tip-bl"
            style={actionBtnStyle}
          >
            <Link2 size={11} />
          </button>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            data-tip={t('notes.refreshVault')}
            aria-label={t('notes.refreshVault')}
            className="tip-bl"
            style={{ ...actionBtnStyle, cursor: refreshing ? 'default' : 'pointer' }}
          >
            <RefreshCw size={11} className={refreshing ? 'spin-animation' : undefined} />
          </button>

          {showLinkPicker && pendingLinkPath && (
            <NotesVaultPicker
              vaults={vaultList}
              receivingNotes={receivingNotes}
              loading={vaultsLoading}
              error={vaultScanError}
              busy={linking}
              heading={`${t('notes.bindToVault')} — ${pendingLinkPath.split('/').pop()}`}
              onPick={handleLinkToVault}
              onCancel={() => { setShowLinkPicker(false); setPendingLinkPath(null); }}
              triggerRef={linkBtnRef}
              style={{ position: 'absolute', top: '22px', right: 0, zIndex: 1000 }}
            />
          )}
        </div>
      </div>

      {/* Proof of life for the ↻ button — shown after each manual refresh */}
      {lastRefreshAt && !explorerError && (
        <div style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
          {t('notes.lastRefreshed').replace('{time}', lastRefreshAt)}
        </div>
      )}

      {/* Listing failures must be visible — a silent refresh reads as a dead button */}
      {explorerError && (
        <div style={{
          fontSize: '10px',
          lineHeight: 1.4,
          color: 'var(--accent-danger, #ff1744)',
          background: 'rgba(255, 23, 68, 0.08)',
          border: '1px solid rgba(255, 23, 68, 0.35)',
          borderRadius: '6px',
          padding: '6px 8px',
          wordBreak: 'break-word',
        }}>
          {t('notes.refreshError')}: {explorerError}
        </div>
      )}

      {/* Deindexed entries hide files from the tree on every refresh — say so */}
      {deindexedCount > 0 && restoreDeindexed && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            {t('notes.deindexedHidden').replace('{count}', String(deindexedCount))}
          </span>
          <button
            onClick={restoreDeindexed}
            style={{
              fontSize: '10px',
              padding: '2px 8px',
              borderRadius: '4px',
              border: '1px solid var(--border-subtle)',
              background: 'transparent',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            {t('notes.showDeindexed')}
          </button>
        </div>
      )}

      {/* Search notes */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          <Search size={12} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input 
            type="text"
            placeholder={t('notes.searchPlaceholder')}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={searchFieldStyle}
          />
        </div>
        <button
          onClick={() => setRefineOpen(!refineOpen)}
          data-tip={t('notes.refineSearch')}
          aria-label={t('notes.refineSearch')}
          aria-pressed={showRefinements}
          className="tip-bl"
          style={{
            ...actionBtnStyle,
            flexShrink: 0,
            color: filtersActive ? 'var(--synapse-cyan, #00f0ff)' : undefined,
          }}
        >
          <SlidersHorizontal size={11} />
        </button>
      </div>

      {/* Search mode toggle.

          🚨 Each button's tooltip has a key of its OWN. Both used the LABEL's
          key as their `title`, so hovering "Titre" said "Titre" — the
          explanation the code meant to give was never written in any locale,
          and the dead `|| 'Search names only'` fallback read like it was. The
          last four of the thirty dead fallbacks W3 removed were all here. */}
      {showRefinements && (
      <div style={{ display: 'flex', gap: '4px', marginTop: '2px' }}>
        <button
          onClick={() => setSearchMode('title')}
          title={t('notes.searchModeTitleHint')}
          style={{
            flex: 1,
            padding: '4px 6px',
            fontSize: '10px',
            borderRadius: '4px',
            border: '1px solid var(--border-subtle)',
            background: searchMode === 'title' ? 'var(--bg-void)' : 'transparent',
            color: searchMode === 'title' ? 'var(--text-primary)' : 'var(--text-muted)',
            cursor: 'pointer',
            transition: 'all 120ms',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px'
          }}
        >
          <Tag size={10} />
          {t('notes.searchModeTitleOnly')}
        </button>
        <button
          onClick={() => setSearchMode('full')}
          title={t('notes.searchModeAllHint')}
          style={{
            flex: 1,
            padding: '4px 6px',
            fontSize: '10px',
            borderRadius: '4px',
            border: '1px solid var(--border-subtle)',
            background: searchMode === 'full' ? 'var(--bg-void)' : 'transparent',
            color: searchMode === 'full' ? 'var(--text-primary)' : 'var(--text-muted)',
            cursor: 'pointer',
            transition: 'all 120ms',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px'
          }}
        >
          <FileText size={10} />
          {t('notes.searchModeAllContent')}
        </button>
      </div>
      )}

      {/* Colour filter — a second dimension, not a second search: it narrows the
          tree to the notes carrying a highlight of that colour, with or without
          a query. Off by default, and every chip is a toggle, so "green AND
          blue" means "either", the way a set of filters reads. */}
      {showRefinements && (colorFilterAvailable || highlightFilter.length > 0) && (
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
        {/* A FILTER icon, not a highlighter: these chips find the notes carrying
            a colour — the painting happens in the note, at the selection. */}
        <Filter size={10} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        {HIGHLIGHT_COLORS.map(color => {
          const active = highlightFilter.includes(color);
          return (
            <button
              key={color}
              onClick={() => setHighlightFilter(
                active ? highlightFilter.filter(c => c !== color) : [...highlightFilter, color],
              )}
              title={t(`notes.filterByColor`, { color: t(`notes.highlightColors.${color}`) })}
              aria-pressed={active}
              data-color-filter={color}
              style={{
                width: '16px', height: '16px', borderRadius: '4px', cursor: 'pointer',
                background: active
                  ? `color-mix(in srgb, ${FILTER_SWATCH[color]} 70%, transparent)`
                  : `color-mix(in srgb, ${FILTER_SWATCH[color]} 18%, transparent)`,
                border: `1px solid ${active ? FILTER_SWATCH[color] : 'var(--border-subtle)'}`,
                transition: 'background 120ms, border-color 120ms',
              }}
            />
          );
        })}
        {highlightFilter.length > 0 && (
          <button
            onClick={() => setHighlightFilter([])}
            title={t('notes.filterByColorClear')}
            data-color-filter="clear"
            style={{
              background: 'transparent', border: 'none', cursor: 'pointer',
              color: 'var(--text-muted)', fontSize: '10px', padding: '0 2px',
            }}
          >×</button>
        )}
      </div>
      )}
    </div>
  );
}
