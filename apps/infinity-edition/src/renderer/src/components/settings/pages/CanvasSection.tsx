// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasSection — Settings › Appearance › Board: how the board moves and how
 * its windows behave. Its card (AppearanceSettings) carries the title; the
 * ornaments have their own card (OrnamentTiles).
 *
 * The window-fit switch (useWidgetViewportCap) is OFF by default: a window
 * renders at the size it was given and the zoom leaves it alone. ON, the view
 * caps its height (in world units on the unlocked plane) and its own scroll
 * area takes over.
 *
 * Unlock is wired to useCanvasUnlock: ON turns the canvas into an unbounded
 * plane — dragging the empty background pans the view, widgets can be parked
 * anywhere, and a recenter control brings the view back to the origin. OFF
 * restores the classic viewport-sized canvas (SpatialCanvas recenters and
 * pulls every widget back on screen when the switch flips off).
 *
 * The distant-glyph switch (useWidgetFarGlyph) is OFF by default too: past 70%
 * zoom a window with no far view of its own would otherwise wash its icon over
 * its content, which helps on a board you did not arrange and reads as a
 * malfunction on the one you did.
 *
 * 2026-11-14 (infinite-board-off-moves-windows): turning the endless board OFF
 * asks first. SpatialCanvas recenters, pulls the windows, the decor and the
 * pinned tasks back on screen and SAVES those places; turning it back on only
 * frames the board, so the arrangement was lost to a click made « to see ».
 * Turning it on asks nothing: it moves nothing.
 */
import { useCallback, useState } from 'react';
import { useCanvasUnlock } from '../../../theme/useCanvasUnlock';
import { useWidgetViewportCap } from '../../../theme/useWidgetViewportCap';
import { useWidgetFarGlyph } from '../../../theme/useWidgetFarGlyph';
import { useI18n } from '../../../i18n/useI18n';
import { Toggle } from './voice/voiceShared';
import { SettingsConfirmDialog } from './appearance/SettingsConfirmDialog';

export default function CanvasSection() {
  const { t } = useI18n();
  const { unlocked, setUnlocked } = useCanvasUnlock();
  const { capped, setCapped } = useWidgetViewportCap();
  const { farGlyph, setFarGlyph } = useWidgetFarGlyph();
  const [askingOff, setAskingOff] = useState(false);
  const keepBoard = useCallback(() => setAskingOff(false), []);

  return (
    <>
      <Toggle
        label={t('appearance.canvasUnlock')}
        sub={t('appearance.canvasUnlockDesc')}
        on={unlocked}
        onToggle={() => { if (unlocked) setAskingOff(true); else setUnlocked(true); }}
      />
      {askingOff && (
        <SettingsConfirmDialog
          title={t('appearance.canvasUnlock')}
          body={t('appearance.canvasUnlockOffConfirm')}
          confirmLabel={t('appearance.canvasUnlockOff')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => { setAskingOff(false); setUnlocked(false); }}
          onCancel={keepBoard}
        />
      )}
      {/* The mouse gestures only: the view KEYS are remappable, and live in
          Settings › Shortcuts with their current combination. */}
      {unlocked && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('appearance.canvasUnlockHint')}
        </div>
      )}

      {/* Off by default: a window keeps the size it was given, and the zoom
          never reshapes it. On, the view's height caps it and its own scroll
          takes over — the stored size is untouched either way. */}
      <Toggle
        label={t('appearance.widgetFitViewport')}
        sub={t('appearance.widgetFitViewportDesc')}
        on={capped}
        onToggle={() => setCapped(!capped)}
      />

      {/* Off by default: the big glyph over a distant window is help for a board
          you did not arrange, so it waits to be asked for. Widgets that build a
          far view of their own (chat, Hub, diagnostics, logs, gallery) keep it
          either way — that is content for the distance, not a wash over content. */}
      <Toggle
        label={t('appearance.widgetFarGlyph')}
        sub={t('appearance.widgetFarGlyphDesc')}
        on={farGlyph}
        onToggle={() => setFarGlyph(!farGlyph)}
      />
    </>
  );
}
