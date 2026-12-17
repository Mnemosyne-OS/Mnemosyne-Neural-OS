// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ArcadeLobby — the arcade's insert-coin screen, centred on the map: the
 * choices are made here, BEFORE a round (field request, 2026-10-07: "on
 * choisit avant de jouer"). Ship, difficulty, sound, then the coin.
 *
 * Nothing fires while it is up (arcadeGame `lobby` phase). Space and Enter put
 * the coin in from the keyboard (useStarPilot); the button does it from the
 * mouse. Its buttons carry ARCADE_PANEL_ATTR: Space on a focused button would
 * otherwise press that button again instead of putting the coin in.
 */
import { ARCADE_PANEL_ATTR, type ArcadeView } from './useStarPilot';
import { SHIP_IDS, type ShipId } from './arcadeGame';
import { DIFFICULTY_IDS, DIFFICULTIES, type DifficultyId } from './arcadeDifficulty';
import { VOLUME_STEPS } from './arcadeSound';
import { ShipIcon } from './arcadeShipIcon';
import type { ThemePalette } from './canvasGraphTypes';

interface Props {
  arcade: ArcadeView;
  onShip: (ship: ShipId) => void;
  onLevel: (level: DifficultyId) => void;
  onMuted: (muted: boolean) => void;
  onVolume: (step: number) => void;
  onCoin: () => void;
  TC: ThemePalette;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function ArcadeLobby({ arcade, onShip, onLevel, onMuted, onVolume, onCoin, TC, t }: Props) {
  // A click leaves no focus behind (see ArcadePanel): Space is the coin key.
  const press = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    fn();
    e.currentTarget.blur();
  };
  const chip = (active: boolean): React.CSSProperties => ({
    fontSize: 12, fontFamily: 'monospace', padding: '5px 10px', borderRadius: 6, cursor: 'pointer',
    border: `1px solid ${active ? 'var(--accent, #00e5ff)' : TC.ctrlBorder}`,
    background: active ? 'var(--accent-soft, rgba(0,229,255,0.15))' : 'transparent',
    color: TC.ctrlText,
  });
  const heading: React.CSSProperties = {
    fontSize: 10, fontFamily: 'monospace', letterSpacing: 2, color: TC.hudText, opacity: 0.7,
    textTransform: 'uppercase', margin: '10px 0 4px',
  };
  const row: React.CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' };
  const spec = DIFFICULTIES[arcade.level];
  return (
    <div
      data-testid="arcade-lobby"
      {...{ [ARCADE_PANEL_ATTR]: '' }}
      role="dialog"
      aria-label={t('neural.arcadeInsertCoin')}
      style={{
        position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 6,
        display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '18px 22px 16px',
        maxWidth: 'calc(100% - 32px)', borderRadius: 12, background: TC.ctrlBg,
        border: `1px solid ${TC.ctrlBorder}`, backdropFilter: 'blur(12px)',
      }}
    >
      <style>{`
        @keyframes mnemo-arcade-coin { 0%, 55% { opacity: 1 } 56%, 100% { opacity: 0.25 } }
        @media (prefers-reduced-motion: reduce) { [data-arcade-coin] { animation: none !important } }
      `}</style>

      <div style={heading}>{t('neural.arcadeLobbyShip')}</div>
      <div style={row}>
        {SHIP_IDS.map(id => (
          <button
            key={id}
            type="button"
            data-testid={`arcade-lobby-ship-${id}`}
            aria-pressed={arcade.ship === id}
            title={t(`neural.arcadeShipHint_${id}`)}
            style={{ ...chip(arcade.ship === id), display: 'flex', alignItems: 'center', gap: 6 }}
            onClick={press(() => onShip(id))}
          >
            <ShipIcon ship={id} />
            {t(`neural.arcadeShip_${id}`)}
          </button>
        ))}
      </div>
      <span style={{ fontSize: 10, fontFamily: 'monospace', color: TC.hudText, opacity: 0.6, marginTop: 3 }}>
        {t(`neural.arcadeShipHint_${arcade.ship}`)} · {t('neural.arcadeBest')} {arcade.best[arcade.ship]}
      </span>

      <div style={heading}>{t('neural.arcadeLobbyLevel')}</div>
      <div style={row}>
        {DIFFICULTY_IDS.map(id => (
          <button
            key={id}
            type="button"
            data-testid={`arcade-lobby-level-${id}`}
            aria-pressed={arcade.level === id}
            style={chip(arcade.level === id)}
            onClick={press(() => onLevel(id))}
          >
            {t(`neural.arcadeLevel_${id}`)}
          </button>
        ))}
      </div>
      <span data-testid="arcade-lobby-level-hint" style={{ fontSize: 10, fontFamily: 'monospace', color: TC.hudText, opacity: 0.6, marginTop: 3 }}>
        {t('neural.arcadeLevelHint', { lives: spec.lives, factor: spec.scoreFactor })}
      </span>

      <div style={heading}>{t('neural.arcadeLobbySound')}</div>
      <div style={row}>
        <button
          type="button"
          data-testid="arcade-lobby-mute"
          aria-pressed={arcade.muted}
          style={chip(arcade.muted)}
          onClick={press(() => onMuted(!arcade.muted))}
        >
          {t('neural.arcadeSoundOff')}
        </button>
        {VOLUME_STEPS.map((_, i) => (
          <button
            key={i}
            type="button"
            data-testid={`arcade-lobby-volume-${i}`}
            aria-pressed={!arcade.muted && arcade.volume === i}
            style={chip(!arcade.muted && arcade.volume === i)}
            onClick={press(() => onVolume(i))}
          >
            {t(`neural.arcadeVolume_${i}`)}
          </button>
        ))}
      </div>

      <button
        type="button"
        data-testid="arcade-insert-coin"
        data-arcade-coin=""
        onClick={press(onCoin)}
        style={{
          marginTop: 16, padding: '8px 22px', borderRadius: 8, cursor: 'pointer', fontFamily: 'monospace',
          fontSize: 18, fontWeight: 700, letterSpacing: 3, color: 'var(--accent, #00e5ff)',
          background: 'transparent', border: '2px solid var(--accent, #00e5ff)',
          animation: 'mnemo-arcade-coin 1.1s steps(1) infinite',
        }}
      >
        {t('neural.arcadeInsertCoin')}
      </button>
      <span style={{ fontSize: 10, fontFamily: 'monospace', color: TC.hudText, opacity: 0.6, marginTop: 6 }}>
        {t('neural.arcadeInsertCoinHint')}
      </span>
    </div>
  );
}
