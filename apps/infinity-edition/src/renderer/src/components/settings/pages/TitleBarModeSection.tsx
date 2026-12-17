// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TitleBarModeSection — Settings › Appearance › Board: whether the title bar's
 * pills speak in words or in icons (components/shell/titleBarMode). Its card
 * (AppearanceSettings) carries the title.
 */
import { useI18n } from '../../../i18n/useI18n';
import { setTitleBarMode, useTitleBarMode, TITLE_BAR_MODES, type TitleBarMode } from '../../shell/titleBarMode';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

const LABEL_KEYS: Record<TitleBarMode, string> = {
  auto: 'appearance.titleBarModeAuto',
  icons: 'appearance.titleBarModeIcons',
  text: 'appearance.titleBarModeText',
};

export default function TitleBarModeSection() {
  const { t } = useI18n();
  const mode = useTitleBarMode();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div role="radiogroup" aria-label={t('appearance.titleBarModeTitle')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {TITLE_BAR_MODES.map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`titlebar-mode-${m}`}
              onClick={() => setTitleBarMode(m)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '6px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                // 2026-11-14 (chosen-state-invisible): the same fill on and
                // off, a 1 px border the only difference; now the accent and a ✓.
                background: active ? CHOSEN_FILL : 'var(--bg-surface)',
                border: `1px solid ${active ? CHOSEN_BORDER : 'var(--border-subtle)'}`,
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {active && <ChosenMark inline />}
              {t(LABEL_KEYS[m] as Parameters<typeof t>[0])}
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('appearance.titleBarModeHint')}</div>
    </div>
  );
}
