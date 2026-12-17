// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MeetingPrepCanvas — the canvas-lifetime half of doc 154 lot 1: the trigger
 * of the meeting card, and the person's sheet, both alive whether or not the
 * Agenda window is open.
 *
 * Its own chunk, loaded by AgendaCanvasBridge right after the canvas mounts:
 * the trigger, its arithmetic and the sheet stay out of the boot graph
 * (`bootImportsDrift`), and the card is still raised from the canvas, never
 * from the widget.
 */
import { Suspense, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { OPEN_PERSON_EVENT, personFromEvent, type PersonLink } from '../../../lib/personDeepLink';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useMeetingPrep } from './useMeetingPrep';
import { useMeetingLiveCard } from '../recorder/useMeetingLiveCard';

const PersonSheet = lazyWithRetry(() => import('./PersonSheet'), { name: 'PersonSheet' });

/**
 * Mounts the card's trigger, the live card of a recording (doc 154 lot 9),
 * and listens for « open this person's sheet ».
 *
 * @param enabled False on a secondary window: one window raises the card.
 */
export default function MeetingPrepCanvas({ enabled }: { enabled: boolean }) {
  const { t, lang } = useI18n();
  // One window raises the card (the primary one): a copy on a second display
  // would raise the same card twice.
  useMeetingPrep({ enabled, t, lang });
  // The card « Pendant la réunion » (doc 154 lot 9): same window, same canvas lifetime.
  useMeetingLiveCard({ enabled, t });

  // A person's sheet, asked for by a card or an Agenda row.
  const [person, setPerson] = useState<PersonLink | null>(null);
  useEffect(() => {
    const open = (e: Event) => { const p = personFromEvent(e); if (p) setPerson(p); };
    window.addEventListener(OPEN_PERSON_EVENT, open);
    return () => window.removeEventListener(OPEN_PERSON_EVENT, open);
  }, []);

  if (!person) return null;
  return (
    <ErrorBoundary fallbackLabel="PersonSheet" surface="agenda:PersonSheet">
      <Suspense fallback={null}>
        <PersonSheet person={person} onClose={() => setPerson(null)} />
      </Suspense>
    </ErrorBoundary>
  );
}
