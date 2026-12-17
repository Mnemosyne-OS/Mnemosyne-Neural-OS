// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RetainModule — « Ce qu'il faut retenir » (doc 282 §6.3): three to five
 * points written by the model the person chose in Settings, each with the
 * groups it sums up, and « → Pour toi » when the memory answered.
 *
 * Written on a click, never on its own. The cost line says what the pass
 * cost, measured from the call journal. A point keeps its sources: a click on
 * one opens the first article it sums up.
 *
 * @module widgets/agenda/myDay/RetainModule
 */
import { useEffect } from 'react';
import { Sparkles } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import CostLine from '../../../model/CostLine';
import type { FrozenModule, MyDayModule } from '../../../../../../shared/myDay/myDayTypes';
import type { HeadlineGroup } from './watchModel';
import { useWatchDay } from './watchDay';
import { CreditPacks } from '../../wallet/CreditPacks';
import { openLink } from './ItemRow';
import ModuleFrame, { type FrameActions } from './ModuleFrame';

export default function RetainModule({ module, day, groups, frame, first, last, report, onWrite }: {
  module: MyDayModule;
  day: string;
  groups: readonly HeadlineGroup[];
  frame?: FrameActions;
  first?: boolean;
  last?: boolean;
  report: (frozen: FrozenModule) => void;
  onWrite?: () => void;
}) {
  const { t } = useI18n();
  const watch = useWatchDay(day);
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const title = t('myDay.mod.retain');

  useEffect(() => {
    report({
      id: module.id, type: module.type, title,
      lines: (watch.retain ?? []).map((p) => ({
        text: p.text, key: JSON.stringify(p.keys),
        ...(p.forYou ? { note: p.forYou.vault ? `${p.forYou.vault} : ${p.forYou.excerpt}` : p.forYou.excerpt } : {}),
      })),
    });
  }, [watch.retain, module.id, module.type, title, report]);

  return (
    <ModuleFrame module={module} title={title} frame={frame} first={first} last={last}
      actions={onWrite && (
        <button type="button" className="my-day-icon-btn" disabled={watch.running !== null || groups.length === 0}
          aria-label={t('myDay.retain.write')} title={t('myDay.retain.write')} data-testid="my-day-retain-write" onClick={onWrite}>
          <Sparkles size={16} aria-hidden="true" className={watch.running === 'retain' ? 'my-day-spin' : undefined} />
        </button>
      )}>
      {watch.running === 'retain' && <p className="my-day-note" data-testid="my-day-retain-running">{t('myDay.retain.running')}</p>}
      {!watch.retain && watch.running !== 'retain' && (
        <p className="my-day-note" data-testid="my-day-retain-empty">
          {groups.length === 0 ? t('myDay.retain.noNews') : t('myDay.retain.notYet')}
        </p>
      )}
      {watch.retain && watch.retain.length === 0 && <p className="my-day-note">{t('myDay.retain.none')}</p>}
      {watch.retain && watch.retain.length > 0 && (
        <ul className="my-day-items" data-testid="my-day-retain-points">
          {watch.retain.map((p, i) => {
            const firstLink = p.keys.map((k) => byKey.get(k)?.articles[0]?.item.link).find(Boolean);
            return (
              <li key={i} className="my-day-row">
                {firstLink
                  ? <button type="button" className="my-day-row-title" onClick={() => openLink(firstLink)}>{p.text}</button>
                  : <span className="my-day-row-title is-plain">{p.text}</span>}
                {p.forYou && (
                  <div className="my-day-verdict" data-testid="my-day-for-you">
                    {p.forYou.vault ? t('myDay.retain.forYou', { vault: p.forYou.vault }) : t('myDay.retain.forYouEarlier')} {p.forYou.excerpt}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {watch.withheld > 0 && <p className="my-day-more">{t('myDay.retain.withheld', { count: watch.withheld })}</p>}
      {watch.retainCost && <CostLine cost={watch.retainCost} testId="my-day-retain-cost" />}
      {watch.error && watch.running === null && <p className="my-day-error">{watch.error}</p>}
      {/* Refused for want of credit: the packs right under the error. */}
      {watch.credit?.pass === 'retain' && watch.running === null && (
        <div data-testid="my-day-credit-packs"><CreditPacks /></div>
      )}
    </ModuleFrame>
  );
}
