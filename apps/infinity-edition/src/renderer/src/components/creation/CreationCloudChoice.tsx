// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreationCloudChoice.tsx — under the creation prompt: which roles (plan, sections,
 * retries) go to the person's cloud model instead of a local one, and which model of
 * that provider. Unticked, a role stays on the machine's measured local model.
 * « Cloud » itself sends all three at once (or brings them back): the usual case.
 *
 * The provider is the one active in Settings › API: its models come from the same
 * listing the settings' picker uses (`model.listCloudModels`). A cloud role bills the
 * person, so the line says « paid » as soon as one is ticked.
 *
 * The model field opens a list of its own (not a datalist, which can show neither a price
 * nor a star): text models only, the price per million tokens the provider publishes,
 * and the person's starred models on top (cloudModelList).
 */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { CLOUD_ROLES, DEFAULT_CAP_USD, MAX_CAP_USD, SERVER_PICKS_MODEL, toggleAll, toggleRole, type CloudPick } from './creationCloudModel';
import { formatContext, formatUsd, readFavorites, toggleFavorite, visibleModels, type CloudModelRow } from './cloudModelList';

export interface CreationCloudChoiceProps {
  /** The active cloud provider, null when none is set (the tiles stay off). */
  provider: string | null;
  /** The pick on that provider (creationCloudModel.pickOn): its model was typed for it. */
  pick: CloudPick;
  /** A tile clicked or the model typed: the new pick, to keep. */
  onChange(pick: CloudPick): void;
  /** True while a creation starts or runs: its routes are fixed by then. */
  disabled?: boolean;
}

/** `unlisted`: the provider lists no models (UNSUPPORTED), which is no error: the id is typed by hand. */
type Listing = { state: 'idle' | 'loading' | 'ready' | 'unlisted' | 'error'; models: CloudModelRow[]; error?: string };

type Translate = ReturnType<typeof useI18n>['t'];

/** Reads the provider's models into the listing; returns what stops a late answer. */
function loadListing(provider: string, setListing: (v: Listing) => void): (() => void) | undefined {
  let alive = true;
  const call = window.mnemo?.model?.listCloudModels;
  if (typeof call !== 'function') {
    setListing({ state: 'error', models: [], error: 'window.mnemo.model.listCloudModels' });
    return;
  }
  setListing({ state: 'loading', models: [] });
  withIpcTimeout(call(provider), 'model.listCloudModels')
    .then((res) => {
      if (!alive) return;
      if (res?.success) setListing({ state: 'ready', models: res.models });
      else if (res?.code === 'UNSUPPORTED') setListing({ state: 'unlisted', models: [] });
      else {
        // The provider's own words stay in the log; the line says the code, not English prose.
        console.warn('[CREATION] cloud models not listed:', res?.error);
        setListing({ state: 'error', models: [], error: res?.code ?? 'EMPTY' });
      }
    })
    .catch((err: unknown) => {
      console.warn('[CREATION] cloud models unreadable:', err);
      if (alive) setListing({ state: 'error', models: [], error: err instanceof Error ? err.message : String(err) });
    });
  return () => { alive = false; };
}

/** What the parts of the row read. */
interface CloudChoiceView {
  t: Translate;
  provider: string | null;
  pick: CloudPick;
  onChange: CreationCloudChoiceProps['onChange'];
  disabled?: boolean;
  allCloud: boolean;
  listId: string;
  listOpen: boolean;
  active: number;
  shown: CloudModelRow[];
  listing: Listing;
  typed: boolean;
  setOpen: (v: boolean) => void;
  setActive: (v: number) => void;
  onKey: (e: KeyboardEvent<HTMLInputElement>) => void;
  choose: (id: string) => void;
  favorites: string[];
  setFavorites: (v: string[]) => void;
  priceOf: (m: CloudModelRow) => { text: string; title: string } | null;
}

/** « Cloud » for all three roles, then one tile per role. */
function tiles(view: CloudChoiceView): JSX.Element {
  const { t, provider, pick, onChange, disabled, allCloud } = view;
  return (
    <>
      {/* All or nothing in one click: the usual case. The tiles stay for a mix. */}
      <button
        type="button" className={`cs-cloud-tile cs-cloud-all${allCloud ? ' chosen' : ''}`} aria-pressed={allCloud}
        disabled={disabled || !provider}
        title={provider ? t('creation.cloudChoice.allTitle', { provider }) : t('creation.cloudChoice.none')}
        onClick={() => onChange(toggleAll(pick))}
      >
        {t('creation.cloudChoice.label')}
      </button>
      {CLOUD_ROLES.map((role) => {
        const on = !!provider && pick.roles.includes(role);
        return (
          <button
            key={role} type="button" className={`cs-cloud-tile${on ? ' chosen' : ''}`} aria-pressed={on}
            disabled={disabled || !provider}
            title={provider ? t('creation.cloudChoice.title', { provider }) : t('creation.cloudChoice.none')}
            onClick={() => onChange(toggleRole(pick, role))}
          >
            {t(`creation.role.${role}`)}
          </button>
        );
      })}
    </>
  );
}

