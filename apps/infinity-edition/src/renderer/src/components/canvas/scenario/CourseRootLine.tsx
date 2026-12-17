// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CourseRootLine — on the plan, where the files will go (doc 164 §5.0, lot 2).
 *
 * « Filed into: <folder> » with « Change », or, on a first evening, the button
 * that opens the OS dialog: that pick is the consent. A refused pick says why,
 * with the vault named. Vaults that could not be read are said, with a retry:
 * a panel stuck on an error with no way out is a dead end. The subjects that
 * do not exist yet are named: they are created when she approves.
 *
 * @module components/canvas/scenario/CourseRootLine
 */
import { useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import type { CourseSetup, PickOutcome } from './useCourseSetup';

interface Props {
  setup: CourseSetup;
  root: string | null;
  pickRoot: (title: string) => Promise<PickOutcome>;
  reload: () => void;
  newSubjects: string[];
  chipStyle: CSSProperties;
  primaryStyle: CSSProperties;
}

/** The course folder line of the plan step. */
export default function CourseRootLine({ setup, root, pickRoot, reload, newSubjects, chipStyle, primaryStyle }: Props) {
  const { t } = useI18n();
  const [outcome, setOutcome] = useState<PickOutcome | null>(null);

  return (
    <div data-testid="scenario-course-root" style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
      {setup.status === 'loading' && <span style={{ color: 'var(--text-muted)' }}>{t('scenario.course.loading')}</span>}
      {setup.status === 'error' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--accent-danger-text)' }}>{t('scenario.course.unreadable', { error: setup.error })}</span>
          <button type="button" onClick={reload} style={{ ...chipStyle, fontSize: '12px' }}>{t('scenario.course.retry')}</button>
        </div>
      )}
      {setup.status === 'ready' && !setup.receiptsReadable && (
        <span style={{ color: 'var(--accent-danger-text)' }}>{t('scenario.plan.receiptsUnreadable')}</span>
      )}
      {setup.status === 'ready' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {root
            ? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }} title={root}>{t('scenario.root.label', { path: root })}</span>
            : <span>{setup.rootGone ? t('scenario.root.gone') : t('scenario.root.why')}</span>}
          <button
            type="button"
            onClick={() => { void pickRoot(t('scenario.root.pick')).then(setOutcome); }}
            style={root ? { ...chipStyle, fontSize: '12px' } : { ...primaryStyle, fontSize: '12px', padding: '4px 10px' }}
          >
            {root ? t('scenario.root.change') : t('scenario.root.pick')}
          </button>
        </div>
      )}
      {outcome && typeof outcome === 'object' && (
        <span data-testid="scenario-root-refused" style={{ color: 'var(--accent-danger-text)' }}>
          {outcome.code === 'inside-workspace' && t('scenario.root.insideWorkspace')}
          {outcome.code === 'read-by-another' && t('scenario.root.readByAnother', { vault: outcome.vaultName })}
          {outcome.code === 'failed' && t('scenario.root.failed', { error: outcome.error })}
        </span>
      )}
      {setup.status === 'ready' && newSubjects.length > 0 && (
        <span style={{ color: 'var(--text-muted)' }}>{t('scenario.plan.newSubjects', { names: newSubjects.join(', ') })}</span>
      )}
    </div>
  );
}
