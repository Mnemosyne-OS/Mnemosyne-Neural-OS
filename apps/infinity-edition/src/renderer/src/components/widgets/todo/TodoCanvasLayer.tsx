// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoCanvasLayer — everything the todo widget puts on the canvas: the pinned
 * cards, the alarm engine that rings for them, the alert rail that says one is
 * ringing, and the celebration when one is finished.
 *
 * Mounted once, inside the world plane, from SpatialCanvas. Two things it draws
 * are NOT of the plane and portal out to the body:
 *   - the alert rail, which must sit at a fixed spot on screen at any zoom;
 *   - the celebration, which covers the viewport, not the board.
 * A transformed ancestor becomes the containing block of its fixed children, so
 * without the portal both would be positioned relative to the plane and would
 * scale with the zoom — the same reason OrnamentMenu portals.
 *
 * ⚡ It re-renders once a second WHILE something counts down, and not otherwise
 * (see useTodoAlarms): a board where nobody ever set a reminder pays nothing.
 */
import { Suspense, useCallback, useEffect, useMemo } from 'react';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { useTodoStore } from './todoStore';
import { useTodoAlarms } from './useTodoAlarms';
import { useTodoVaultMirror } from './todoVaultSync';
import { useTodoExternalBridge } from './todoBridge';
import { useTodoOpBridge } from './todoOpBridge';
import {
  toggleComplete, patchPin, setPin, setAlarm, snoozeTask, dismissRing, rescheduleTask,
} from './todoActions';
import TodoPinCard from './TodoPinCard';
import TodoAlertRail from './TodoAlertRail';
import TodoCelebration from './TodoCelebration';
import { usePinOffers, resolvePinOffer, writePinOnDone } from './todoPinOffer';
import { allTasks, catLabel, findCategory, type TabKey } from './todoShared';
import { useDoneQuestionHost, answerDone, readDoneQuestion, useTodoUndo, undoLast, peekUndo } from './todoUndo';
import { openTodoWidget } from '../../../lib/plannerDeepLink';

/**
 * Asked only when a pinned task gets ticked off, which is a gesture and not a
 * paint. The QUEUE stays eager (it is what knows there is a question), the
 * dialog does not (2026-09-06 boot-graph pass).
 */
const TodoPinOfferDialog = lazyWithRetry(() => import('./TodoPinOfferDialog'), { name: 'TodoPinOfferDialog' });
/** « Mark it done? » and « Undo », both drawn on a gesture, never on a paint. */
const TodoDoneConfirmDialog = lazyWithRetry(() => import('./TodoDoneConfirmDialog'), { name: 'TodoDoneConfirmDialog' });
const TodoUndoBar = lazyWithRetry(() => import('./TodoUndoBar'), { name: 'TodoUndoBar' });

/** A key press aimed at a field belongs to that field's own undo. */
function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/** Keyframes the cards and the rail share. One block for the whole family
 *  rather than one per card — a board with eight pins would otherwise inject
 *  eight identical style tags. */
const LAYER_CSS = `
@keyframes todoPinPulse {
  0%, 100% { box-shadow: var(--shadow-widget); }
  50%      { box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent-danger) 18%, transparent), var(--shadow-widget); }
}
@keyframes todoPinShake {
  0%, 100% { transform: translateX(0); }
  20%      { transform: translateX(-3px); }
  40%      { transform: translateX(3px); }
  60%      { transform: translateX(-2px); }
  80%      { transform: translateX(2px); }
}
.todo-pin-ringing { animation: todoPinPulse 1.4s ease-in-out infinite; }
.todo-alert-in { animation: todoAlertIn 220ms cubic-bezier(0.16, 1, 0.3, 1) both; }
@keyframes todoAlertIn {
  from { opacity: 0; transform: translateY(-10px); }
  to   { opacity: 1; transform: translateY(0); }
}
.todo-alert-bell { animation: todoPinShake 1.1s ease-in-out infinite; }
/* A person who asked the system to calm down did not exclude the alarm from
   that. The colour and the wording still say "ringing"; only the motion goes. */
@media (prefers-reduced-motion: reduce) {
  .todo-pin-ringing, .todo-alert-bell, .todo-alert-in { animation: none; }
}
`;

export interface TodoCanvasLayerProps {
  /**
   * Draw the pinned cards. False in solo mode, where the plane itself is taken
   * away — but the engine below keeps running either way, because an alarm that
   * a display mode can silence is not an alarm.
   */
  showCards: boolean;
}

