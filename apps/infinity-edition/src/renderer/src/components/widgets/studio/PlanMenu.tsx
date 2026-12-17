// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlanMenu — the plans you have open, and what you can do to each one.
 *
 * A native `<select>` cannot carry a button inside a row, so putting the tidy-
 * away action next to the name it belongs to means owning the menu. That is the
 * whole reason this file exists (field 2026-08-29: "des icônes d'action dans le
 * menu du nom au survol").
 *
 * ⛔ The action offered here is PUT AWAY, never delete. Deleting for good lives
 * in the drawer, on a plan already put away, and takes two presses: nothing on
 * the bench can vanish under a click meant for switching plan.
 *
 * 🪤 The action button sits INSIDE the row's button, which cannot be nested in
 * HTML, so the row is a div with its own click handler and the action is the
 * only real button. A row that is not a button loses keyboard focus, so the row
 * carries `tabIndex` and answers Enter itself.
 */
import { useRef, useState } from 'react';
import { Archive, ChevronDown } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';

export default function PlanMenu({
  docs, activeId, onPick, onArchive, canArchive, style,
}: {
  docs: Array<{ id: string; name: string; count: number }>;
  activeId: string;
  onPick: (id: string) => void;
  onArchive: (id: string) => void;
  /** False when only one plan is open: the last one is never put away. */
  canArchive: boolean;
  style?: React.CSSProperties;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const current = docs.find(d => d.id === activeId);

  // Closing on a press anywhere else, and on Escape.
  useDismissOnOutside(open, () => setOpen(false), [hostRef]);

  return (
    <div ref={hostRef} style={{ position: 'relative', ...style }}>
      <button
        onClick={() => setOpen(v => !v)}
        aria-label={t('imageStudio.doc.select')}
        aria-expanded={open}
        style={triggerStyle}
      >
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>
          {current?.name ?? '—'}
        </span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div data-testid="plan-menu" style={listStyle}>
          {docs.map(d => (
            <div
              key={d.id}
              role="option"
              tabIndex={0}
              aria-selected={d.id === activeId}
              onClick={() => { onPick(d.id); setOpen(false); }}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onPick(d.id);
                  setOpen(false);
                }
              }}
              style={{
                ...rowStyle,
                ...(d.id === activeId ? { color: 'var(--text-primary)' } : {}),
              }}
            >
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {d.name}
              </span>
              <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>{d.count}</span>
              {canArchive && (
                <button
                  onClick={e => { e.stopPropagation(); onArchive(d.id); setOpen(false); }}
                  title={t('imageStudio.doc.archive')}
                  aria-label={`${t('imageStudio.doc.archive')} · ${d.name}`}
                  style={actionStyle}
                >
                  <Archive size={11} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const triggerStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, width: '100%',
  padding: '5px 8px', borderRadius: 7, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};

const listStyle: React.CSSProperties = {
  position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 30,
  minWidth: 180, maxHeight: 260, overflowY: 'auto',
  display: 'flex', flexDirection: 'column',
  borderRadius: 8, padding: 3,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
};

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6,
  padding: '5px 6px', borderRadius: 6, cursor: 'pointer', fontSize: 11,
  color: 'var(--text-secondary)',
};

const actionStyle: React.CSSProperties = {
  display: 'flex', padding: 2, borderRadius: 5, cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-muted)',
};
