// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecapMailButton — « Récap par mail », next to « Tâches et rendez-vous » under
 * a transcript (doc 154 lot 8). It only OPENS the dialog: the dialog is lazy
 * (out of the recorder's chunk until somebody asks) and sits behind its own
 * ErrorBoundary. Nothing is drafted, and nothing sent, by this button.
 *
 * @module widgets/recorder/RecapMailButton
 */
import { Suspense, useState } from 'react';
import { Mail } from 'lucide-react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';

const RecapMailDialog = lazyWithRetry(() => import('./RecapMailDialog'), { name: 'RecapMailDialog' });

interface Props {
  sessionId: string;
  meetingEventId?: string;
  meetingTitle?: string;
  heldAt: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** The button, and the dialog while it is open. */
export default function RecapMailButton({ sessionId, meetingEventId, meetingTitle, heldAt, t }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="open-recap-mail"
        onClick={() => setOpen(true)}
        title={t('recap.hint')}
        style={{
          display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer',
          background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6,
          padding: '3px 8px', color: 'var(--text-secondary)',
        }}
      >
        <Mail size={12} strokeWidth={1.6} /> {t('recap.open')}
      </button>
      {open && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="RecapMailDialog" surface="recorder:RecapMailDialog">
            <RecapMailDialog
              sessionId={sessionId}
              heldAt={heldAt}
              {...(meetingEventId ? { meetingEventId } : {})}
              {...(meetingTitle ? { meetingTitle } : {})}
              onClose={() => setOpen(false)}
            />
          </ErrorBoundary>
        </Suspense>
      )}
    </>
  );
}