/** The model field and its own list: prices, context windows, stars. */
function modelBox(view: CloudChoiceView): JSX.Element {
  const { t, provider, pick, onChange, disabled, listId, listOpen, active, shown, listing, setOpen, setActive, onKey, choose, favorites, setFavorites, priceOf } = view;
  return (
    <div
      className="cs-cloud-model-box"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <input
        className="cs-cloud-model" value={pick.model} maxLength={200} spellCheck={false}
        disabled={disabled}
        role="combobox" aria-expanded={listOpen} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={listOpen && active >= 0 && shown[active] ? `${listId}-${active}` : undefined}
        aria-busy={listing.state === 'loading'}
        placeholder={t('creation.cloudChoice.modelDefault')}
        aria-label={t('creation.cloudChoice.model')}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={onKey}
        onChange={(e) => { onChange({ ...pick, model: e.target.value }); setOpen(true); setActive(-1); }}
      />
      {listOpen && (
        <ul className="cs-cloud-list" id={listId} role="listbox">
          {shown.length === 0 && <li className="cs-cloud-none">{t('creation.cloudChoice.noMatch')}</li>}
          {shown.map((m, i) => {
            const starred = favorites.includes(m.id);
            const price = priceOf(m);
            return (
              <li
                key={m.id} id={`${listId}-${i}`} role="option"
                aria-selected={m.id === pick.model}
                className={`cs-cloud-option${i === active ? ' active' : ''}${m.id === pick.model ? ' chosen' : ''}`}
                title={m.label}
                // Keeps the focus in the field, so the list does not close before the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(m.id)}
              >
                <button
                  type="button" tabIndex={-1} className={`cs-cloud-star${starred ? ' on' : ''}`} aria-pressed={starred}
                  aria-label={t(starred ? 'creation.cloudChoice.unstar' : 'creation.cloudChoice.star', { model: m.id })}
                  onClick={(e) => { e.stopPropagation(); if (provider) setFavorites(toggleFavorite(provider, m.id)); }}
                >
                  {starred ? '★' : '☆'}
                </button>
                <span className="cs-cloud-id">{m.id}</span>
                {m.contextTokens !== undefined && (
                  <span className="cs-cloud-ctx" title={t('creation.cloudChoice.contextTitle', { tokens: m.contextTokens })}>{formatContext(m.contextTokens)}</span>
                )}
                {price && <span className="cs-cloud-price" title={price.title}>{price.text}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The cap of one job, « paid », and why the models could not be listed. */
// `provider` comes narrowed: the row shows this part only once a provider is set.
function capAndStatus(view: CloudChoiceView, provider: string): JSX.Element {
  const { t, pick, onChange, disabled, typed, listing } = view;
  return (
    <>
      {/* The most one job (plan, build, change) may spend; empty = the default. */}
      <input
        className="cs-cloud-cap" type="number" min={0.1} max={MAX_CAP_USD} step={0.5} inputMode="decimal"
        value={pick.capUsd ?? ''} disabled={disabled}
        placeholder={String(DEFAULT_CAP_USD)}
        aria-label={t('creation.cloudChoice.cap')} title={t('creation.cloudChoice.capTitle', { usd: DEFAULT_CAP_USD })}
        onChange={(e) => {
          const n = e.target.value === '' ? undefined : Number(e.target.value);
          const { capUsd: _old, ...rest } = pick;
          onChange(n === undefined || !Number.isFinite(n) ? rest : { ...rest, capUsd: n });
        }}
      />
      <span className="cs-cloud-paid">{t('creation.cloudChoice.paid', { provider })}</span>
      {typed && listing.state === 'error' && (
        <span className="cs-muted cs-small" role="status">{t('creation.cloudChoice.listError', { error: listing.error ?? '' })}</span>
      )}
    </>
  );
}

export default function CreationCloudChoice({ provider, pick, onChange, disabled }: CreationCloudChoiceProps) {
  const { t } = useI18n();
  const listId = useId();
  const [listing, setListing] = useState<Listing>({ state: 'idle', models: [] });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [favorites, setFavorites] = useState<string[]>([]);
  const anyCloud = !!provider && pick.roles.length > 0;
  const allCloud = !!provider && pick.roles.length === CLOUD_ROLES.length;
  // Mnemosyne Cloud picks the model server-side: there is nothing to type.
  const typed = !!provider && !SERVER_PICKS_MODEL.includes(provider);

  // The provider's models, read once a role goes to the cloud: the same listing as Settings › API.
  useEffect(() => {
    if (!anyCloud || !provider || !typed) return;
    return loadListing(provider, setListing);
  }, [anyCloud, provider, typed]);

  // The stars belong to one provider: read again when it changes.
  useEffect(() => { setFavorites(provider ? readFavorites(provider) : []); }, [provider]);

  const shown = visibleModels(listing.models, favorites, pick.model);
  const listOpen = open && !disabled && listing.state === 'ready';

  const choose = (id: string) => {
    onChange({ ...pick, model: id });
    setOpen(false);
    setActive(-1);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (shown.length ? (i + step + shown.length) % shown.length : -1));
      return;
    }
    if (e.key === 'Enter' && listOpen && active >= 0 && shown[active]) {
      e.preventDefault();
      choose(shown[active].id);
    }
  };

  const priceOf = (m: CloudModelRow): { text: string; title: string } | null => {
    if (m.priceInPerM === undefined || m.priceOutPerM === undefined) return null;
    if (m.priceInPerM === 0 && m.priceOutPerM === 0) return { text: t('creation.cloudChoice.free'), title: t('creation.cloudChoice.free') };
    const prices = { in: formatUsd(m.priceInPerM), out: formatUsd(m.priceOutPerM) };
    return { text: t('creation.cloudChoice.price', prices), title: t('creation.cloudChoice.priceTitle', prices) };
  };

  const view: CloudChoiceView = {
    t, provider, pick, onChange, disabled, allCloud, listId, listOpen, active, shown, listing, typed,
    setOpen, setActive, onKey, choose, favorites, setFavorites, priceOf,
  };

  return (
    <div className="cs-cloud-row" role="group" aria-label={t('creation.cloudChoice.label')}>
      {tiles(view)}
      {/* anyCloud already implies a provider; the second test narrows its type. */}
      {anyCloud && provider && (
        <>
          {typed && modelBox(view)}
          {capAndStatus(view, provider)}
        </>
      )}
    </div>
  );
}
