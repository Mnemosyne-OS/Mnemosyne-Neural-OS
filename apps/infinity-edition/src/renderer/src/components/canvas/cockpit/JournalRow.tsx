// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * JournalRow — the hand of the evening journal card (doc 154 lot 6): one
 * button, « Relire et écrire », that opens the editor where the person reads
 * the proposal, changes it, and files it in a vault of their choice.
 *
 * The editor is its own chunk (out of the cockpit layer), behind its own
 * ErrorBoundary: a chunk that fails says so on the card, never the whole board.
 */
import { Suspense, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import type { CardJournal } from './cockpitModel';

const JournalDialog = lazyWithRetry(() => import('../../widgets/agenda/JournalDialog'), { name: 'JournalDialog' });

const BTN: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4,
  fontSize: 10, padding: '3px 9px', borderRadius: 4, cursor: 'pointer',
  background: 'none', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

/** The journal card's button, and the editor once asked for. */
export default function JournalRow({ journal }: { journal: CardJournal }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div data-journal="" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" data-testid="journal-open" onClick={() => setOpen(true)} style={BTN}>
        <NotebookPen size={11} /> {t('journal.open')}
      </button>
      {open && (
        <ErrorBoundary fallbackLabel="JournalDialog" surface="cockpit:JournalDialog">
          <Suspense fallback={null}>
            <JournalDialog day={journal.day} onClose={() => setOpen(false)} />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
