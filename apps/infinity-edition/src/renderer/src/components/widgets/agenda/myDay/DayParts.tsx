// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DayParts — two pieces of the My Day screen:
 *   - VaultPick: the vault the favourites go to, asked at the first ★ (doc
 *     282 §8.2), kept in main's settings, changed from « Mes favoris »;
 *   - FrozenDayView: a past day as the screen showed it (doc 282 §7). It is
 *     read, never recomputed: an appointment deleted since stays in it.
 *
 * @module widgets/agenda/myDay/DayParts
 */
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import type { FrozenDay, KeptItem } from '../../../../../../shared/myDay/myDayTypes';
import { favoriteVaults, type FavVault } from './favorites';
import ItemRow from './ItemRow';
import { useMasonryGrid } from './useMasonryGrid';

export function VaultPick({ onPick, onClose }: { onPick: (v: FavVault) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [vaults, setVaults] = useState<FavVault[] | string | null>(null);

  useEffect(() => {
    let alive = true;
    void favoriteVaults().then((v) => { if (alive) setVaults(v); });
    return () => { alive = false; };
  }, []);

  return (
    <div className="my-day-dialog" role="dialog" aria-modal="true" aria-label={t('myDay.fav.pick')} data-testid="my-day-vault-pick"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="my-day-dialog-box">
        <header className="my-day-card-head">
          <h2 className="my-day-source">{t('myDay.fav.pick')}</h2>
          <span className="my-day-head-actions">
            <button type="button" className="my-day-icon-btn" aria-label={t('myDay.close')} title={t('myDay.close')} onClick={onClose}>
              <X size={16} aria-hidden="true" />
            </button>
          </span>
        </header>
        {vaults === null && <p className="my-day-note">{t('myDay.reading')}</p>}
        {typeof vaults === 'string' && <p className="my-day-error">{t('myDay.fav.vaultsError', { error: vaults })}</p>}
        {Array.isArray(vaults) && vaults.length === 0 && <p className="my-day-note">{t('myDay.fav.noVault')}</p>}
        {Array.isArray(vaults) && vaults.length > 0 && (
          <div className="my-day-tiles">
            {vaults.map((v) => (
              <button key={v.workspaceId} type="button" className="my-day-tile" data-testid="my-day-vault" onClick={() => onPick(v)}>
                {v.name}{v.protection === 'MAXIMUM' ? ` · ${t('myDay.fav.private')}` : ''}
              </button>
            ))}
          </div>
        )}
        <p className="my-day-more">{t('myDay.fav.pickHint')}</p>
      </div>
    </div>
  );
}

export function FrozenDayView({ day, starred, onStar }: {
  day: FrozenDay;
  starred: ReadonlySet<string>;
  onStar: (item: Omit<KeptItem, 'at'>, on: boolean) => void;
}) {
  const { t } = useI18n();
  const masonryRef = useMasonryGrid();
  return (
    <div className="my-day-grid" data-testid="my-day-frozen" ref={masonryRef}>
      {day.modules.map((m) => (
        <section key={m.id} className={`my-day-card${m.type === 'headlines' || m.type === 'briefing' ? ' my-day-card-full' : ''}`} data-testid={`my-day-frozen-${m.id}`}>
          <header className="my-day-card-head"><h2 className="my-day-source">{m.title}</h2></header>
          {m.lines.length === 0 && <p className="my-day-note">{t('myDay.frozen.emptyModule')}</p>}
          <ul className="my-day-items">
            {m.lines.map((l, i) => {
              const key = l.key && m.type !== 'retain' ? l.key : null;
              const kept: Omit<KeptItem, 'at'> | null = key
                ? { key, title: l.text, source: m.title, ...(l.link ? { link: l.link } : {}), ...(l.topic ? { topic: l.topic } : {}), ...(l.quote ? { quote: l.quote } : {}) }
                : null;
              return (
                <ItemRow key={`${m.id}-${i}`} itemKey={key ?? `${m.id}-${i}`} title={l.text} link={l.link} meta={l.note}
                  verdict={l.verdict === 'touche' && l.topic && l.quote ? { kind: 'touche', topic: l.topic, quote: l.quote } : undefined}
                  starred={key ? starred.has(key) : undefined}
                  onStar={kept ? () => onStar(kept, !starred.has(kept.key)) : undefined} />
              );
            })}
          </ul>
        </section>
      ))}
      {day.cut && day.cut.length > 0 && <p className="my-day-more">{t('myDay.frozen.cut', { modules: day.cut.join(', ') })}</p>}
    </div>
  );
}
