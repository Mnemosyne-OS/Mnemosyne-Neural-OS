// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineSortModelLine — which model answers « Ask the model » and the
 * conversation sort, said where they are pressed.
 *
 * 2026-11-14 (audit SPINE-9): both go through the `spine.sort` task route
 * (`spine:topics:askModel` and `spine:llmScan:*` in main), which is chosen in
 * Settings › Dream › Models. Nothing in the Spine Studio said which model would
 * answer, nor whether it runs on this machine or in the cloud, where a call can
 * cost money. No new IPC: the routing table `tasks:getRouting` the Models card
 * already reads, and the same wording as that card.
 *
 * Three states: nothing while reading, a sentence once known, another sentence
 * when the table could not be read (never a guess of the model).
 *
 * « Change » opens Settings › Dream, whose Models card chooses that model
 * (review of SPINE-9). A draft not applied on the board is asked about first:
 * the link goes through the container's leave guard like the rail.
 *
 * @module settings/pages/spine/SpineSortModelLine
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../../lib/settingsDeepLink';
import { readResolved } from '../dream/dreamRoutingModel';

type T = (k: string, p?: Record<string, string | number>) => string;
type Routing = NonNullable<Awaited<ReturnType<Window['mnemo']['tasks']['getRouting']>>['data']>;

/** The task both buttons run under (main/models/taskRouting.ts). */
const SORT_TASK = 'spine.sort';

/** What main resolves the sort task to, in the Models card's own words; null when unreadable. */
function sortModelUses(routing: Routing, t: T): string | null {
  const r = readResolved(routing.resolved.find(x => x.id === SORT_TASK)?.resolved);
  const local = (id: string): string => routing.localModels.find(m => m.id === id)?.label ?? id;
  if (r.leg === 'local') return r.model ? t('dreamSettings.models.usesLocal', { model: local(r.model) }) : t('dreamSettings.models.usesNoLocal');
  if (r.leg === 'cloud') return r.model ? t('dreamSettings.models.usesCloud', { model: r.model }) : t('dreamSettings.models.usesCloudDefault');
  return null;
}

/**
 * Says which model answers the sort task, beside the buttons that run it.
 * It shows nothing while the routing is read, and a sentence without a model name when it cannot be read.
 * Its button opens Settings > Dream, where the model is chosen.
 */
export function SpineSortModelLine({ t, className, style }: { t: T; className?: string; style?: CSSProperties }) {
  const [routing, setRouting] = useState<Routing | 'unread' | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.tasks.getRouting(), 'ROUTING_TIMEOUT');
        if (!alive) return;
        if (res?.success && res.data) setRouting(res.data);
        else {
          console.warn('[SpineSortModel] routing refused:', res?.error);
          setRouting('unread');
        }
      } catch (err) {
        console.warn('[SpineSortModel] routing unreadable:', err);
        if (alive) setRouting('unread');
      }
    })();
    return () => { alive = false; };
  }, []);

  if (routing === null) return null;
  const task = t('dreamSettings.models.taskSort');
  const where = `${t('dreamSettings.title')} › ${t('dreamSettings.models.title')}`;
  const uses = routing === 'unread' ? null : sortModelUses(routing, t);
  return (
    <span className={className} style={style} data-testid="spine-sort-model">
      {uses ? t('spineStudio.sortModel', { uses, task, where }) : t('spineStudio.sortModelUnread', { task, where })}
      {' '}
      <button type="button" title={where} onClick={() => openSettingsAt({ page: 'dream' })} style={changeStyle}>
        {t('spineStudio.sortModelChange')}
      </button>
    </span>
  );
}

/** A link in the sentence's own size, in the accent: it opens another page. */
const changeStyle: CSSProperties = {
  background: 'none', border: 'none', padding: 0, font: 'inherit', cursor: 'pointer',
  color: 'var(--accent)', textDecoration: 'underline',
};
