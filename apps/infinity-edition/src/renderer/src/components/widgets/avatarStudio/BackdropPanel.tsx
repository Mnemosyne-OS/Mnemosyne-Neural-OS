// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackdropPanel — the particle backdrop the avatar lives in (the "brain"
 * background layer, doc 173), controlled from the Avatar Studio.
 *
 * The knobs Settings › Appearance showed under the layer's tile (quality,
 * intensity, speed) — the one component, not a copy — plus the switch that
 * turns the layer on and off. No shape row: the figure follows the avatar's
 * face, chosen on the Face tab. Moved here on 2026-10-27 because the figure
 * IS the avatar: the person tuning a face expects its backdrop in the same
 * studio, and the tile's gear had become hard to find.
 *
 * It reads and writes through useBackground(), so the plane repaints as the
 * controls move, exactly as from Settings.
 *
 * @module components/widgets/avatarStudio/BackdropPanel
 */
import { useI18n } from '../../../i18n/useI18n';
import { useBackground } from '../../../theme/useBackground';
import { BackgroundLayerOptions } from '../../settings/pages/BackgroundLayerOptions';
import { Toggle } from '../../settings/pages/voice/voiceShared';

/** The Backdrop tab of the Avatar Studio: the brain layer's switch and its knobs. */
export function BackdropPanel() {
  const { t } = useI18n();
  const { layers, setLayerOn, config, setLayerConfig } = useBackground();
  const on = layers.has('brain');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Toggle label={t('avatarStudio.backdropOn')} sub={t('avatarStudio.backdropOnSub')} on={on} onToggle={() => setLayerOn('brain', !on)} />
      {/* No shape row: the figure follows the avatar's face, chosen on the Face tab. */}
      {on && <BackgroundLayerOptions id="brain" config={config} onChange={setLayerConfig} hideShape />}
    </div>
  );
}
