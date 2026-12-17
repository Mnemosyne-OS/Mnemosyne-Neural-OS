// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useI18n } from '../../../i18n/useI18n';
import { useVoiceHold } from './useVoiceHold';

/**
 * One line under the orb's status while the voice holds the machine
 * (doc 178 §4.5): the image memory and the indexing are paused, and say when
 * they come back. The hold is read by useVoiceHold (`model:embedStateChanged`,
 * holder 'voice').
 *
 * A CHILD of VoiceAssistant so the orb gains no hook. Renders nothing while
 * the voice does not hold, and nothing when the bridge is absent.
 */
export function OrbCardPause() {
  const { t } = useI18n();
  const held = useVoiceHold();

  if (!held) return null;
  return (
    <div data-testid="orb-card-pause" role="status" style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.45 }}>
      {t('voice.cardPause')}
    </div>
  );
}
