// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TourBanner — the band over the onboarding when it is walked again on an
 * install already set up (lib/onboardingTour). It says nothing changes unless
 * the person acts, and gives the way back to the board at any step: leaving
 * writes nothing, the tour only saves at its last step.
 *
 * Never shown on a first run: there is no board to go back to.
 *
 * @module components/onboarding/TourBanner
 */
import { useI18n } from '../../i18n/useI18n';

interface Props {
  onExit: () => void;
}

export default function TourBanner({ onExit }: Props) {
  const { t } = useI18n();
  return (
    <div
      data-testid="onboarding-tour-banner"
      role="region"
      aria-label={t('onboardingTour.bannerLabel')}
      style={{
        flexShrink: 0, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
        padding: '8px 20px', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-panel)',
      }}
    >
      <span style={{ flex: '1 1 260px', fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
        {t('onboardingTour.bannerText')}
      </span>
      <button
        type="button"
        data-testid="onboarding-tour-exit"
        onClick={onExit}
        style={{
          padding: '6px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 12, fontFamily: 'inherit',
          background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
        }}
      >
        {t('onboardingTour.exit')}
      </button>
    </div>
  );
}