export default function TodoCanvasLayer({ showCards }: TodoCanvasLayerProps) {
  const { t } = useI18n();
  const { data, status } = useTodoStore();
  // 🚨 This layer mounts in EVERY shell window, a copy on a second display
  // included. The engine and the mirror are writers: two of them ring the same
  // reminder twice and write the file from two copies, the older one winning.
  // They run in the primary window only; the cards and the widget stay live
  // everywhere, and a write from any window makes the others re-read
  // (dialog:writeFile, doc 96 verification pass).
  const primary = useMemo(() => isPrimaryShellWindow(), []);
  const { ringing, now } = useTodoAlarms({ title: t('todo.notifyTitle'), enabled: primary });
  // 🚨 HERE and not in the widget: the backlog also changes from the pinned
  // cards and from the agent doors, and a mirror that only followed changes made
  // while the To-do WINDOW was open would be a document that is silently wrong
  // the rest of the time. Off unless the human switched it on.
  useTodoVaultMirror(data, status === 'ready' && primary, t);
  // An agent's plan arrives here, whether or not the To-do window is open —
  // like the alarm engine, the bridge belongs to the canvas, not the widget.
  useTodoExternalBridge();
  // The change/removal door, and "main wrote the file while you were starting".
  // Mounted here for the same reason as the add bridge: a door that only
  // answered while the To-do WINDOW was open would tell an agent there was no
  // backlog when it is right there on the canvas.
  useTodoOpBridge();
  const { offers } = usePinOffers();
  const question = useDoneQuestionHost();
  const undoable = useTodoUndo();

  // Ctrl+Z (⌘Z) takes back the last tick or tidy-up — but only when there IS
  // one, the key is not aimed at a field, and no question is open. Otherwise
  // the press is left alone: Notes, the Studio and every text field have their
  // own undo, and this one must never steal it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if (isEditable(e.target) || readDoneQuestion() || !peekUndo()) return;
      e.preventDefault();
      void undoLast();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const complete = useCallback((taskId: string) => (at: { x: number; y: number }) => {
    void toggleComplete(taskId, { at });
  }, []);

  // The name of a list is data now, not a locale key: it is whatever the person
  // called it. The key is the last resort and never a blank.
  const listLabel = useCallback((key: TabKey): string => {
    const cat = findCategory(data, key);
    return cat ? catLabel(cat, t) : key;
  }, [data, t]);

  const offer = offers[0] ?? null;

  const handleRemoveCard = useCallback((always: boolean) => {
    if (!offer) return;
    // Stored BEFORE the unpin, so a write that fails still leaves the standing
    // choice the person just made — and the card they can retry on.
    if (always) writePinOnDone('always');
    void setPin(offer.taskId, null);
    resolvePinOffer(offer.id);
    // "From now on" includes the questions still standing behind this one:
    // answering them one by one with the same answer is not a decision, it is
    // typing. Cards that were finished BEFORE are left alone — the sweep for
    // those is a named button in the list manager.
    if (always) {
      for (const queued of offers) {
        if (queued.id === offer.id) continue;
        void setPin(queued.taskId, null);
        resolvePinOffer(queued.id);
      }
    }
  }, [offer, offers]);

  const handleKeepCard = useCallback(() => {
    if (offer) resolvePinOffer(offer.id);
  }, [offer]);

  if (status !== 'ready') return null;

  const pinned = allTasks(data).filter(({ task }) => task.pin);
  const ringingIds = new Set(ringing.map(r => r.task.id));

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: LAYER_CSS }} />

      {showCards && pinned.map(({ tab, task }) => (
        <TodoPinCard
          key={task.id}
          listLabel={listLabel(tab)}
          task={task}
          ringing={ringingIds.has(task.id)}
          now={now}
          onMove={(x, y) => { void patchPin(task.id, { x, y }); }}
          onScale={scale => { void patchPin(task.id, { scale }); }}
          onRotate={rot => { void patchPin(task.id, { rot }); }}
          onToggleLock={locked => { void patchPin(task.id, { locked }); }}
          onUnpin={() => { void setPin(task.id, null); }}
          onComplete={complete(task.id)}
          onSnooze={m => { void snoozeTask(task.id, m); }}
          onDismissRing={() => { void dismissRing(task.id); }}
          onToggleAlarm={() => {
            if (!task.alarm) return;
            void setAlarm(task.id, { ...task.alarm, enabled: !task.alarm.enabled });
          }}
        />
      ))}

      {typeof document !== 'undefined' && createPortal(
        <>
          <TodoAlertRail
            ringing={ringing}
            listLabel={listLabel}
            onComplete={(id, at) => { void toggleComplete(id, { at }); }}
            onSnooze={(id, m) => { void snoozeTask(id, m); }}
            onDismiss={id => { void dismissRing(id); }}
            onReschedule={(id, dueAt) => {
              rescheduleTask(id, dueAt)
                .then(ok => { if (!ok) window.mnemo?.logs?.note?.(`[todo-alert] drop not written for ${id}`); })
                .catch(err => console.warn('[TodoAlert] reschedule failed:', err instanceof Error ? err.message : 'error'));
            }}
          />
          {offer && (
            <Suspense fallback={null}>
              {/* The pins keep working if only the question fails to load.
                  ⚠️ Silent: the offer simply never appears, and the card stays
                  until the human removes it by hand. */}
              <ErrorBoundary fallbackLabel="TodoPinOfferDialog" surface="todo:pin-offer" wrapFallback={() => null}>
              <TodoPinOfferDialog
                key={offer.id}
                offer={offer}
                queued={offers.length - 1}
                onRemove={handleRemoveCard}
                onKeep={handleKeepCard}
              />
            </ErrorBoundary>
            </Suspense>
          )}
          {question && (
            <Suspense fallback={null}>
              {/* 🚨 If the question fails to load, it answers YES: a tick that
                  waited forever on an invisible dialog is a dead checkbox. */}
              <ErrorBoundary fallbackLabel="TodoDoneConfirmDialog" surface="todo:confirm-done" wrapFallback={() => { queueMicrotask(() => answerDone(question.id, true)); return null; }}>
                <TodoDoneConfirmDialog
                  key={question.id}
                  question={question}
                  onAnswer={(yes, remember) => answerDone(question.id, yes, remember)}
                />
              </ErrorBoundary>
            </Suspense>
          )}
          {/* Same spot on screen as the pin offer and the question: one at a time.
              The bar comes back with a full clock once they are answered. */}
          {undoable && !question && !offer && (
            <Suspense fallback={null}>
              <ErrorBoundary fallbackLabel="TodoUndoBar" surface="todo:undo" wrapFallback={() => null}>
                <TodoUndoBar
                  key={undoable.id}
                  entry={undoable}
                  onUndo={() => { void undoLast(); }}
                  onHistory={() => openTodoWidget(undefined, 'history')}
                />
              </ErrorBoundary>
            </Suspense>
          )}
          <TodoCelebration />
        </>,
        document.body,
      )}
    </>
  );
}
