// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaCanvasBridge — everything of the Agenda that must live for the life
 * of the CANVAS, whether or not the Agenda window is open:
 *   - the agent door (an agent's plan arrives through the store, agendaBridge);
 *   - the alarm engine and its alert rail (sweep A1) — an alarm that only
 *     rings while its own window happens to be open is a label, not an alarm;
 *   - the meeting card's trigger and the person's sheet (doc 154 lot 1), in
 *     a chunk of their own (`MeetingPrepCanvas`);
 *   - the morning briefing (doc 154 lot 3), in its own chunk
 *     (`DailyAssistantCanvas`), mounted on the primary window only.
 *
 * Kept as its own leaf component rather than inlined in SpatialCanvas so the
 * canvas's own hook order is untouched by what this holds. The rail portals to
 * document.body: the world plane is transformed, and a transformed ancestor
 * becomes the containing block of its `fixed` children (doc 96 §7).
 */
import { Suspense, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';
import { useI18n } from '../../../i18n/useI18n';
import { useAgendaExternalBridge } from './agendaBridge';
import { useAgendaOpBridge } from './agendaOpBridge';
import { useAgendaAlarms } from './useAgendaAlarms';
import { completeEventRing, dismissEventRing, rescheduleEventOccurrence, snoozeEventAlarm } from './agendaActions';
import AgendaAlertRail from './AgendaAlertRail';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';

/** Doc 154 lot 1: the meeting card's trigger and the person's sheet, in their own chunk. */
const MeetingPrepCanvas = lazyWithRetry(() => import('./MeetingPrepCanvas'), { name: 'MeetingPrepCanvas' });
/** Doc 154 lot 3: the morning briefing and the orb's voice it speaks with, in their own chunk. */
const DailyAssistantCanvas = lazyWithRetry(() => import('./DailyAssistantCanvas'), { name: 'DailyAssistantCanvas' });
/** Doc 282 lot 1: the My Day screen, opened at the first opening of the day and from the dock. */
const MyDayHost = lazyWithRetry(() => import('./myDay/MyDayHost'), { name: 'MyDayHost' });

export default function AgendaCanvasBridge() {
  const { t } = useI18n();
  useAgendaExternalBridge();
  useAgendaOpBridge();
  // One window rings: a copy on a second display would ring the same reminder
  // again and write the file from its own copy (doc 96, verification pass).
  const primary = useMemo(() => isPrimaryShellWindow(), []);
  const { ringing, now } = useAgendaAlarms({ title: t('agenda.notifyTitle'), enabled: primary });

  if (typeof document === 'undefined') return null;
  return (
    <>
      {ringing.length > 0 && createPortal(
        <AgendaAlertRail
          ringing={ringing}
          now={now}
          onSnooze={(id, key, m) => { void snoozeEventAlarm(id, key, m); }}
          onDismiss={(id, key) => { void dismissEventRing(id, key); }}
          onComplete={(id, key) => { void completeEventRing(id, key); }}
          onReschedule={(id, occStart, startAt) => {
            rescheduleEventOccurrence(id, occStart, startAt)
              .then(outcome => { if (outcome !== 'moved') window.mnemo?.logs?.note?.(`[agenda-alert] drop not written for ${id}: ${outcome}`); })
              .catch(err => console.warn('[AgendaAlert] reschedule failed:', err instanceof Error ? err.message : 'error'));
          }}
        />,
        document.body,
      )}
      {/* The meeting card (doc 154 lot 1): on the canvas, like the alarms, so
          it arrives whether or not the Agenda window is open. */}
      <ErrorBoundary fallbackLabel="MeetingPrepCanvas" surface="agenda:MeetingPrepCanvas">
        <Suspense fallback={null}>
          <MeetingPrepCanvas enabled={primary} />
        </Suspense>
      </ErrorBoundary>
      {/* The morning briefing (doc 154 lot 3): on the canvas, so it comes
          whether or not the Agenda window is open. One window gives it. */}
      {primary && (
        <ErrorBoundary fallbackLabel="DailyAssistantCanvas" surface="agenda:DailyAssistantCanvas">
          <Suspense fallback={null}>
            <DailyAssistantCanvas enabled={primary} />
          </Suspense>
        </ErrorBoundary>
      )}
      {/* The My Day screen (doc 282 lot 1): the briefing in full. One window opens it. */}
      {primary && (
        <ErrorBoundary fallbackLabel="MyDayHost" surface="agenda:MyDayHost">
          <Suspense fallback={null}>
            <MyDayHost />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
}
