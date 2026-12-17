// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ArcadePanel — the arcade mode's switch, bottom-centre of the 2D
 * constellation: on / off, and while a round is played the sound and the
 * ship's record, with the line that says the destruction is fictional.
 *
 * The choices (ship, difficulty, volume) are made BEFORE a round, on the
 * insert-coin screen (ArcadeLobby, 2026-10-07); this bar only keeps what a
 * player may want mid-round.
 *
 * Field decision (2026-09-30): the arcade IS the game behind the ship. There is
 * no view to choose (from above, isometric): the map sets the chase camera when
 * the arcade comes on, and nothing here calls it "third person".
 */
import { ARCADE_PANEL_ATTR, type ArcadeView } from './useStarPilot';
import type { ThemePalette } from './canvasGraphTypes';

interface Props {
  arcade: ArcadeView;
  onToggle: (on: boolean) => void;
  onMuted: (muted: boolean) => void;
  TC: ThemePalette;
  t: (key: string) => string;
}

export default function ArcadePanel({ arcade, onToggle, onMuted, TC, t }: Props) {
  // A click leaves no focus behind: Space is the fire key, and on a focused
  // button it would press that button again instead.
  const press = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    fn();
    e.currentTarget.blur();
  };
  const chip = (active: boolean): React.CSSProperties => ({
    fontSize: 11, fontFamily: 'monospace', padding: '3px 8px', borderRadius: 6, cursor: 'pointer',
    border: `1px solid ${active ? 'var(--accent, #00e5ff)' : TC.ctrlBorder}`,
    background: active ? 'var(--accent-soft, rgba(0,229,255,0.15))' : 'transparent',
    color: TC.ctrlText,
  });
  return (
    <div
      data-testid="arcade-panel"
      {...{ [ARCADE_PANEL_ATTR]: '' }}
      style={{
        // Above the pilot's key line (bottom-left, and as wide as the screen at worst).
        position: 'absolute', left: '50%', bottom: 30, transform: 'translateX(-50%)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, zIndex: 5,
      }}
    >
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 9,
          background: TC.ctrlBg, border: `1px solid ${TC.ctrlBorder}`, backdropFilter: 'blur(10px)',
        }}
      >
        <button type="button" aria-pressed={arcade.on} style={chip(arcade.on)} onClick={press(() => onToggle(!arcade.on))}>
          {arcade.on ? t('neural.arcadeQuit') : t('neural.arcadeToggle')}
        </button>
        {arcade.on && !arcade.lobby && (
          <>
            <button type="button" aria-pressed={!arcade.muted} style={chip(!arcade.muted)} onClick={press(() => onMuted(!arcade.muted))}>
              {arcade.muted ? t('neural.arcadeSoundOff') : t('neural.arcadeSoundOn')}
            </button>
            <span data-testid="arcade-best" style={{ fontSize: 11, fontFamily: 'monospace', color: TC.ctrlText, opacity: 0.8 }}>
              {t('neural.arcadeBest')} {arcade.best[arcade.ship]}
            </span>
          </>
        )}
      </div>
      {arcade.on && (
        <span style={{ fontSize: 10, fontFamily: 'monospace', color: TC.hudText, opacity: 0.6 }}>
          {t('neural.arcadeFictional')}
        </span>
      )}
    </div>
  );
}
