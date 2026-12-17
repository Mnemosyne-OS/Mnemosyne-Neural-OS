// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NavSideSection — Settings › Appearance › Board: which edge the global menu
 * rail is docked to. Its card (AppearanceSettings) carries the title.
 *
 * Four choices, shown as what they are: a little frame with the rail drawn on
 * the side it would take. A label alone ("top", "bottom") makes the reader
 * translate words into a layout; the picture IS the layout.
 */
import { useI18n } from '../../../i18n/useI18n';
import { useNavSide, type NavSide } from '../../../theme/useNavSide';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

const ACCENT = 'var(--accent)';

const SIDES: Array<{ id: NavSide; labelKey: string }> = [
  { id: 'left', labelKey: 'appearance.navSideLeft' },
  { id: 'right', labelKey: 'appearance.navSideRight' },
  { id: 'top', labelKey: 'appearance.navSideTop' },
  { id: 'bottom', labelKey: 'appearance.navSideBottom' },
];

/** The rail's slice of the little frame, drawn where it would really sit. */
function sidePreview(side: NavSide, active: boolean): React.CSSProperties {
  const bar = {
    position: 'absolute' as const,
    background: active ? ACCENT : 'var(--text-muted)',
  };
  switch (side) {
    case 'left': return { ...bar, left: 0, top: 0, bottom: 0, width: '22%' };
    case 'right': return { ...bar, right: 0, top: 0, bottom: 0, width: '22%' };
    case 'top': return { ...bar, top: 0, left: 0, right: 0, height: '22%' };
    default: return { ...bar, bottom: 0, left: 0, right: 0, height: '22%' };
  }
}

export default function NavSideSection() {
  const { t } = useI18n();
  const { side, setSide } = useNavSide();

  return (
    <div role="group" aria-label={t('appearance.navSideTitle')} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
      {SIDES.map(s => {
        const active = side === s.id;
        return (
          <button
            key={s.id}
            onClick={() => setSide(s.id)}
            aria-pressed={active}
            title={t(s.labelKey as Parameters<typeof t>[0])}
            style={{
              position: 'relative',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px',
              padding: '8px', borderRadius: '10px', cursor: 'pointer',
              // 2026-11-14 (chosen-state-invisible): the same fill on and off,
              // a 1 px border the only difference. The chosen edge wears the
              // accent and a ✓ (chosenStyle).
              background: active ? CHOSEN_FILL : 'var(--bg-surface)',
              border: `1.5px solid ${active ? CHOSEN_BORDER : 'var(--border-subtle)'}`,
            }}
          >
            {active && <ChosenMark />}
            <span style={{
              position: 'relative', display: 'block', width: '56px', height: '38px',
              borderRadius: '4px', overflow: 'hidden',
              background: 'var(--bg-void)',
              border: '1px solid var(--border-subtle)',
            }}>
              <span style={sidePreview(s.id, active)} />
            </span>
            <span style={{ fontSize: '11px', color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
              {t(s.labelKey as Parameters<typeof t>[0])}
            </span>
          </button>
        );
      })}
    </div>
  );
}
