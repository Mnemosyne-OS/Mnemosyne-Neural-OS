// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * What a remote agent may do, as tiles: the memory groups, the driving level
 * (doc 167 §11) in four steps, then files and making media, and Full control.
 * Used twice: for the default every new agent gets, and for one connected
 * agent's own setting (§12). Each change hands the whole new group list to
 * `onChange`.
 *
 * 2026-11-27: the boxes and radios became icon tiles (Tony, on the page: a
 * wall of text with no hierarchy). The native inputs are still there, hidden
 * inside each tile, so the radio and checkbox roles and the keyboard stay; the
 * long sentences moved to the tooltip.
 */
import { BookOpen, Coins, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { button } from '../web/webStyles';
import { DRIVE_LEVELS, driveLevelOf, fullControl, withDriveLevel } from './remoteDriveLevel';
import { EXTRA_GROUPS, MEMORY_GROUPS, WIDE_GROUPS, isFullControl } from './remoteAgentRights';
import { LEVEL_ICONS, LEVEL_TITLES, RIGHT_ICONS, RIGHT_TITLES } from './remoteAgentIcons';
import './remoteAgents.css';

const ICON = 14;

export default function RemoteAgentGroups({ groups, busy, onChange, testPrefix }: {
  groups: readonly string[];
  busy: boolean;
  onChange: (groups: string[]) => void;
  /** Prefix of the test ids and of the radio name, unique per instance on the page. */
  testPrefix: string;
}): JSX.Element {
  const { t } = useI18n();
  const toggle = (group: string): void => onChange(groups.includes(group) ? groups.filter((g) => g !== group) : [...groups, group]);
  const level = driveLevelOf(groups);
  const levelIndex = DRIVE_LEVELS.indexOf(level);

  /** One checkbox tile: icon, short name, the long sentence in the tooltip, a mark when it costs or reaches wide. */
  const tile = (g: string, testId?: string): JSX.Element => {
    const Icon = RIGHT_ICONS[g] ?? BookOpen;
    const on = groups.includes(g);
    const wide = WIDE_GROUPS.has(g);
    const credits = g === 'create';
    const title = [t(RIGHT_TITLES[g] ?? g), wide ? t('remoteAgents.wideGroup') : null, credits ? t('remoteAgents.createCredits') : null].filter(Boolean).join(' · ');
    return (
      <label key={g} className={`ra-tile${on ? ' chosen' : ''}`} title={title}>
        <input className="ra-hidden-input" type="checkbox" disabled={busy} checked={on} onChange={() => toggle(g)} aria-label={title} data-testid={testId} />
        <Icon size={ICON} aria-hidden />
        {t(`remoteAgents.right.${g}`)}
        {wide && <TriangleAlert size={12} className="ra-mark" aria-hidden />}
        {credits && <Coins size={12} className="ra-mark" aria-hidden />}
      </label>
    );
  };

  return (
    <>
      <div className="ra-block" data-testid={`${testPrefix}-groups`}>
        <span className="ra-block-label">{t('remoteAgents.memoryLabel')}</span>
        <div className="ra-tiles">{MEMORY_GROUPS.map((g) => tile(g))}</div>
      </div>

      {/* Driving the OS (doc 167 §11): one level, cumulative, so the steps under the chosen one are lit too. */}
      <div className="ra-block">
        <span className="ra-block-label" id={`${testPrefix}-drive-label`}>{t('remoteAgents.driveLabel')}</span>
        <div role="radiogroup" aria-labelledby={`${testPrefix}-drive-label`} className="ra-seg" data-testid={`${testPrefix}-drive`}>
          {DRIVE_LEVELS.map((lvl, i) => {
            const Icon = LEVEL_ICONS[lvl];
            const cls = lvl === level ? ' chosen' : (i > 0 && i < levelIndex ? ' within' : '');
            return (
              <label key={lvl} className={cls.trim()} title={t(LEVEL_TITLES[lvl])}>
                <input className="ra-hidden-input" type="radio" name={`${testPrefix}-drive`} disabled={busy} checked={level === lvl} onChange={() => onChange(withDriveLevel(groups, lvl))} aria-label={t(LEVEL_TITLES[lvl])} />
                <Icon size={ICON} aria-hidden />
                {t(`remoteAgents.level.${lvl}`)}
              </label>
            );
          })}
        </div>
      </div>

      {/* Files (doc 167 §13) and making media, which spends credits (§11.2). */}
      <div className="ra-block">
        <span className="ra-block-label">{t('remoteAgents.extrasLabel')}</span>
        <div className="ra-tiles">{EXTRA_GROUPS.map((g) => tile(g, `${testPrefix}-${g}`))}</div>
      </div>

      <div>
        <button
          type="button"
          disabled={busy || isFullControl(groups)}
          onClick={() => onChange(fullControl(groups))}
          title={t('remoteAgents.driveHint')}
          style={{ ...button, padding: '5px 12px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          data-testid={`${testPrefix}-full`}
        >
          <ShieldCheck size={ICON} aria-hidden />
          {t('remoteAgents.fullControl')}
        </button>
      </div>
    </>
  );
}
