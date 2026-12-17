// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StoreToolbar — the Apps tab's filter row: install state with counts, the
 * "official only" switch, targets, the update check; favourites as a heart up front, help and search at the end. The
 * categories live in the side rail (StoreCategoryRail); only a compact store,
 * too narrow for the rail, picks its category from a list here.
 *
 * Extracted from MnemohubWidget; it holds no state. The status counts come
 * from the widget (`statusCount`), which owns the list they are counted over.
 *
 * @module mnemohub/StoreToolbar
 */
import type { ReactNode } from 'react';
import { RAIL_CATEGORIES, TYPE_FILTERS, STATUS_FILTERS } from './storeFilters';
import { hubPillStyle } from './hubStyles';

interface Props {
  t: (key: string) => string;
  compact: boolean;
  category: string;
  onCategory: (category: string) => void;
  statusFilter: string;
  onStatus: (status: string) => void;
  /** Cards the pill would show; `undefined` = print no count. */
  statusCount: (status: string) => number | undefined;
  officialOnly: boolean;
  onToggleOfficial: () => void;
  typeFilter: string;
  onType: (type: string) => void;
  checking: boolean;
  checkProgress: { done: number; total: number } | null;
  onCheckUpdates: () => void;
  favoritesOnly: boolean;
  onToggleFavorites: () => void;
  /** Help and search, at the end of the row. */
  trailing?: ReactNode;
  /** « Built-in »: the OS's windows have no install state, source or heart,
   *  so those controls leave the row instead of doing nothing. */
  osWindowsOnly?: boolean;
  /** Set when the OS's windows are on screen: « Driven by IDE » narrows them. */
  ideOnly?: boolean;
  onToggleIde?: () => void;
}

export function StoreToolbar({
  t, compact, category, onCategory, statusFilter, onStatus, statusCount, officialOnly, onToggleOfficial,
  typeFilter, onType, checking, checkProgress, onCheckUpdates, favoritesOnly, onToggleFavorites, trailing, osWindowsOnly = false, ideOnly = false, onToggleIde,
}: Props) {
  const separator = <div style={{ width: '1px', height: '14px', background: 'var(--border-subtle)' }} />;
  // Wraps rather than overflowing once the widget narrows.
  return (
    <div data-testid="hub-store-toolbar" style={{
      display: 'flex',
      flexWrap: 'wrap',
      gap: compact ? '8px' : '12px',
      padding: compact ? '10px 14px' : '12px 28px',
      borderBottom: '1px solid var(--border-subtle)',
      background: 'rgba(255, 255, 255, 0.01)',
      alignItems: 'center',
      flexShrink: 0,
    }}>
      {/* Favourites: a heart, first in the row. */}
      {!osWindowsOnly && <button
        className="hub-category-pill hub-fav-btn"
        onClick={onToggleFavorites}
        aria-pressed={favoritesOnly}
        aria-label={t('hub.favorites')}
        title={t('hub.favorites')}
        style={{
          width: '28px', height: '28px', borderRadius: '50%', padding: 0,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: favoritesOnly ? 'var(--active-bg)' : 'transparent',
          border: '1px solid ' + (favoritesOnly ? 'var(--active-border)' : 'var(--border-subtle)'),
          color: favoritesOnly ? 'var(--hub-red)' : 'var(--text-secondary)',
          fontSize: '0.9rem', cursor: 'pointer', outline: 'none', flexShrink: 0,
        }}
      >
        {favoritesOnly ? '♥' : '♡'}
      </button>}

      {/* Compact only: the rail does not fit, so the category is a list. */}
      {compact && (
        <>
          <select
            value={category}
            onChange={e => onCategory(e.target.value)}
            aria-label={t('hub.catRail.title')}
            style={{
              height: '28px', borderRadius: '8px', padding: '0 8px', fontSize: '0.75rem',
              background: category === 'All' ? 'var(--bg-surface)' : 'var(--accent-soft)',
              border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', cursor: 'pointer',
            }}
          >
            {RAIL_CATEGORIES.map(cat => (
              <option key={cat} value={cat}>{t(`hub.cat.${cat.toLowerCase()}`)}</option>
            ))}
          </select>
          {separator}
        </>
      )}

      {!osWindowsOnly && (<>
      {/* Install state — "what do I already have?" */}
      <div style={{ display: 'flex', gap: '6px' }}>
        {STATUS_FILTERS.map(status => {
          const isActive = statusFilter === status.id;
          const count = statusCount(status.id);
          return (
            <button
              key={status.id}
              className="hub-category-pill"
              onClick={() => onStatus(status.id)}
              aria-pressed={isActive}
              style={{ ...hubPillStyle(isActive), whiteSpace: 'nowrap' }}
            >
              {t(status.labelKey)}
              {count !== undefined && (
                <span style={{ marginLeft: '5px', opacity: 0.55 }}>{count}</span>
              )}
            </button>
          );
        })}
      </div>

      <div style={{ width: '1px', height: '14px', background: 'var(--border-subtle)' }} />

      {/* Source — ONE switch, and the store shows everything until it is
          pressed. Two pills ("all" / "official") would be a third "All" in
          a row that already has two, and would make the default look like a
          choice somebody made. */}
      <button
        className="hub-category-pill"
        onClick={onToggleOfficial}
        aria-pressed={officialOnly}
        title={t('hub.filter.officialHint')}
        style={{ ...hubPillStyle(officialOnly), whiteSpace: 'nowrap' }}
      >
        {officialOnly ? '☑' : '☐'} {t('hub.filter.officialOnly')}
      </button>

      <div style={{ width: '1px', height: '14px', background: 'var(--border-subtle)' }} />
      </>)}

      {onToggleIde && (
        <button
          className="hub-category-pill"
          onClick={onToggleIde}
          aria-pressed={ideOnly}
          title={t('hub.builtin.ideHint')}
          style={{ ...hubPillStyle(ideOnly), whiteSpace: 'nowrap' }}
        >
          {t('hub.filter.ideOnly')}
        </button>
      )}

      {/* Types */}
      <div style={{ display: 'flex', gap: '6px' }}>
        {TYPE_FILTERS.map(type => {
          const isActive = typeFilter === type.id;
          return (
            <button
              key={type.id}
              className="hub-category-pill"
              onClick={() => onType(type.id)}
              style={hubPillStyle(isActive)}
            >
              {t(type.labelKey)}
            </button>
          );
        })}
      </div>

      <button
        className="hub-category-pill"
        onClick={onCheckUpdates}
        disabled={checking}
        title={t('hub.update.check')}
        style={{
          marginLeft: 'auto',
          display: 'inline-flex', alignItems: 'center', gap: '6px',
          background: checking ? 'var(--active-bg)' : 'transparent',
          border: '1px solid ' + (checking ? 'var(--active-border)' : 'transparent'),
          borderRadius: '20px',
          color: 'var(--text-secondary)',
          fontSize: '0.75rem',
          fontWeight: 500,
          padding: '4px 12px',
          cursor: checking ? 'default' : 'pointer',
          outline: 'none',
        }}
      >
        {checking ? (
          <>
            <span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '50%', border: '2px solid var(--text-secondary)', borderTopColor: 'transparent', animation: 'spin 1s linear infinite' }} />
            {checkProgress ? `${t('hub.update.checking')} ${checkProgress.done}/${checkProgress.total}` : t('hub.update.checking')}
          </>
        ) : (
          <>↻ {t('hub.update.check')}</>
        )}
      </button>


      {trailing}
    </div>
  );
}
