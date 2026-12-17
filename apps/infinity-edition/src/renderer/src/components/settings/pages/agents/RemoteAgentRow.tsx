// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * One connected remote agent as a card (doc 167 §12): its name, what it may do
 * as pictos, whether it follows the default or has a setting of its own, and a
 * removal. Choosing its own setting starts from a copy of the default, so
 * nothing changes until a tile is touched.
 *
 * 2026-11-27 (Tony, after connecting Nod): the row was a name, a drop-down and
 * a hundred boxes. The card says at a glance what the agent can do, the mode is
 * two visible tiles, and two agents of the same name are told apart by the end
 * of their client id and their last call, both read from what main already
 * sends.
 */
import { useState } from 'react';
import { Bot, ChevronDown, Library, MousePointerClick, SlidersHorizontal, Trash2, Users } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import type { DriveLevel } from './remoteDriveLevel';
import RemoteAgentGroups from './RemoteAgentGroups';
import RemoteVaultPicker from './RemoteVaultPicker';
import { LEVEL_ICONS, LEVEL_TITLES, RIGHT_ICONS, RIGHT_TITLES } from './remoteAgentIcons';
import { rightsOf, shortClientId } from './remoteAgentRights';
import './remoteAgents.css';

type ConfigPatch = Parameters<Window['mnemo']['remoteAgents']['setConfig']>[0];

/** Shown only when on: rarer than read, write, drive and create, which are always shown. */
const EXTRA_RIGHTS = ['review', 'deposit', 'crossVault', 'developer'] as const;

