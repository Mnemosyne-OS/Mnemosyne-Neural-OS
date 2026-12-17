// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The vaults a remote agent reads (doc 167 §3 rule 3), as chips: the chosen
 * ones with a removal each, and a search that proposes the others. Replaced a
 * wall of about a hundred boxes (Tony, 27/11/2026).
 *
 * The write vault is always readable: it shows as a locked chip, never as a
 * choice. A chosen vault main no longer offers keeps its chip (by its token),
 * so it can still be removed. The offer comes from main and never holds a
 * MAXIMUM vault.
 */
import { useId, useState } from 'react';
import { Lock, Plus, Search, X } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { matchVaults } from './remoteAgentRights';
import './remoteAgents.css';

/** Chips shown before « +N »: a hundred chosen vaults must not rebuild the wall. */
const CHIPS_SHOWN = 12;
/** Vaults a search proposes at once. */
const PROPOSED = 8;

export default function RemoteVaultPicker({ chosen, offer, writeVault, busy, onChange, testPrefix }: {
  /** The chosen vaults, the write vault left out. */
  chosen: readonly string[];
  offer: ReadonlyArray<{ token: string; name: string }>;
  writeVault: string;
  busy: boolean;
  onChange: (next: string[]) => void;
  testPrefix: string;
}): JSX.Element {
  const { t } = useI18n();
  const labelId = useId();
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [all, setAll] = useState(false);

  const nameOf = (token: string): string => offer.find((v) => v.token === token)?.name ?? token;
  const writeName = nameOf(writeVault);
  const shown = all ? chosen : chosen.slice(0, CHIPS_SHOWN);
  const hidden = chosen.length - shown.length;
  const proposed = (focused || query.trim() !== '')
    ? matchVaults(offer, query, new Set([...chosen, writeVault]), PROPOSED)
    : [];

  const add = (token: string): void => {
    onChange([...chosen, token]);
    setQuery('');
  };
  const remove = (token: string): void => onChange(chosen.filter((v) => v !== token));
  const count = chosen.length + 1;

  return (
    <div className="ra-block">
      <span className="ra-block-label" id={labelId}>
        {t('remoteAgents.readLabel')}{' · '}
        <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>{count === 1 ? t('remoteAgents.vaultsOne') : t('remoteAgents.vaultsMany', { n: count })}</span>
      </span>
      <div className="ra-chips">
        <span className="ra-chip locked" title={t('remoteAgents.writeAlways')} data-testid={`${testPrefix}-write-chip`}>
          <Lock size={11} aria-hidden />
          <span>{writeName}</span>
        </span>
      </div>
      <div
        className="ra-block"
        data-testid={`${testPrefix}-reads`}
        aria-labelledby={labelId}
        role="group"
        // Focus is followed on the whole block: Tab from the field to a proposal keeps the list open.
        onFocus={() => setFocused(true)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      >
        {chosen.length > 0 && (
          <div className="ra-chips">
            {shown.map((token) => (
              <span key={token} className="ra-chip" data-testid={`${testPrefix}-read-${token}`}>
                <span>{nameOf(token)}</span>
                <button type="button" disabled={busy} onClick={() => remove(token)} aria-label={t('remoteAgents.vaultRemove', { vault: nameOf(token) })} title={t('remoteAgents.vaultRemove', { vault: nameOf(token) })}>
                  <X size={12} aria-hidden />
                </button>
              </span>
            ))}
            {(hidden > 0 || all) && chosen.length > CHIPS_SHOWN && (
              <button type="button" className="ra-chip-more" onClick={() => setAll(!all)}>
                {all ? t('remoteAgents.vaultLess') : `+${hidden}`}
              </button>
            )}
          </div>
        )}
        <label className="ra-search">
          <Search size={13} aria-hidden />
          <input
            type="search"
            value={query}
            disabled={busy}
            placeholder={t('remoteAgents.vaultSearch')}
            aria-label={t('remoteAgents.vaultSearch')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && proposed[0]) { e.preventDefault(); add(proposed[0].token); }
              if (e.key === 'Escape') setQuery('');
            }}
            data-testid={`${testPrefix}-search`}
          />
        </label>
        {proposed.length > 0 && (
          // mousedown keeps the focus in the field, so a click lands before the list closes.
          <div className="ra-suggest" onMouseDown={(e) => e.preventDefault()}>
            {proposed.map((v) => (
              <button key={v.token} type="button" disabled={busy} onClick={() => add(v.token)} aria-label={t('remoteAgents.vaultAdd', { vault: v.name })}>
                <Plus size={12} aria-hidden />
                {v.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
