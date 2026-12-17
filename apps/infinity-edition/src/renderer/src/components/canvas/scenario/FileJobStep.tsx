// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FileJobStep — the validated plan carried out on screen (doc 164 §5.1, lot 2).
 *
 * The press on « Valider le plan » was the gesture: this step starts on its
 * own, files 8 at a time (`runFileJob`), and says where it is: k/n and the
 * subject being filed. « Stop » is heard between two chunks and says so the
 * moment it is pressed (a control with no visible effect reads as dead).
 * Closing the panel mid-job stops it the same way: no file moves for a
 * scenario nobody runs.
 *
 * @module components/canvas/scenario/FileJobStep
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { groupBySubject, MOVE_CHUNK_TIMEOUT_MS, runFileJob, type FileJobProgress, type FileJobResult } from '../../../lib/scenarios/fileJob';
import { ensureCourseParent, ensureSubjectFolder, type CourseSnapshot } from '../../../lib/scenarios/courseVaults';
import type { PlanRow } from '../../../lib/scenarios/scenarioRun';

interface Props {
  rows: PlanRow[];
  root: string;
  snapshot: CourseSnapshot;
  onDone: (result: FileJobResult) => void;
  chipStyle: CSSProperties;
  disabledStyle: CSSProperties;
}

/** The step of the scenario that files the plan. */
export default function FileJobStep({ rows, root, snapshot, onDone, chipStyle, disabledStyle }: Props) {
  const { t } = useI18n();
  const [progress, setProgress] = useState<FileJobProgress>({ done: 0, total: 0, subject: null });
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    let cancelled = false;
    // Started on the next tick: an effect torn down and built again at once
    // (a hidden then revealed subtree) must not start two jobs on the same files.
    const timer = setTimeout(() => { void start(); }, 0);
    const start = async () => {
      let result: FileJobResult;
      try {
        result = await runFileJob(rows, {
          date: new Date(),
          shouldStop: () => cancelled || stopRef.current,
          onProgress: (p) => { if (!cancelled) setProgress(p); },
          deps: {
            ensureParent: () => ensureCourseParent(snapshot),
            ensureSubject: (subject, parent) => ensureSubjectFolder(subject, root, parent, snapshot),
            move: (files, destDir, receiptId) => withIpcTimeout(
              window.mnemo.scenario.filing({ op: 'move', files, destDir, receiptId }),
              'scenario.filing.move', MOVE_CHUNK_TIMEOUT_MS,
            ),
            newReceiptId: () => crypto.randomUUID(),
          },
        });
      } catch (err) {
        // runFileJob never throws by contract; if it ever does, the step still ends, every file named.
        console.error('[scenario] the filing job threw:', err);
        const { bySubject, unplaced } = groupBySubject(rows);
        const error = err instanceof Error ? err.message : String(err);
        result = {
          receiptId: null, moved: [], created: [], subjectErrors: [], unplaced, cloud: 'unchecked', stopped: false,
          left: [...bySubject.values()].flat().map(path => ({ path, reason: 'failed' as const, error })),
        };
      }
      if (!cancelled) onDoneRef.current(result);
    };
    return () => { cancelled = true; clearTimeout(timer); };
    // Started once, by the press that validated the plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div data-testid="scenario-filing" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
      <Loader2 size={14} className="spin-animation" aria-hidden />
      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {progress.subject
          ? t('scenario.job.progress', { done: progress.done, total: progress.total, subject: progress.subject })
          : t('scenario.job.progressIdle', { done: progress.done, total: progress.total })}
      </span>
      <button
        type="button"
        disabled={stopping}
        onClick={() => { stopRef.current = true; setStopping(true); }}
        style={{ ...chipStyle, fontSize: '12px', ...(stopping ? disabledStyle : {}) }}
      >
        {stopping ? t('scenario.job.stopping') : t('scenario.job.stop')}
      </button>
    </div>
  );
}
