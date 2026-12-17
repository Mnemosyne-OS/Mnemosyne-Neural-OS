// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BriefingModule — « Ma journée », the first module (doc 282 lot 1): the
 * morning briefing's sections in full, each under its source. Built by
 * `buildBriefing` in the screen; this file only renders it. Nothing here calls
 * a model, the web or a cartridge (`briefingNoModel.drift.test.ts`).
 *
 * @module widgets/agenda/myDay/BriefingModule
 */
import { useEffect } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import type { Briefing } from '../briefingModel';
import type { FrozenModule, MyDayModule } from '../../../../../../shared/myDay/myDayTypes';
import { sectionTarget } from './myDayModel';
import ModuleFrame, { type FrameActions } from './ModuleFrame';

export default function BriefingModule({ module, briefing, mailLoading, go, frame, first, last, report }: {
  module: MyDayModule;
  /** null while the stores load. */
  briefing: Briefing | null;
  mailLoading: boolean;
  go: (target: 'agenda' | 'todo') => void;
  frame: FrameActions;
  first: boolean;
  last: boolean;
  report: (f: FrozenModule) => void;
}) {
  const { t } = useI18n();
  const title = t('myDay.mod.briefing');

  useEffect(() => {
    if (!briefing) return;
    report({
      id: module.id, type: module.type, title,
      lines: briefing.empty
        ? [{ text: t('briefing.empty') }]
        : briefing.sections.flatMap((s) => s.items.map((item) => ({ text: item, note: s.source }))),
    });
  }, [briefing, module.id, module.type, title, report, t]);

  return (
    <ModuleFrame module={module} title={title} frame={frame} first={first} last={last}>
      {!briefing ? (
        <p className="my-day-note" data-testid="my-day-loading">{t('myDay.loading')}</p>
      ) : briefing.empty ? (
        <p className="my-day-item" data-testid="my-day-empty" style={{ margin: 0 }}>{t('briefing.empty')}</p>
      ) : (
        <div className="my-day-sections">
          {briefing.sections.map((s) => {
            const target = sectionTarget(s.key);
            return (
              <div key={s.key} className="my-day-section" data-testid={`my-day-section-${s.key}`}>
                <h3 className="my-day-section-title">
                  {target ? (
                    <button type="button" className="my-day-link" data-testid={`my-day-open-${s.key}`} onClick={() => go(target)}>{s.source}</button>
                  ) : s.source}
                </h3>
                <ul className="my-day-items">
                  {s.items.map((item, i) => <li key={i} className="my-day-item">{item}</li>)}
                </ul>
                {s.more > 0 && <div className="my-day-more">{t('briefing.more', { count: s.more })}</div>}
              </div>
            );
          })}
        </div>
      )}
      {briefing && mailLoading && <p className="my-day-note" data-testid="my-day-mail-loading">{t('myDay.mailLoading')}</p>}
    </ModuleFrame>
  );
}
