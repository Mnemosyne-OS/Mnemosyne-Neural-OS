// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MascotRightsSettings — which agent moments send chubi onto the board, and
 * how many (doc 265 §6).
 *
 * One row per moment (waiting, finished, working): the levels that moment
 * offers, one sentence on what the chosen level does, and « Try », which
 * sends a short test band at once. Above them, « My band » (ChubiBandPicker):
 * which chubi come.
 *
 * @module settings/pages/MascotRightsSettings
 */
import { Play, Smile } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn, panelCard } from '../panelStyles';
import {
  LEVELS_OF,
  MASCOT_SOURCES,
  askMascotTest,
  useMascotRights,
  writeMascotRight,
  type MascotLevel,
  type MascotSource,
} from '../../../lib/mascotRights';
import { ChosenMark } from './appearance/ChosenMark';
import ChubiBandPicker from './ChubiBandPicker';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

const SOURCE_KEY: Record<MascotSource, string> = {
  'agent-waiting': 'settings.notifications.mascotAgentWaiting',
  'agent-done': 'settings.notifications.mascotAgentDone',
  'agent-working': 'settings.notifications.mascotAgentWorking',
};

const LEVEL_KEY: Record<MascotLevel, string> = {
  off: 'settings.notifications.mascotLevelOff',
  single: 'settings.notifications.mascotLevelSingle',
  swarm: 'settings.notifications.mascotLevelSwarm',
};

/** One sentence under the chips: what the chosen level does on the board. */
const LEVEL_HINT_KEY: Record<MascotLevel, string> = {
  off: 'settings.notifications.mascotLevelHintOff',
  single: 'settings.notifications.mascotLevelHintSingle',
  swarm: 'settings.notifications.mascotLevelHintSwarm',
};

const chip = (on: boolean): React.CSSProperties => ({
  ...panelBtn,
  display: 'inline-flex', alignItems: 'center', gap: 6,
  borderColor: on ? CHOSEN_BORDER : 'var(--border-subtle)',
  color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
  background: on ? CHOSEN_FILL : 'var(--bg-surface)',
});

export default function MascotRightsSettings(): JSX.Element {
  const { t } = useI18n();
  const rights = useMascotRights();

  return (
    <div style={panelCard} data-testid="mascot-rights-settings">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ display: 'flex', color: 'var(--text-secondary)' }}><Smile size={14} /></span>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{t('settings.notifications.mascotsTitle')}</span>
      </div>

      <ChubiBandPicker />

      {MASCOT_SOURCES.map((source) => (
        <div key={source} style={{ padding: '8px 0', display: 'flex', flexDirection: 'column', gap: 6, borderBottom: '1px solid var(--border-subtle)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>{t(SOURCE_KEY[source])}</span>
            <button
              type="button"
              disabled={rights[source] === 'off'}
              onClick={() => askMascotTest(source)}
              style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 5, opacity: rights[source] === 'off' ? 0.5 : 1 }}
            >
              <Play size={11} /> {t('settings.notifications.mascotTest')}
            </button>
          </div>
          <div role="radiogroup" aria-label={t(SOURCE_KEY[source])} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {LEVELS_OF[source].map((level) => {
              const on = rights[source] === level;
              return (
                <button key={level} type="button" role="radio" aria-checked={on} onClick={() => writeMascotRight(source, level)} style={chip(on)}>
                  {on && <ChosenMark inline />}
                  {t(LEVEL_KEY[level])}
                </button>
              );
            })}
          </div>
          <span data-testid={`mascot-level-hint-${source}`} style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {t(LEVEL_HINT_KEY[rights[source]])}
          </span>
        </div>
      ))}
    </div>
  );
}