export default function RemoteAgentRow({ client, setting, defaults, offer, writeVault, busy, showId, lastCallAgo, onSave, onRevoke }: {
  client: { clientId: string; clientName: string | null };
  /** Its own setting, or undefined when it follows the default. */
  setting: { groups: string[]; readVaults: string[] } | undefined;
  /** The default: what a new agent gets, and where an own setting starts from. */
  defaults: { groups: string[]; readVaults: string[] };
  offer: ReadonlyArray<{ token: string; name: string }> | null;
  writeVault: string;
  busy: boolean;
  /** Another agent has the same name: the end of the client id tells them apart. */
  showId: boolean;
  /** « 2 min » since its last call in the journal, or null when the journal holds none. */
  lastCallAgo: string | null;
  onSave: (patch: ConfigPatch) => void;
  onRevoke: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const id = client.clientId;
  const prefix = `remote-agent-${id}`;
  const save = (next: { groups: string[]; readVaults: string[] }): void => onSave({ agent: { clientId: id, groups: next.groups, readVaults: next.readVaults } });
  const effective = setting ?? defaults;
  const name = client.clientName ?? id;

  const chooseOwn = (): void => {
    if (setting) return;
    setOpen(true);
    save(defaults);
  };
  const chooseDefault = (): void => {
    if (!setting) return;
    setOpen(false);
    onSave({ agent: { clientId: id, reset: true } });
  };

  return (
    <div className={`ra-agent${setting ? ' own' : ''}`} data-testid={prefix}>
      <div className="ra-agent-head">
        <span className="ra-avatar" aria-hidden><Bot size={18} /></span>
        <div className="ra-agent-name">
          <strong title={id}>{name}</strong>
          {(showId || lastCallAgo) && (
            <span className="ra-agent-meta" data-testid={`${prefix}-meta`}>
              {showId && <code title={id}>#{shortClientId(id)}</code>}
              {lastCallAgo && <span>{t('remoteAgents.ago', { ago: lastCallAgo })}</span>}
            </span>
          )}
        </div>
        {setting && (
          <button type="button" className="ra-icon-btn" aria-expanded={open} aria-label={t('remoteAgents.agentEdit')} title={t('remoteAgents.agentEdit')} onClick={() => setOpen(!open)} data-testid={`${prefix}-edit`}>
            <ChevronDown size={16} aria-hidden />
          </button>
        )}
        <button type="button" className="ra-icon-btn danger" onClick={onRevoke} aria-label={t('remoteAgents.revoke')} title={t('remoteAgents.revoke')}>
          <Trash2 size={15} aria-hidden />
        </button>
      </div>

      <RightsSummary groups={effective.groups} vaults={effective.readVaults.filter((v) => v !== writeVault).length + 1} testId={`${prefix}-summary`} />

      <div role="radiogroup" aria-label={name} className="ra-seg" data-testid={`${prefix}-mode`}>
        <label className={setting ? '' : 'chosen'}>
          <input className="ra-hidden-input" type="radio" name={`${prefix}-mode`} disabled={busy} checked={!setting} onChange={chooseDefault} data-testid={`${prefix}-mode-default`} />
          <Users size={13} aria-hidden />
          {t('remoteAgents.modeDefault')}
        </label>
        <label className={setting ? 'chosen' : ''}>
          <input className="ra-hidden-input" type="radio" name={`${prefix}-mode`} disabled={busy} checked={!!setting} onChange={chooseOwn} data-testid={`${prefix}-mode-own`} />
          <SlidersHorizontal size={13} aria-hidden />
          {t('remoteAgents.modeOwn')}
        </label>
      </div>

      {setting && open && (
        <div className="ra-editor">
          <RemoteAgentGroups groups={setting.groups} busy={busy} testPrefix={prefix} onChange={(groups) => save({ groups, readVaults: setting.readVaults })} />
          {offer ? (
            <RemoteVaultPicker
              chosen={setting.readVaults.filter((v) => v !== writeVault)}
              offer={offer}
              writeVault={writeVault}
              busy={busy}
              testPrefix={prefix}
              // A stored list that names the write vault keeps it: the picker only changes the chosen ones.
              onChange={(readVaults) => save({ groups: setting.groups, readVaults: setting.readVaults.includes(writeVault) ? [writeVault, ...readVaults] : readVaults })}
            />
          ) : <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('remoteAgents.loading')}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * What an agent may do, at a glance: read, write, driving and create always
 * shown, lit or faded; the rarer rights only when on; and how many vaults it
 * reads, the write vault included.
 */
function RightsSummary({ groups, vaults, testId }: { groups: readonly string[]; vaults: number; testId: string }): JSX.Element {
  const { t } = useI18n();
  const rights = rightsOf(groups);
  const picto = (g: string): JSX.Element => {
    const Icon = RIGHT_ICONS[g] ?? Library;
    const on = rights[g as keyof typeof rights] === true;
    const warn = g === 'create' || g === 'crossVault' || g === 'developer';
    return (
      <span key={g} className={`ra-picto${on ? ' on' : ''}${warn ? ' warn' : ''}`} title={t(RIGHT_TITLES[g] ?? g)} data-right={g} data-on={on}>
        <Icon size={13} aria-hidden />
        {t(`remoteAgents.right.${g}`)}
      </span>
    );
  };
  const level: DriveLevel = rights.drive;
  const LevelIcon = level === 'none' ? MousePointerClick : LEVEL_ICONS[level];
  return (
    <div className="ra-summary" data-testid={testId}>
      {picto('read')}
      {picto('write')}
      <span className={`ra-picto${level !== 'none' ? ' on' : ''}`} title={`${t('remoteAgents.driveLabel')} · ${t(LEVEL_TITLES[level])}`} data-right="drive" data-level={level}>
        <LevelIcon size={13} aria-hidden />
        {t(`remoteAgents.level.${level === 'none' ? 'drive' : level}`)}
      </span>
      {picto('create')}
      {EXTRA_RIGHTS.filter((g) => rights[g]).map(picto)}
      <span className="ra-picto count">
        <Library size={13} aria-hidden />
        {vaults === 1 ? t('remoteAgents.vaultsOne') : t('remoteAgents.vaultsMany', { n: vaults })}
      </span>
    </div>
  );
}
