// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MeetingFollowUp — « Tâches et rendez-vous », the after-meeting chain on a
 * transcript (doc 153 §5, doc 112 lot 3): one model call, then the tasks in the
 * To-do's own TaskPlanDialog and the follow-up appointments in
 * AppointmentPlanDialog, one after the other. Nothing is written until the
 * human presses the button of a dialog; closing one writes nothing.
 *
 * Between the two, the PROMISES the same call read (doc 154 lot 2), in
 * PromisePlanDialog: each one becomes a To-do task carrying the person, the
 * deadline when one was said, and this recording as its source.
 *
 * The dialogs are lazy (out of the recorder's chunk until somebody asks) and
 * each sits behind its own ErrorBoundary.
 *
 * The analysis is KEPT per recording (followUpStore, doc 112 §17.3): a second
 * press shows it again without a model call, from its first dialog not filed
 * yet; once everything is filed the button says where it went and opens it.
 * Asking the model again is its own button.
 *
 * @module widgets/recorder/MeetingFollowUp
 */
import { Suspense, useCallback, useEffect, useRef, useState, type ComponentProps, type MutableRefObject } from 'react';
import { CalendarPlus, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { useTodoStore } from '../todo/todoStore';
import { categoriesOf, catLabel, type TodoCategory } from '../todo/todoShared';
import { importTaskPlan, type TaskPlan } from '../todo/todoPlan';
import type { PromiseSource } from '../todo/todoShared';
import { fileAppointments, readLinkedAttendees } from './meetingAppointments';
import { useMeetingPlan } from './useMeetingPlan';
import { CreditPacksWhen } from '../wallet/CreditPacks';
import {
  followUpStageAfter as stageAfter, isTranscriptCut, MEETING_PLAN_MAX_CHARS, type AppointmentDraft, type FollowUpStage, type MeetingPlanDraft, type OwnerMarks,
} from './meetingPlan';
import {
  filedParts, filedPlace, readFollowUp, saveFollowUp, type FiledPart, type FollowUpPart, type KeptFollowUp,
} from './followUpStore';
import { formatStartedAt } from './recorderModel';
import { openAgendaWidget, openTodoWidget } from '../../../lib/plannerDeepLink';
import { resolvePromisePeople, type PromiseItem } from './meetingPromises';

const TaskPlanDialog = lazyWithRetry(() => import('../chat/TaskPlanDialog'), { name: 'TaskPlanDialog' });
const AppointmentPlanDialog = lazyWithRetry(() => import('./AppointmentPlanDialog'), { name: 'AppointmentPlanDialog' });
const PromisePlanDialog = lazyWithRetry(() => import('./PromisePlanDialog'), { name: 'PromisePlanDialog' });

type T = (key: string, params?: Record<string, string | number>) => string;

interface Props {
  /** The thread, rendered by `toModelText` (speaker tracks kept). */
  modelText: string;
  /** When the conversation took place, epoch ms: relative dates are read from that day. */
  heldAt: number;
  meetingTitle?: string;
  /** The local agenda event this recording belongs to: its participants lend a promise their email. */
  meetingEventId?: string;
  /**
   * How the owner's lines are labelled in `modelText`, so a promise has a
   * direction. ABSENT when no line is the owner's (a one-track import with no
   * measured voice): the model is then asked for no promise at all.
   */
  owner?: OwnerMarks;
  /** Every speaker label of `modelText`: never filed as a person's name. */
  trackLabels: readonly string[];
  /** Where the promises were heard: this recording. */
  source: PromiseSource;
  lang: string;
  t: T;
  /**
   * The person pressed « tasks » on this recording from afar (doc 112 §17.2).
   * A kept analysis with something left to file opens at once (it costs
   * nothing, §17.3); otherwise the button takes the focus and lights up for a
   * few seconds, NOT pressed for them: that press is a model call, and it
   * stays the person's.
   */
  hint?: boolean;
  /** Called once the hint has been shown, so it is not shown again. */
  onHinted?: () => void;
}

/** How long the button stays lit after a press from afar. */
const HINT_MS = 4_000;

type Stage = FollowUpStage;

/** Everything with content of the kept analysis is filed: where to see it. Null while a dialog is left. */
function placeOf(kept: KeptFollowUp | null): ReturnType<typeof filedPlace> | null {
  /** The first dialog of the kept analysis that is not filed yet. */
  const reopenStage = kept ? stageAfter('idle', kept.draft, filedParts(kept)) : 'idle';
  return kept && reopenStage === 'idle' ? filedPlace(kept) : null;
}

/** What the kept analysis is and where its filed items went, one line. */
function keptLineOf(kept: KeptFollowUp | null, t: T, lang: string): string | null {
  return kept ? [
    t('recorder.followUp.keptAt', { when: formatStartedAt(new Date(kept.at).toISOString(), lang) }),
    ...(kept.filed.tasks ? [t('recorder.followUp.keptTasks', { count: kept.filed.tasks.count, list: kept.filed.tasks.list ?? t('promises.srcTodo') })] : []),
    ...(kept.filed.promises ? [t('recorder.followUp.keptPromises', { count: kept.filed.promises.count, list: kept.filed.promises.list ?? t('promises.srcTodo') })] : []),
    ...(kept.filed.appointments ? [t('recorder.followUp.keptAppts', { count: kept.filed.appointments.count })] : []),
  ].join(' · ') : null;
}

function mainLabelOf(planning: boolean, place: ReturnType<typeof filedPlace> | null, t: T): string {
  return planning ? t('recorder.followUp.planning')
    : place === 'agenda' ? t('recorder.followUp.seeAgenda')
    : place ? t('recorder.followUp.seeTodo')
    : t('recorder.followUp.open');
}

function MainButton({ buttonRef, lit, kept, planning, place, onClick, label, t }: {
  buttonRef: MutableRefObject<HTMLButtonElement | null>; lit: boolean; kept: boolean; planning: boolean;
  place: ReturnType<typeof filedPlace> | null; onClick: () => void; label: string; t: T;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="open-follow-up"
      data-lit={lit ? 'yes' : 'no'}
      data-kept={kept ? 'yes' : 'no'}
      disabled={planning}
      onClick={onClick}
      title={kept ? t('recorder.followUp.keptHint') : t('recorder.followUp.hint')}
      style={{
        display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: planning ? 'default' : 'pointer',
        background: 'none', border: `1px solid ${lit ? 'var(--accent)' : 'var(--border-subtle)'}`, borderRadius: 6,
        padding: '3px 8px', color: lit ? 'var(--text-primary)' : 'var(--text-secondary)',
        boxShadow: lit ? '0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent)' : undefined,
      }}
    >
      {planning ? <Loader2 size={12} className="spin-animation" />
        : place ? <ExternalLink size={12} strokeWidth={1.6} /> : <CalendarPlus size={12} strokeWidth={1.6} />}
      {label}
    </button>
  );
}

/** Asking again is its own gesture: it is a model call, and the main
 *  button never is one once an analysis is kept. */
function RerunButton({ onClick, t }: { onClick: () => void; t: T }) {
  return (
    <button
      type="button"
      data-testid="follow-up-rerun"
      onClick={onClick}
      aria-label={t('recorder.followUp.rerunHint')}
      title={t('recorder.followUp.rerunHint')}
      style={{
        display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer',
        background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6,
        padding: '3px 6px', color: 'var(--text-muted)',
      }}
    >
      <RefreshCw size={12} strokeWidth={1.6} aria-hidden /> {t('recorder.followUp.rerun')}
    </button>
  );
}

function FollowUpLine({ error, errorDetail, note, t }: { error: string | null; errorDetail: string | null; note: string | null; t: T }) {
  return (
    <div
      data-testid="follow-up-line"
      role={error ? 'alert' : undefined}
      style={{ flexBasis: '100%', fontSize: 10, color: error ? 'var(--accent-danger)' : 'var(--text-muted)' }}
    >
      {error
        ? `${t(`recorder.followUp.err.${error}`)}${errorDetail ? ` (${errorDetail})` : ''}`
        : note}
    </div>
  );
}

type Lists = Array<{ cat: TodoCategory; label: string }>;
const listsOf = (data: ReturnType<typeof useTodoStore>['data'], t: T): Lists => categoriesOf(data).map(c => ({ cat: c, label: catLabel(c, t) }));

function TasksDialog({ draft, todoData, onCreate, onClose, t }: {
  draft: MeetingPlanDraft; todoData: ReturnType<typeof useTodoStore>['data'];
  onCreate: ComponentProps<typeof TaskPlanDialog>['onCreate']; onClose: () => void; t: T;
}) {
  return (
    <Suspense fallback={null}>
      <ErrorBoundary fallbackLabel="TaskPlanDialog" surface="recorder:TaskPlanDialog">
        <TaskPlanDialog
          draft={draft.tasks}
          lists={listsOf(todoData, t)}
          onCreate={onCreate}
          onClose={onClose}
          t={t}
        />
      </ErrorBoundary>
    </Suspense>
  );
}

function PromisesDialog({ draft, promiseItems, source, todoData, onCreate, onClose, t }: {
  draft: MeetingPlanDraft; promiseItems: { items: PromiseItem[]; agendaUnread: boolean }; source: PromiseSource;
  todoData: ReturnType<typeof useTodoStore>['data']; onCreate: ComponentProps<typeof PromisePlanDialog>['onCreate']; onClose: () => void; t: T;
}) {
  return (
    <Suspense fallback={null}>
      <ErrorBoundary fallbackLabel="PromisePlanDialog" surface="recorder:PromisePlanDialog">
        <PromisePlanDialog
          items={promiseItems.items}
          agendaUnread={promiseItems.agendaUnread}
          overflow={draft.overflowPromises}
          refused={draft.refusedPromises}
          unreadDue={draft.unreadDue}
          source={source}
          lists={listsOf(todoData, t)}
          onCreate={onCreate}
          onClose={onClose}
          t={t}
        />
      </ErrorBoundary>
    </Suspense>
  );
}

function AppointmentsDialog({ draft, google, onFile, onClose, t, lang }: {
  draft: MeetingPlanDraft; google: { can: boolean | null; reason: string | null };
  onFile: ComponentProps<typeof AppointmentPlanDialog>['onFile']; onClose: () => void; t: T; lang: string;
}) {
  return (
    <Suspense fallback={null}>
      <ErrorBoundary fallbackLabel="AppointmentPlanDialog" surface="recorder:AppointmentPlanDialog">
        <AppointmentPlanDialog
          drafts={draft.appointments}
          refused={draft.refused}
          overflow={draft.overflowAppointments}
          canGoogle={google.can}
          googleOffReason={google.reason}
          onFile={onFile}
          onClose={onClose}
          t={t}
          lang={lang}
        />
      </ErrorBoundary>
    </Suspense>
  );
}

/**
 * The « Tâches et rendez-vous » button and the two dialogs it opens in turn.
 * Writes nothing itself: each dialog's own button does, on the person's click.
 */
export default function MeetingFollowUp({
  modelText, heldAt, meetingTitle, meetingEventId, owner, trackLabels, source, lang, t, hint = false, onHinted,
}: Props) {
  const plan = useMeetingPlan();
  const todo = useTodoStore();
  const [stage, setStage] = useState<Stage>('idle');
  const recordingId = source.recordingId;
  /** The analysis kept for this recording. Read once: the panel is mounted per opening. */
  const [kept, setKept] = useState<KeptFollowUp | null>(() => readFollowUp(recordingId));
  const keptRef = useRef(kept);
  keptRef.current = kept;
  /** Storage refused the analysis: said, since the next press would pay for it again. */
  const [keepFailed, setKeepFailed] = useState(false);
  /**
   * The dialogs to skip for the draft on screen: those already filed when it
   * is the KEPT analysis, none for a fresh call. A ref set where the draft is
   * chosen, so the opening effect never reads the record of another call.
   */
  const doneRef = useRef<ReadonlySet<FollowUpStage>>(new Set());
  /** Everything with content is filed: where to see it. */
  const place = placeOf(kept);

  /**
   * The kept analysis: this panel's, or one that landed in storage after it
   * was mounted (the answer to an earlier panel closed while the model was
   * still reading, doc 112 §17.3).
   */
  const currentKept = (): KeptFollowUp | null => {
    if (keptRef.current) return keptRef.current;
    const late = readFollowUp(recordingId);
    if (late) {
      keptRef.current = late;
      setKept(late);
    }
    return late;
  };

  /** Show the kept analysis again from its first dialog not filed. False when there is none. */
  const reopenKept = (): boolean => {
    const k = currentKept();
    if (!k || stageAfter('idle', k.draft, filedParts(k)) === 'idle') return false;
    doneRef.current = filedParts(k);
    plan.restore(k.draft, k.cut);
    return true;
  };
  const reopenRef = useRef(reopenKept);
  reopenRef.current = reopenKept;

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [lit, setLit] = useState(false);
  const onHintedRef = useRef(onHinted);
  onHintedRef.current = onHinted;
  // 🪤 Focus without scrolling: scrollIntoView also scrolls every scrollable
  // ancestor, the board's own viewport included, while the camera is flying.
  useEffect(function showHintFromAfar() {
    if (!hint) return;
    onHintedRef.current?.();
    if (reopenRef.current()) return;
    buttonRef.current?.focus({ preventScroll: true });
    setLit(true);
  }, [hint]);
  // Its own effect: the hint drops to false at once (onHinted), and a timer
  // cleaned up by that change would leave the button lit for good.
  useEffect(() => {
    if (!lit) return undefined;
    const h = window.setTimeout(() => setLit(false), HINT_MS);
    return () => window.clearTimeout(h);
  }, [lit]);
  const [note, setNote] = useState<string | null>(null);
  const [google, setGoogle] = useState<{ can: boolean | null; reason: string | null }>({ can: null, reason: null });

  // A fresh draft opens the first dialog that has something to show.
  // 🪤 Keyed on the DRAFT (and the stable `clear`), never on `plan`: the hook
  // returns a new object every render, and re-running this after the tasks
  // dialog closed would send the person back to the tasks they just filed.
  const { draft: freshDraft, clear: clearPlan } = plan;
  useEffect(function openFirstDialogOfDraft() {
    if (!freshDraft) return;
    const next = stageAfter('idle', freshDraft, doneRef.current);
    if (next !== 'idle') setStage(next);
    else {
      setNote(t('recorder.followUp.nothing'));
      clearPlan();
    }
  }, [freshDraft, clearPlan, t]);

  // The Google box is offered only when the sign-in can write to the calendar.
  useEffect(function readGoogleWriteAccess() {
    if (stage !== 'appointments') return;
    let current = true;
    setGoogle({ can: null, reason: null });
    withDeadlineCode(window.mnemo.calendar.accountState(), 'TIMEOUT')
      .then((res) => {
        if (!current) return;
        if (res?.success && res.data?.canWrite) setGoogle({ can: true, reason: null });
        else setGoogle({ can: false, reason: t('recorder.followUp.googleOff') });
      })
      .catch((err: unknown) => {
        console.warn('[MeetingFollowUp] account state:', err instanceof Error ? err.message : 'error');
        if (current) setGoogle({ can: false, reason: t('recorder.followUp.googleOff') });
      });
    return () => { current = false; };
  }, [stage, t]);

  /** Ask the model, and keep what it answers for this recording. */
  const rerun = useCallback(async function rerunImpl() {
    setNote(null);
    doneRef.current = new Set();
    const fresh = await plan.run({ modelText, uiLanguage: lang, heldAt, ...(meetingTitle ? { meetingTitle } : {}), ...(owner ? { owner } : {}), trackLabels });
    if (!fresh) return;
    const next: KeptFollowUp = { draft: fresh, at: Date.now(), cut: isTranscriptCut(modelText), filed: {} };
    keptRef.current = next;
    setKeepFailed(!saveFollowUp(recordingId, next));
    setKept(next);
  }, [plan, modelText, lang, heldAt, meetingTitle, owner, trackLabels, recordingId]);

  /**
   * The main button: the kept analysis when there is one (no model call),
   * where its filed items went once all are filed, a model call otherwise.
   */
  const start = () => {
    setNote(null);
    if (reopenKept()) return;
    const k = keptRef.current;
    // Nothing left to open: everything with content is filed, or nothing was found.
    const where = k ? filedPlace(k) : null;
    if (where) {
      if (where === 'agenda') openAgendaWidget();
      else openTodoWidget(where.listKey);
      return;
    }
    // A kept analysis that found nothing says so again, for free.
    if (k) { setNote(t('recorder.followUp.nothing')); return; }
    void rerun();
  };

  /** Record what a dialog filed, so it is never offered again from the kept analysis. */
  const markFiled = useCallback((part: FollowUpPart, filed: FiledPart) => {
    const prev = keptRef.current;
    if (!prev) return;
    const next: KeptFollowUp = { ...prev, filed: { ...prev.filed, [part]: filed } };
    keptRef.current = next;
    setKeepFailed(!saveFollowUp(recordingId, next));
    setKept(next);
  }, [recordingId]);

  /** Close the current dialog and open the next one that has something to show. */
  const advance = useCallback(function advanceImpl(from: Stage) {
    const d = plan.draft;
    const next = d ? stageAfter(from, d, doneRef.current) : 'idle';
    setStage(next);
    if (next === 'idle') plan.clear();
  }, [plan]);

  // The spoken names meet the participants of the appointment this recording
  // belongs to. The Agenda is READ first when nobody has asked for it yet; one
  // that cannot be read is said in the dialog. The dialog opens once this is
  // settled, so its items never change under the person's hands.
  const [promiseItems, setPromiseItems] = useState<{ items: PromiseItem[]; agendaUnread: boolean } | null>(null);
  const promiseDrafts = plan.draft?.promises ?? null;
  useEffect(function readPromisePeople() {
    if (stage !== 'promises' || !promiseDrafts) { setPromiseItems(null); return; }
    let current = true;
    void readLinkedAttendees(meetingEventId).then(({ attendees, agendaUnread }) => {
      if (current) setPromiseItems({ items: resolvePromisePeople(promiseDrafts, attendees), agendaUnread });
    });
    return () => { current = false; };
  }, [stage, promiseDrafts, meetingEventId]);

  const onCreateTasks = useCallback(async function onCreateTasksImpl(p: TaskPlan) {
    // Reviewed in the dialog before it is written: no triage (doc 170).
    const result = await importTaskPlan({ ...p, origin: { by: 'chat' } }, t);
    if (result.ok) {
      setNote(t('recorder.followUp.tasksFiled', { count: result.added, list: result.label }));
      if (result.added > 0) markFiled('tasks', { at: Date.now(), count: result.added, listKey: result.key, list: result.label });
    }
    return result;
  }, [t, markFiled]);

  const onCreatePromises = useCallback(async function onCreatePromisesImpl(p: TaskPlan) {
    const result = await importTaskPlan({ ...p, origin: { by: 'chat' } }, t);
    if (result.ok) {
      setNote(t('promises.filed', { count: result.added, list: result.label }));
      if (result.added > 0) markFiled('promises', { at: Date.now(), count: result.added, listKey: result.key, list: result.label });
    }
    return result;
  }, [t, markFiled]);

  const onFile = useCallback(async function onFileImpl(items: AppointmentDraft[], alsoGoogle: boolean) {
    const report = await fileAppointments(items, alsoGoogle);
    if (!report.localError) {
      setNote(t('recorder.followUp.apptFiled', { count: report.added, google: report.inGoogle }));
      if (report.added > 0) markFiled('appointments', { at: Date.now(), count: report.added });
    }
    return report;
  }, [t, markFiled]);

  const keptLine = keptLineOf(kept, t, lang);
  const mainLabel = mainLabelOf(plan.planning, place, t);

  const draft = plan.draft;
  return (
    <>
      <MainButton buttonRef={buttonRef} lit={lit} kept={kept !== null} planning={plan.planning} place={place} onClick={start} label={mainLabel} t={t} />
      {/* Asking again is its own gesture: it is a model call, and the main
          button never is one once an analysis is kept. */}
      {kept && !plan.planning && <RerunButton onClick={() => void rerun()} t={t} />}
      {keptLine && !plan.planning && (
        <div data-testid="follow-up-kept" style={{ flexBasis: '100%', fontSize: 10, color: 'var(--text-muted)' }}>
          {keptLine}
        </div>
      )}
      {keepFailed && (
        <div data-testid="follow-up-not-kept" role="status" style={{ flexBasis: '100%', fontSize: 10, color: 'var(--accent-danger)' }}>
          {t('recorder.followUp.notKept')}
        </div>
      )}
      {plan.cut && (plan.planning || !!plan.draft || !!note) && (
        <div data-testid="follow-up-cut" style={{ flexBasis: '100%', fontSize: 10, color: 'var(--text-muted)' }}>
          {t('recorder.followUp.cut', { chars: MEETING_PLAN_MAX_CHARS })}
        </div>
      )}
      {(plan.error || note) && <FollowUpLine error={plan.error} errorDetail={plan.errorDetail} note={note} t={t} />}
      {/* Refused for want of Mnemosyne credit: the packs, under the failure line. */}
      <CreditPacksWhen when={[plan.error, plan.creditRefused]} testId="follow-up-credit-packs" style={{ flexBasis: '100%' }} />
      {draft && stage === 'tasks' && (
        <TasksDialog draft={draft} todoData={todo.data} onCreate={onCreateTasks} onClose={() => advance('tasks')} t={t} />
      )}
      {draft && stage === 'promises' && promiseItems && (
        <PromisesDialog
          draft={draft} promiseItems={promiseItems} source={source} todoData={todo.data}
          onCreate={onCreatePromises} onClose={() => advance('promises')} t={t}
        />
      )}
      {draft && stage === 'appointments' && (
        <AppointmentsDialog
          draft={draft} google={google} onFile={onFile}
          onClose={() => { setStage('idle'); plan.clear(); }} t={t} lang={lang}
        />
      )}
    </>
  );
}
