// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PerfSection — Settings › Appearance › Performance: the light mode.
 * Its card (AppearanceSettings) carries the title.
 *
 * A single runtime switch wired to usePerfMode: strips non-essential display
 * effects (frosted-glass blur, animated/WebGL backgrounds) to free GPU + memory.
 * Shows a notice when the mode was enabled automatically because the host
 * looked resource-limited.
 */
import { usePerfMode } from '../../../theme/usePerfMode';
import { useI18n } from '../../../i18n/useI18n';
import { Toggle } from './voice/voiceShared';

export default function PerfSection() {
  const { t } = useI18n();
  const { enabled, setEnabled, autoEnabled } = usePerfMode();

  return (
    <>
      <Toggle
        label={t('appearance.perfModeToggle')}
        sub={t('appearance.perfModeDesc')}
        on={enabled}
        onToggle={() => setEnabled(!enabled)}
      />
      {autoEnabled && (
        <div style={{ fontSize: 11, color: 'var(--accent-info-text, #4da3ff)', lineHeight: 1.5 }}>
          ✦ {t('appearance.perfModeAuto')}
        </div>
      )}
    </>
  );
}
