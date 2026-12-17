// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaViewSwitch — Month, Week, Day, as three icons (doc 168 §4.1).
 *
 * Icons, not words, for a display setting (house style, `style-cartouche` §3):
 * the word lives in `title` and `aria-label`. The chosen view is GREEN, the
 * house "chosen" colour, independent of the host's accent.
 */
import { CalendarDays, Columns3, RectangleVertical } from 'lucide-react';
import type { StoredAgendaView } from './agendaPrefs';

const ICONS: Record<StoredAgendaView, typeof CalendarDays> = {
  month: CalendarDays,
  week: Columns3,
  day: RectangleVertical,
};
const ORDER: StoredAgendaView[] = ['month', 'week', 'day'];

export interface AgendaViewSwitchProps {
  view: StoredAgendaView;
  onChange: (view: StoredAgendaView) => void;
  t: (key: string) => string;
}

export default function AgendaViewSwitch({ view, onChange, t }: AgendaViewSwitchProps) {
  return (
    <div
      role="radiogroup"
      aria-label={t('agenda.view.label')}
      data-testid="agenda-view-switch"
      style={{
        display: 'flex', gap: 2, padding: 2, borderRadius: 7,
        background: 'color-mix(in srgb, var(--text-primary) 5%, transparent)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      {ORDER.map(v => {
        const Icon = ICONS[v];
        const chosen = v === view;
        const label = t(`agenda.view.${v}`);
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-label={label}
            title={label}
            data-view={v}
            onClick={() => { if (!chosen) onChange(v); }}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 24, height: 20, padding: 0, borderRadius: 5, cursor: 'pointer',
              color: chosen ? 'var(--success)' : 'var(--text-muted)',
              background: chosen ? 'color-mix(in srgb, var(--success) 20%, transparent)' : 'transparent',
              border: chosen ? '1px solid color-mix(in srgb, var(--success) 60%, transparent)' : '1px solid transparent',
            }}
          >
            <Icon size={12} />
          </button>
        );
      })}
    </div>
  );
}
