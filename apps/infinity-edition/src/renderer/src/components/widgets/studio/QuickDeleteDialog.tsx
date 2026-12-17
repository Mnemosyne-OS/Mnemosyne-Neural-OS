// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QuickDeleteDialog — the question a far-view delete asks (doc 92 §33).
 *
 * At screen size (a portal: in the plane it would be painted at the board's
 * zoom). Two answers that differ by what happens to the FILE, said on each
 * button, and a way out. Escape and a press outside close it.
 *
 * « Delete completely » is greyed out when another plane shows the same file
 * (a duplicate, a copy pasted on another plan): erasing it would leave that
 * plane without its picture. The hook refuses it too; this says it first.
 *
 * Keys typed here stop here: the studio's own shortcuts listen on the window,
 * and Delete on a focused button must never reach the plane picked up close.
 *
 * @module studio/QuickDeleteDialog
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { QuickJob } from './quickBatch';

type T = (key: string, vars?: Record<string, string | number>) => string;

export interface QuickDeleteDialogProps {
  job: QuickJob;
  /** Another plane shows this file: it is not erased from here. */
  shared: boolean;
  onClose: () => void;
  /** Resolves to an error code when nothing was removed, else null. */
  onDelete: (jobId: string, how: 'plan' | 'disk') => Promise<string | null>;
  errorText: (code: string) => string;
  t: T;
}

/**
 * The question a done tile's delete asks: off the board only, or off the disk too.
 * The disk answer is disabled when another plane shows the same file.
 * It is portalled to the body, and key presses inside it do not propagate further.
 */
export default function QuickDeleteDialog({ job, shared, onClose, onDelete, errorText, t }: QuickDeleteDialogProps): ReactNode {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  // Focus lands in the question, so the keys typed next belong to it.
  useEffect(() => { firstRef.current?.focus(); }, []);

  const answer = async (how: 'plan' | 'disk'): Promise<void> => {
    setWorking(true);
    setError(null);
    const failure = await onDelete(job.jobId, how);
    setWorking(false);
    // The file stayed: said here, and the picture stays on the board with it.
    if (failure) { setError(t('imageStudio.quick.deleteFailed', { why: errorText(failure) })); return; }
    onClose();
  };

  return createPortal(
    <div
      className="qs-dialog-veil"
      data-testid="studio-quick-delete-dialog"
      onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="qs-pop qs-dialog" role="alertdialog" aria-label={t('imageStudio.quick.deleteTitle')}>
        <strong style={{ fontSize: 14 }}>{t('imageStudio.quick.deleteTitle')}</strong>
        <span className="qs-fact">{job.model.label}</span>
        <button
          ref={firstRef}
          type="button"
          className="qs-choice"
          data-testid="studio-quick-delete-plan"
          disabled={working}
          onClick={() => { void answer('plan'); }}
        >
          <span className="qs-choice-name">{t('imageStudio.quick.deletePlan')}</span>
          <span className="qs-choice-sub">{t('imageStudio.quick.deletePlanSub')}</span>
        </button>
        <button
          type="button"
          className="qs-choice danger"
          data-testid="studio-quick-delete-disk"
          disabled={working || shared}
          onClick={() => { void answer('disk'); }}
        >
          <span className="qs-choice-name">{t('imageStudio.quick.deleteDisk')}</span>
          <span className="qs-choice-sub">
            {t(shared ? 'imageStudio.quick.deleteShared' : 'imageStudio.quick.deleteDiskSub')}
          </span>
        </button>
        {error && <span className="qs-fact bad" data-testid="studio-quick-delete-error">{error}</span>}
        <div className="qs-row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="qs-btn" data-testid="studio-quick-delete-cancel" onClick={onClose}>
            {t('imageStudio.quick.cancel')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
