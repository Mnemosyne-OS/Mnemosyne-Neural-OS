// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BoardModules — the modules of the My Day screen that read what is already on
 * this machine (doc 282 §4.2, §4.4, §8.2):
 *   - `appCard`: a card an app published on the cockpit (doc 110), read from
 *     the cockpit store; the app's name comes from its module id, never from
 *     the card;
 *   - `favorites`: the ★ list, newest first.
 *
 * @module widgets/agenda/myDay/BoardModules
 */
import { useEffect } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { useCockpit } from '../../../canvas/cockpit/cockpitStore';
import type { FavoriteItem, FrozenModule, MyDayModule } from '../../../../../../shared/myDay/myDayTypes';
import ItemRow from './ItemRow';
import ModuleFrame, { type FrameActions } from './ModuleFrame';

/** A cockpit module id as a person reads it: the last part, without the npm scope. */
export function appName(sourceId: string): string {
  return sourceId.replace(/^@[^/]+\//, '').replace(/^.*\//, '');
}

export function AppCardModule({ module, frame, first, last, report }: {
  module: MyDayModule; frame: FrameActions; first: boolean; last: boolean; report: (f: FrozenModule) => void;
}) {
  const { t } = useI18n();
  const cockpit = useCockpit();
  const sourceId = module.config.appSource ?? '';
  const src = cockpit.sources[sourceId];
  const title = t('myDay.mod.appTitle', { app: appName(sourceId) });

  useEffect(() => {
    report({
      id: module.id, type: module.type, title,
      lines: (src?.cards ?? []).flatMap((c) => [{ text: [c.title, c.status].filter(Boolean).join(' · ') }, ...c.lines.map((l) => ({ text: l }))]),
    });
  }, [src, module.id, module.type, title, report]);

  return (
    <ModuleFrame module={module} title={title} frame={frame} first={first} last={last}>
      {!src || src.cards.length === 0
        ? <p className="my-day-note" data-testid="my-day-app-silent">{t('myDay.app.silent')}</p>
        : (
          <ul className="my-day-items">
            {src.cards.map((c) => (
              <li key={c.id} className="my-day-row" data-testid="my-day-app-card">
                <span className="my-day-row-title is-plain">{c.title}</span>
                {c.status && <div className="my-day-row-meta">{c.status}</div>}
                {c.lines.map((l, i) => <div key={i} className="my-day-item">{l}</div>)}
              </li>
            ))}
          </ul>
        )}
    </ModuleFrame>
  );
}

export function FavoritesModule({ module, favorites, frame, first, last, report, onUnstar, vaultName, onChangeVault }: {
  module: MyDayModule; favorites: readonly FavoriteItem[]; frame: FrameActions; first: boolean; last: boolean;
  report: (f: FrozenModule) => void; onUnstar: (key: string) => void;
  /** The vault the next ★ goes to; null = asked at the next ★. */
  vaultName: string | null;
  onChangeVault: () => void;
}) {
  const { t } = useI18n();
  const title = t('myDay.mod.favorites');

  useEffect(() => {
    report({ id: module.id, type: module.type, title, lines: favorites.slice(0, 60).map((f) => ({ text: f.title, key: f.key, ...(f.link ? { link: f.link } : {}), note: f.source })) });
  }, [favorites, module.id, module.type, title, report]);

  return (
    <ModuleFrame module={module} title={title} count={favorites.length ? String(favorites.length) : null} frame={frame} first={first} last={last}>
      {favorites.length === 0
        ? <p className="my-day-note" data-testid="my-day-fav-empty">{t('myDay.fav.empty')}</p>
        : (
          <ul className="my-day-items">
            {favorites.slice(0, 30).map((f) => (
              <ItemRow key={f.key} itemKey={f.key} title={f.title} link={f.link} meta={f.source} when={f.at}
                starred onStar={() => onUnstar(f.key)} />
            ))}
          </ul>
        )}
      {favorites.length > 0 && <p className="my-day-more">{t('myDay.fav.stays')}</p>}
      <p className="my-day-more" data-testid="my-day-fav-vault">
        {vaultName ? t('myDay.fav.vault', { vault: vaultName }) : t('myDay.fav.vaultNone')}{' '}
        <button type="button" className="my-day-link" data-testid="my-day-fav-change" onClick={onChangeVault}>{t('myDay.fav.change')}</button>
      </p>
    </ModuleFrame>
  );
}
