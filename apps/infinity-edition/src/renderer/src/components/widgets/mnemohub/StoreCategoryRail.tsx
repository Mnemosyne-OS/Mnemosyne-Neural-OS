// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StoreCategoryRail — the Apps tab's categories as a collapsible side menu.
 *
 * Fifteen entries (All, Built-in and the store categories) no longer fit as pills in the filter bar (2026-12-03),
 * so they moved to a rail on the left: icon, name and the number of apps each
 * would show under the OTHER filters. Folded, the rail keeps the icons only
 * (the name is in the title), and the fold is remembered on this machine.
 * The install state, source, target, update check and favourites stay in
 * the bar above the grid.
 *
 * @module mnemohub/StoreCategoryRail
 */
import { useState } from 'react';
import {
  Blocks, Box, Briefcase, Clapperboard, Code, FlaskConical, GraduationCap, HeartPulse,
  LayoutGrid, ListChecks, Palette, PanelLeftClose, PanelLeftOpen, Scale, Search, Settings, ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { RAIL_CATEGORIES } from './storeFilters';

/** The fold survives a restart; it is only a comfort, so a failed read is "open". */
const FOLD_KEY = 'mnemohub.categoryRail.folded';

const ICONS: Record<string, LucideIcon> = {
  All: LayoutGrid,
  Builtin: Blocks,
  Productivity: ListChecks,
  Business: Briefcase,
  Legal: Scale,
  Research: Search,
  Science: FlaskConical,
  Learning: GraduationCap,
  Creative: Palette,
  Design: Box,
  Media: Clapperboard,
  Development: Code,
  Security: ShieldCheck,
  Health: HeartPulse,
  System: Settings,
};

function readFolded(): boolean {
  try {
    return localStorage.getItem(FOLD_KEY) === '1';
  } catch (err) {
    console.warn('[MnemoHub] category rail fold unreadable:', err);
    return false;
  }
}

function writeFolded(folded: boolean): void {
  try {
    localStorage.setItem(FOLD_KEY, folded ? '1' : '0');
  } catch (err) {
    console.warn('[MnemoHub] category rail fold not saved:', err);
  }
}

interface Props {
  t: (key: string) => string;
  category: string;
  onCategory: (category: string) => void;
  /** Apps the category would show; `undefined` = print no count (catalog loading). */
  countFor: (category: string) => number | undefined;
}

export function StoreCategoryRail({ t, category, onCategory, countFor }: Props) {
  const [folded, setFolded] = useState<boolean>(readFolded);

  const toggle = () => {
    setFolded(f => {
      writeFolded(!f);
      return !f;
    });
  };

  const foldLabel = folded ? t('hub.catRail.expand') : t('hub.catRail.collapse');

  return (
    <nav
      aria-label={t('hub.catRail.title')}
      data-testid="hub-category-rail"
      data-folded={folded ? 'true' : 'false'}
      style={{
        width: folded ? '48px' : '200px',
        flexShrink: 0,
        borderRight: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        transition: 'width 160ms ease',
      }}
    >
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: folded ? 'center' : 'space-between',
        gap: '8px', padding: folded ? '8px 0' : '8px 8px 8px 16px', flexShrink: 0,
      }}>
        {!folded && (
          <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)' }}>
            {t('hub.catRail.title')}
          </span>
        )}
        <button
          className="hub-action-btn"
          onClick={toggle}
          title={foldLabel}
          aria-label={foldLabel}
          aria-expanded={!folded}
          style={{
            width: '28px', height: '28px', borderRadius: '8px', padding: 0,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer',
          }}
        >
          {folded ? <PanelLeftOpen size={16} strokeWidth={1.8} /> : <PanelLeftClose size={16} strokeWidth={1.8} />}
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: folded ? '0 6px 8px' : '0 8px 8px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {RAIL_CATEGORIES.map(cat => {
          const active = category === cat;
          const Icon = ICONS[cat] ?? LayoutGrid;
          const label = t(`hub.cat.${cat.toLowerCase()}`);
          const count = countFor(cat);
          return (
            <button
              key={cat}
              className="hub-action-btn hub-category-rail-item"
              onClick={() => onCategory(cat)}
              aria-pressed={active}
              title={folded ? (count === undefined ? label : `${label} · ${count}`) : undefined}
              // The name alone: the count is read beside it, not in the name.
              aria-label={label}
              style={{
                display: 'flex', alignItems: 'center', gap: '10px',
                justifyContent: folded ? 'center' : 'flex-start',
                height: '32px', flexShrink: 0, padding: folded ? 0 : '0 10px', borderRadius: '8px',
                background: active ? 'var(--accent-soft)' : 'transparent',
                border: `1px solid ${active ? 'color-mix(in srgb, var(--accent) 55%, transparent)' : 'transparent'}`,
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                // A category with nothing to show under the other filters stays
                // pressable (and in place) but steps back.
                opacity: count === 0 && !active ? 0.45 : 1,
                fontSize: '0.8rem', fontWeight: active ? 600 : 500,
                cursor: 'pointer', textAlign: 'left', minWidth: 0,
              }}
            >
              <span aria-hidden="true" className="hub-rail-icon" style={{ display: 'inline-flex', flexShrink: 0, color: active ? 'var(--accent)' : 'inherit' }}>
                <Icon size={16} strokeWidth={1.8} />
              </span>
              {!folded && (
                <>
                  <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
                  {count !== undefined && (
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flexShrink: 0 }}>{count}</span>
                  )}
                </>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
