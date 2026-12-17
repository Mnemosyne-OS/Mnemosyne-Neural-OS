// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DesktopLicenseWall — what a press on « new desktop » meets past the free cap.
 *
 * Without a license an install creates up to FREE_DESKTOP_CAP desktops. The
 * press that would make one more opens this instead of doing nothing: a
 * button that silently stops working reads as a bug.
 *
 * It says the rule, says that nothing already there is touched (an install
 * with more desktops from before the cap keeps them all), and offers the way
 * through: Buy fronts the wallet with the purchase ready, the same brick as
 * the Hub's spent slot (`requestLicensePurchase`). Nothing is bought here.
 *
 * Lazy: SpatialCanvas is in the boot graph, this dialog is not.
 *
 * @module components/canvas/desktops/DesktopLicenseWall
 */
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { HubDialog } from '../../widgets/mnemohub/HubDialog';
import { requestLicensePurchase } from '../../../lib/licensePurchaseIntent';
import { FREE_DESKTOP_CAP } from './desktopModel';

interface Props {
  onClose: () => void;
}

/** The license wall itself: the rule, what is kept, Later and Buy. */
export default function DesktopLicenseWall({ onClose }: Props) {
  const { t } = useI18n();
  return createPortal(
    <HubDialog label={t('desktops.wall.title', { n: FREE_DESKTOP_CAP })} onCancel={onClose} layer="fixed" zIndex={12500}>
      <div data-testid="desktop-license-wall" style={{ display: 'contents' }}>
        <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          🔒 {t('desktops.wall.title', { n: FREE_DESKTOP_CAP })}
        </span>
        <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
          {t('desktops.wall.body', { n: FREE_DESKTOP_CAP })}
        </p>
        <p style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
          {t('desktops.wall.kept')}
        </p>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '4px' }}>
          <button
            onClick={onClose}
            style={{
              borderRadius: '999px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 500,
              cursor: 'pointer', background: 'transparent',
              border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
            }}
          >
            {t('desktops.wall.later')}
          </button>
          <button
            data-testid="desktop-license-buy"
            onClick={() => { requestLicensePurchase(); onClose(); }}
            style={{
              borderRadius: '999px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 700,
              cursor: 'pointer',
              background: 'var(--accent-obsidian-bg)',
              border: '1px solid var(--accent-obsidian-border)',
              color: 'var(--accent-obsidian-text)',
            }}
          >
            🔑 {t('desktops.wall.buy')}
          </button>
        </div>
      </div>
    </HubDialog>,
    document.body,
  );
}
