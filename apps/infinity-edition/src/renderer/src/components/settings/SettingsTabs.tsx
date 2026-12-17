// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsTabs — the tab bar of a settings page, and the panel each tab shows.
 *
 * Written three times by hand (Voice, Images, then Appearance) before it
 * became one component. The ids are `${idPrefix}-tab-${id}` and
 * `${idPrefix}-panel-${id}`, the ids those pages already used.
 *
 * 🚨 A panel is ALWAYS mounted and only hidden: the sections behind a tab keep
 * state that must outlive a switch (a download's bar, an open drawer, a mic).
 *
 * @module settings/SettingsTabs
 */
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { settingsCardGrid } from './settingsLayout';

interface SettingsTabsProps<T extends string> {
  tabs: readonly T[];
  active: T;
  onPick: (tab: T) => void;
  /** Prefix of the tab and panel ids, one per page (`voice`, `images`…). */
  idPrefix: string;
  /** The tablist's accessible name. */
  label: string;
  tabLabel: (tab: T) => string;
  icons: Record<T, LucideIcon>;
  /**
   * A dot on a tab that holds something to do, with the sentence that says
   * what (read by screen readers and shown on hover). A form split across
   * tabs needs it: a choice made in one tab can ask for a field in another.
   */
  badges?: Partial<Record<T, string>>;
}

export function SettingsTabs<T extends string>({ tabs, active, onPick, idPrefix, label, tabLabel, icons, badges }: SettingsTabsProps<T>) {
  const refs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});

  /** Arrow keys move between tabs, the standard tablist pattern. */
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = tabs.indexOf(active);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length] ?? active;
    onPick(next);
    refs.current[next]?.focus();
  };

  return (
    <div role="tablist" aria-label={label} style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border-subtle)', overflowX: 'auto' }}>
      {tabs.map(id => {
        const Icon: LucideIcon = icons[id];
        const on = active === id;
        const badge = badges?.[id];
        return (
          <button
            key={id}
            ref={el => { refs.current[id] = el; }}
            role="tab"
            id={`${idPrefix}-tab-${id}`}
            aria-selected={on}
            aria-controls={`${idPrefix}-panel-${id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(id)}
            onKeyDown={onKey}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', marginBottom: -1,
              background: 'transparent', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap',
              borderBottom: `2px solid ${on ? 'var(--accent-violet, #7c4dff)' : 'transparent'}`,
              color: on ? 'var(--text-primary)' : 'var(--text-muted)',
              fontSize: 13, fontWeight: on ? 600 : 400,
            }}
          >
            <Icon size={15} aria-hidden />
            {tabLabel(id)}
            {badge && (
              <span
                role="img"
                aria-label={badge}
                title={badge}
                data-testid={`${idPrefix}-tab-${id}-badge`}
                style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: 'var(--accent-warning-text, #e0a030)' }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/** One tab's panel: mounted always, shown only when its tab is picked. */
export function SettingsTabPanel({ idPrefix, id, active, children }: {
  idPrefix: string; id: string; active: boolean; children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${id}`}
      aria-labelledby={`${idPrefix}-tab-${id}`}
      hidden={!active}
      // An inline `display` would beat the `hidden` attribute: set both.
      style={{ ...settingsCardGrid, display: active ? 'grid' : 'none' }}
    >
      {children}
    </div>
  );
}
