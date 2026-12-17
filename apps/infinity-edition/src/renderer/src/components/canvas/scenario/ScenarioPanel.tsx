// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScenarioPanel — the written face of a scenario (doc 164 §4, lot 1).
 *
 * It needs no transcription engine, no voice and no model: a weak PC runs the
 * whole scenario. The panel holds no rule of its own: it shows the step
 * lib/scenarios/scenarioRun says is current, and hands the person's answer
 * back to it.
 *
 * - A routine step (desktop, open…) runs through lib/routineRun's `runStep`,
 *   the routines' own executor, with the routines' settle between two steps;
 *   a refusal stops the scenario there, named.
 * - `drop`: a NATIVE drop zone (useGalleryDropZone, `claimAll`: this panel
 *   owns its area, so a payload it cannot use is said, never swallowed) and a
 *   picker. 🎭 A file without a path on the disk, or of a type the step does
 *   not take, stays on screen as refused with its reason.
 * - `ask`: her words become labels, shown as chips as she types; the chips
 *   are what the plan files into.
 * - `plan`: the measured rule (lib/scenarios/filingPlan): the name first, the
 *   text read only when the name says nothing, one file at a time with its
 *   own deadline, the file in reading named on screen with a clock, and a
 *   button that stops the reading after the file in flight (it says so the
 *   moment it is pressed: a control with no visible effect reads as dead).
 *
 * ⛔ It never closes on a click outside (doc 87 §7): Escape or Cancel. Escape
 * is heard on the panel itself, never on the window: a dialog opened above it
 * (the capture review, the voice assistant) closes on its own Escape without
 * taking the scenario and its answers with it.
 * ⛔ A dialog, not a work surface: its width is bounded so it never reaches
 * the dock or the view controls (doc 159 §12), like the empty desktop's line,
 * and its surface is OPAQUE for the same reason as that line's: it floats over
 * whatever is on the board and must be read against any of it.
 *
 * @module components/canvas/scenario/ScenarioPanel
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type MutableRefObject, type ReactNode, type SetStateAction } from 'react';
import { Check, FileText, Image as ImageIcon, Loader2, Mic, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadlineCode, withIpcTimeout } from '../../../lib/ipcTimeout';
import { filePathOf } from '../../../lib/filePathOf';
import { useGalleryDropZone } from '../../widgets/galleryDropZone';
import { CHOSEN_GREEN, glassBtn, glassPrimary } from '../../ui/planDialogStyles';
import { codeOf, defaultRoutineDeps, refusalText, runStep, stepLabel, STEP_SETTLE_MS } from '../../../lib/routineRun';
import { isRoutineStep, scenarioText, type DropAccept, type Scenario, type ScenarioStep } from '../../../lib/scenarios/scenarioModel';
import { parseTopics } from '../../../lib/scenarios/topics';
import { EXTRACT_TIMEOUT_MS, fileFamily, leafName } from '../../../lib/scenarios/scenarioFiles';
import { matchSubject, type CourseSnapshot } from '../../../lib/scenarios/courseVaults';
import { useCourseSetup } from './useCourseSetup';
import CourseRootLine from './CourseRootLine';
import FileJobStep from './FileJobStep';
import FiledCard from './FiledCard';
import {
  acceptedFiles, completeFileJob, completeRoutineStep, correctRow, currentStep, isFinished, needsText, planSummary,
  planTopics, proposeRow, startRun, submitAsk, submitDrop, submitPlan,
  type DroppedFile, type PlanReason, type PlanRow, type RunState, type TextRead,
} from '../../../lib/scenarios/scenarioRun';

const REASON_KEY: Record<PlanReason, string> = {
  'no-match': 'scenario.plan.reason.noMatch',
  'no-text': 'scenario.plan.reason.noText',
  'read-failed': 'scenario.plan.reason.readFailed',
  'not-read': 'scenario.plan.reason.notRead',
};

/** The courses as nobody has read them: handed to a file job that has nothing to file. */
const NO_COURSE: CourseSnapshot = { workspaceRoot: null, course: { parent: null, subjects: [] }, others: [] };

const glass: CSSProperties = { ...glassBtn, fontSize: '13px', padding: '8px 14px' };
const primary: CSSProperties = { ...glassPrimary, fontSize: '13px', padding: '8px 14px' };
const chip: CSSProperties = { ...glassBtn, fontSize: '13px', padding: '4px 10px' };
/** What is CHOSEN (a subject for a file): green fill, thick green edge, a halo (skill style-cartouche §2). */
const chosen: CSSProperties = {
  ...chip,
  background: `color-mix(in srgb, ${CHOSEN_GREEN} 22%, transparent)`,
  border: `2px solid color-mix(in srgb, ${CHOSEN_GREEN} 70%, transparent)`,
  boxShadow: `0 0 0 3px color-mix(in srgb, ${CHOSEN_GREEN} 20%, transparent)`,
};
const disabled: CSSProperties = { opacity: 0.45, cursor: 'default' };

function FamilyIcon({ family }: { family: DropAccept | null }) {
  if (family === 'image') return <ImageIcon size={14} aria-hidden />;
  if (family === 'audio') return <Mic size={14} aria-hidden />;
  return <FileText size={14} aria-hidden />;
}

type Setter<T> = Dispatch<SetStateAction<T>>;
type T = ReturnType<typeof useI18n>['t'];
type Refusal = { name: string; why: 'noPath' | 'badType' };
type Reading = { index: number; total: number; name: string; since: number };
type CourseSetupApi = ReturnType<typeof useCourseSetup>;
type CourseSetupView = CourseSetupApi['setup'];
type KnownSubject = Extract<CourseSetupView, { status: 'ready' }>['snapshot']['course']['subjects'][number];
type Parts = { body: ReactNode; actions: ReactNode };

/** What a step's body and actions are drawn from. */
interface StepCtx {
  t: T;
  scenario: Scenario;
  run: RunState;
  step: ScenarioStep | null;
  total: number;
  onClose: () => void;
  setRun: Setter<RunState>;
  picked: DroppedFile[];
  setPicked: Setter<DroppedFile[]>;
  refused: Refusal[];
  pickFailed: boolean;
  pickFile: () => Promise<void>;
  setZoneEl: Setter<HTMLDivElement | null>;
  dragOver: boolean;
  answer: string;
  setAnswer: Setter<string>;
  topics: string[];
  knownSubjects: KnownSubject[];
  setup: CourseSetupView;
  courseRoot: string | null;
  pickRoot: CourseSetupApi['pickRoot'];
  reload: CourseSetupApi['reload'];
  rows: PlanRow[] | null;
  setRows: Setter<PlanRow[] | null>;
  reading: Reading | null;
  now: number;
  stopping: boolean;
  stopRef: MutableRefObject<boolean>;
  setStopping: Setter<boolean>;
  planRefused: boolean;
  approvePlan: (planRows: PlanRow[]) => void;
}

interface Props {
  scenario: Scenario;
  onClose: () => void;
}

export default function ScenarioPanel({ scenario, onClose }: Props) {
  const { t } = useI18n();
  const [run, setRun] = useState<RunState>(() => startRun(scenario));
  const runRef = useRef(run);
  runRef.current = run;
  const step = currentStep(run);
  const total = scenario.steps.length;

  // ── drop ──
  const [picked, setPicked] = useState<DroppedFile[]>([]);
  const [refused, setRefused] = useState<Refusal[]>([]);
  const [pickFailed, setPickFailed] = useState(false);
  const pickingRef = useRef(false);
  const [zoneEl, setZoneEl] = useState<HTMLDivElement | null>(null);

  // ── ask ──
  const [answer, setAnswer] = useState('');
  const topics = useMemo(() => parseTopics(answer), [answer]);

  // ── her courses (doc 164 §5.0): the COURS vault, its subjects, the course root ──
  const { setup, pickRoot, reload } = useCourseSetup({
    enabled: scenario.steps.some(s => s.kind === 'job' && s.run.includes('file')),
  });
  const courseRoot = setup.status === 'ready' ? setup.root : null;
  const knownSubjects = setup.status === 'ready' ? setup.snapshot.course.subjects : [];

  // ── plan ──
  const [rows, setRows] = useState<PlanRow[] | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [stopping, setStopping] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const stopRef = useRef(false);
  /** The person's plan was refused by the run (a subject or a file it does not know): said, never swallowed. */
  const [planRefused, setPlanRefused] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // A step's answers belong to that step: a second question of the same kind
  // opens empty, never pre-filled with the first one's answer. Declared BEFORE
  // the plan's effect: on the same render it runs first, so the plan's reading
  // line is never wiped by it.
  // The panel also takes the focus back at each step (the button pressed may be
  // gone), so Escape is heard before any click; a field that took it stays.
  useEffect(() => {
    setPicked([]); setRefused([]); setPickFailed(false);
    setAnswer('');
    setRows(null); setReading(null); setStopping(false); setPlanRefused(false);
    const root = rootRef.current;
    if (root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
  }, [run.index]);

  // A routine step runs through the routines' own executor, after the same settle.
  useEffect(() => followRoutineStep(step, runRef, setRun), [step]);

  const addFiles = useCallback((entries: Array<{ name: string; path: string | null }>) => {
    addPickedFiles(entries, runRef, setPicked, setRefused);
  }, []);

  const dragOver = useGalleryDropZone(zoneEl, {
    enabled: step?.kind === 'drop',
    claimAll: true,
    onDrop: (dt) => dropOnZone(dt, t, setRefused, addFiles),
  });

  // The OS dialog stays open as long as she reads her folders: a latch, never a deadline.
  const pickFile = useCallback(() => pickOneFile(pickingRef, setPickFailed, addFiles), [addFiles]);

  // Entering the plan: one row per file, the text read only where the name says nothing.
  useEffect(() => readPlanFiles(step, runRef, stopRef, setStopping, setReading, setRows), [step]);

  // The clock of the file in reading: it moves while the extractor is silent (cleared with it).
  useEffect(() => {
    if (!reading) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [reading]);

  // The run refuses rows that are not her files under her subjects; on screen
  // that can only come from a bug, so it is said instead of a dead button.
  const approvePlan = (planRows: PlanRow[]) => {
    const next = submitPlan(run, planRows);
    if (next === run) {
      console.error('[scenario] the plan was refused by the run:', planRows);
      setPlanRefused(true);
      return;
    }
    setRun(next);
  };

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <strong style={{ fontSize: '15px' }}>{scenarioText(scenario.name, t)}</strong>
      {step && <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{t('scenario.stepOf', { index: run.index + 1, total })}</span>}
      <button type="button" onClick={onClose} aria-label={t('scenario.close')} title={t('scenario.close')} style={{ ...chip, marginLeft: 'auto', padding: '4px 8px' }}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );

  const { body, actions } = stepParts({
    t, scenario, run, step, total, onClose, setRun, picked, setPicked, refused, pickFailed, pickFile, setZoneEl, dragOver, answer, setAnswer, topics, knownSubjects, setup, courseRoot, pickRoot, reload, rows, setRows, reading, now, stopping, stopRef, setStopping, planRefused, approvePlan,
  });

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={scenarioText(scenario.name, t)}
      data-testid="scenario-panel"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      style={{
        outline: 'none',
        // Centred both ways: with the height capped at the viewport minus 120 px it never leaves the screen.
        position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)',
        width: 'min(640px, calc(100vw - 48px))',
        maxHeight: 'calc(100vh - 120px)', overflowY: 'auto',
        zIndex: 9100,
        display: 'flex', flexDirection: 'column', gap: '14px',
        padding: '16px',
        borderRadius: 'var(--widget-radius)',
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-panel)',
        color: 'var(--text-primary)',
      }}
    >
      {header}
      {body}
      {actions && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>{actions}</div>}
    </div>
  );
}

/** Runs a routine step through the routines' own executor; returns the effect's cleanup. */
function followRoutineStep(
  step: ScenarioStep | null, runRef: MutableRefObject<RunState>, setRun: Setter<RunState>,
): (() => void) | undefined {
  if (!step || !isRoutineStep(step)) return;
  let cancelled = false;
  const index = runRef.current.index;
  void (async () => {
    let outcome: { ok: boolean; code?: string };
    try {
      // A desktop switch replaces the window list on the NEXT render (doc 95).
      if (index > 0) await new Promise<void>((resolve) => { setTimeout(resolve, STEP_SETTLE_MS); });
      // Closed during the settle: no window opens for a scenario nobody runs.
      if (cancelled) return;
      const deps = await withDeadlineCode(defaultRoutineDeps(), 'TIMEOUT');
      if (cancelled) return;
      const res = await runStep(step, deps);
      outcome = { ok: res.ok, ...(res.code ? { code: res.code } : {}) };
    } catch (err) {
      console.error('[scenario] a routine step threw:', err);
      outcome = { ok: false, code: codeOf(err instanceof Error ? err.message : String(err)) };
    }
    if (!cancelled) setRun(prev => completeRoutineStep(prev, outcome));
  })();
  return () => { cancelled = true; };
}

/** Sorts picked or dropped entries into kept files and refusals. */
function addPickedFiles(
  entries: Array<{ name: string; path: string | null }>, runRef: MutableRefObject<RunState>,
  setPicked: Setter<DroppedFile[]>, setRefused: Setter<Refusal[]>,
): void {
  const ok: DroppedFile[] = [];
  const bad: Array<{ name: string; why: 'noPath' | 'badType' }> = [];
  const here = currentStep(runRef.current);
  for (const e of entries) {
    if (!e.path) { bad.push({ name: e.name, why: 'noPath' }); continue; }
    const f: DroppedFile = { path: e.path, name: leafName(e.path), family: fileFamily(e.path) };
    if (acceptedFiles(here, [f]).length === 0) { bad.push({ name: f.name, why: 'badType' }); continue; }
    ok.push(f);
  }
  setPicked(prev => [...prev, ...ok.filter(f => !prev.some(p => p.path === f.path))]);
  if (bad.length) setRefused(prev => [...prev, ...bad]);
}

/** A drop on the zone: its files, or a refusal when it carried none. */
function dropOnZone(
  dt: DataTransfer, t: T, setRefused: Setter<Refusal[]>,
  addFiles: (entries: Array<{ name: string; path: string | null }>) => void,
): void {
  const files = Array.from(dt.files ?? []);
  if (files.length === 0) {
    setRefused(prev => [...prev, { name: t('scenario.drop.unnamed'), why: 'noPath' }]);
    return;
  }
  addFiles(files.map(f => ({ name: f.name, path: filePathOf(f) })));
}

/** One file from the OS dialog, behind a latch. */
async function pickOneFile(
  pickingRef: MutableRefObject<boolean>, setPickFailed: Setter<boolean>,
  addFiles: (entries: Array<{ name: string; path: string | null }>) => void,
): Promise<void> {
  if (pickingRef.current) return;
  pickingRef.current = true;
  try {
    const p = await window.mnemo.dialog.selectFile();
    setPickFailed(false);
    if (p) addFiles([{ name: leafName(p), path: p }]);
  } catch (err) {
    console.error('[scenario] the file picker failed:', err);
    setPickFailed(true);
  } finally {
    pickingRef.current = false;
  }
}

/** Entering the plan: one row per file, the text read only where the name says nothing; returns the effect's cleanup. */
function readPlanFiles(
  step: ScenarioStep | null, runRef: MutableRefObject<RunState>, stopRef: MutableRefObject<boolean>,
  setStopping: Setter<boolean>, setReading: Setter<Reading | null>, setRows: Setter<PlanRow[] | null>,
): (() => void) | undefined {
  if (step?.kind !== 'plan') return;
  const state = runRef.current;
  const subjects = planTopics(state);
  const toRead = state.files.filter(f => needsText(f, subjects));
  stopRef.current = false;
  setStopping(false);
  let cancelled = false;
  void (async () => {
    const out: PlanRow[] = [];
    let k = 0;
    for (const f of state.files) {
      if (cancelled) return;
      let text: string | null = null;
      let read: TextRead = 'none';
      if (needsText(f, subjects)) {
        if (stopRef.current) {
          read = 'stopped';
        } else {
          k += 1;
          setReading({ index: k, total: toRead.length, name: f.name, since: Date.now() });
          try {
            const r = await withIpcTimeout(
              window.mnemo.conversation.extractDocument(f.path, { full: true }),
              'scenario.extractDocument', EXTRACT_TIMEOUT_MS,
            );
            if (r.success && r.data) { text = r.data.text; read = 'read'; } else {
              console.warn('[scenario] could not read', f.name, r.error);
              read = 'failed';
            }
          } catch (err) {
            // Past the deadline the extraction may go on in main; the plan moves on without it.
            console.warn('[scenario] reading timed out or failed:', f.name, err);
            read = 'failed';
          }
        }
      }
      out.push(proposeRow(f, text, read, subjects));
    }
    if (!cancelled) { setRows(out); setReading(null); setStopping(false); }
  })();
  return () => { cancelled = true; };
}

function stoppedParts(c: StepCtx): Parts {
  const { t, scenario, run, total, onClose } = c;
  if (!run.stopped) return { body: null, actions: null };
  const stoppedStep = scenario.steps[run.stopped.index];
  const body = (
    <p data-testid="scenario-stopped" style={{ margin: 0, color: 'var(--accent-danger-text)' }}>
      {t('scenario.stopped', {
        index: run.stopped.index + 1,
        total,
        step: stoppedStep && isRoutineStep(stoppedStep) ? stepLabel(stoppedStep, t) : t('scenario.stepOf', { index: run.stopped.index + 1, total }),
        reason: refusalText(run.stopped.code, t),
      })}
    </p>
  );
  const actions = <button type="button" onClick={onClose} style={glass}>{t('scenario.close')}</button>;
  return { body, actions };
}

function finishedParts(c: StepCtx): Parts {
  const { t, run, onClose, courseRoot } = c;
  let body: ReactNode;
  if (run.filed) {
    body = <FiledCard filed={run.filed} root={courseRoot} chipStyle={chip} glassStyle={glass} disabledStyle={disabled} />;
  } else if (run.plan) {
    const sum = planSummary(run.plan);
    const bySubject = new Map<string, number>();
    for (const r of run.plan) if (r.topic) bySubject.set(r.topic, (bySubject.get(r.topic) ?? 0) + 1);
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', color: CHOSEN_GREEN }}><Check size={16} aria-hidden />{t('scenario.done.title')}</strong>
        <span>{t('scenario.done.summary', { files: sum.files, subjects: sum.subjects, unplaced: sum.unplaced })}</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {[...bySubject].map(([subject, n]) => <span key={subject} style={chip}>{subject} · {n}</span>)}
          {sum.unplaced > 0 && <span style={{ ...chip, color: 'var(--text-muted)' }}>{t('scenario.plan.unplaced')} · {sum.unplaced}</span>}
        </div>
      </div>
    );
  } else {
    // A scenario may end without a plan (a pack that only opens windows and asks): never a blank panel.
    body = <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', color: CHOSEN_GREEN }}><Check size={16} aria-hidden />{t('scenario.done.ended')}</strong>;
  }
  const actions = <button type="button" onClick={onClose} style={primary}>{t('scenario.close')}</button>;
  return { body, actions };
}

function dropParts(c: StepCtx): Parts {
  const { t, onClose, setRun, picked, setPicked, refused, pickFailed, pickFile, setZoneEl, dragOver } = c;
  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div
        ref={setZoneEl}
        data-testid="scenario-drop-zone"
        style={{
          ...glass, cursor: 'default', padding: '22px', textAlign: 'center', justifyContent: 'center',
          borderStyle: 'dashed',
          ...(dragOver ? { border: `2px dashed color-mix(in srgb, ${CHOSEN_GREEN} 70%, transparent)` } : {}),
        }}
      >
        {t('scenario.drop.title')}
      </div>
      <div><button type="button" onClick={() => { void pickFile(); }} style={glass}>{t('scenario.drop.add')}</button></div>
      {pickFailed && <span style={{ color: 'var(--accent-danger-text)', fontSize: '12px' }}>{t('scenario.drop.pickFailed')}</span>}
      {picked.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {picked.map(f => (
            <li key={f.path} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
              <span title={f.family ? t(`scenario.family.${f.family}`) : undefined} style={{ display: 'flex' }}><FamilyIcon family={f.family} /></span>
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.path}>{f.name}</span>
              <button type="button" onClick={() => setPicked(prev => prev.filter(p => p.path !== f.path))} aria-label={t('scenario.drop.remove', { name: f.name })} title={t('scenario.drop.remove', { name: f.name })} style={{ ...chip, padding: '2px 6px' }}>
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {refused.length > 0 && (
        <ul data-testid="scenario-refused" style={{ listStyle: 'none', margin: 0, padding: 0, color: 'var(--text-muted)', fontSize: '12px' }}>
          {refused.map((r, i) => <li key={`${r.name}-${i}`}>{r.name} · {t(`scenario.drop.${r.why}`)}</li>)}
        </ul>
      )}
    </div>
  );
  const ready = picked.length > 0;
  const actions = (
    <>
      <button type="button" onClick={onClose} style={glass}>{t('scenario.cancel')}</button>
      <button type="button" disabled={!ready} onClick={() => setRun(prev => submitDrop(prev, picked))} style={{ ...primary, ...(ready ? {} : disabled) }}>{t('scenario.next')}</button>
    </>
  );
  return { body, actions };
}

function askParts(c: StepCtx, step: Extract<ScenarioStep, { kind: 'ask' }>): Parts {
  const { t, onClose, setRun, answer, setAnswer, topics, knownSubjects } = c;
  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <label htmlFor="scenario-ask" style={{ fontSize: '14px' }}>{scenarioText(step.question, t)}</label>
      <input
        id="scenario-ask"
        autoFocus
        value={answer}
        onChange={e => setAnswer(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && topics.length) setRun(prev => submitAsk(prev, topics)); }}
        placeholder={t('scenario.ask.placeholder')}
        style={{ ...glass, cursor: 'text', padding: '10px 14px', fontSize: '15px', outline: 'none' }}
      />
      {knownSubjects.length > 0 && (
        <div data-testid="scenario-known-subjects" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>
          <span>{t('scenario.ask.known')}</span>
          {knownSubjects.filter(s => !topics.some(tp => matchSubject(tp, [s]))).map(s => (
            <button
              key={s.id}
              type="button"
              onClick={() => setAnswer(prev => (prev.trim() ? `${prev.trim().replace(/[,;]$/, '')}, ${s.name}` : s.name))}
              style={{ ...chip, fontSize: '12px' }}
            >
              + {s.name}
            </button>
          ))}
        </div>
      )}
      {/* Typed labels, not choices: plain chips (green is for what she CHOSE, on the plan). */}
      {topics.length > 0 && (
        <div data-testid="scenario-topics" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {topics.map(topic => <span key={topic} style={chip}>{topic}</span>)}
        </div>
      )}
    </div>
  );
  const actions = (
    <>
      <button type="button" onClick={onClose} style={glass}>{t('scenario.cancel')}</button>
      <button type="button" disabled={!topics.length} onClick={() => setRun(prev => submitAsk(prev, topics))} style={{ ...primary, ...(topics.length ? {} : disabled) }}>{t('scenario.next')}</button>
    </>
  );
  return { body, actions };
}

function planParts(c: StepCtx): Parts {
  const { t, scenario, run, onClose, knownSubjects, setup, courseRoot, pickRoot, reload, rows, setRows, reading, now, stopping, stopRef, setStopping, planRefused, approvePlan } = c;
  const subjects = planTopics(run);
  // The folder is asked only when a `file` job follows: a pack that only plans moves nothing.
  const filesNext = scenario.steps.slice(run.index + 1).some(s => s.kind === 'job' && s.run.includes('file'));
  const anyPlaced = rows?.some(r => r.topic !== null) ?? false;
  const newSubjects = subjects.filter(s => !matchSubject(s, knownSubjects));
  const placeReady = !filesNext || !anyPlaced || (setup.status === 'ready' && setup.receiptsReadable && courseRoot !== null);
  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <span>{t('scenario.plan.title')}</span>
      {filesNext && (
        <CourseRootLine
          setup={setup}
          root={courseRoot}
          pickRoot={pickRoot}
          reload={reload}
          newSubjects={newSubjects}
          chipStyle={chip}
          primaryStyle={primary}
        />
      )}
      {reading && (
        <div data-testid="scenario-reading" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
          <Loader2 size={14} className="spin-animation" aria-hidden />
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('scenario.plan.reading', { index: reading.index, total: reading.total, name: reading.name, seconds: Math.max(0, Math.floor((now - reading.since) / 1000)) })}
          </span>
          <button
            type="button"
            disabled={stopping}
            onClick={() => { stopRef.current = true; setStopping(true); }}
            style={{ ...chip, fontSize: '12px', ...(stopping ? disabled : {}) }}
          >
            {stopping ? t('scenario.plan.stopping') : t('scenario.plan.stop')}
          </button>
        </div>
      )}
      {planRefused && <span data-testid="scenario-plan-refused" style={{ color: 'var(--accent-danger-text)', fontSize: '12px' }}>{t('scenario.plan.refused')}</span>}
      {rows && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {rows.map(row => (
            <li key={row.path} data-testid="scenario-plan-row" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', fontSize: '13px' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.path}>{row.name}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: '11px', whiteSpace: 'nowrap' }}>
                  {row.by ? t(`scenario.plan.by.${row.by}`) : row.reason ? t(REASON_KEY[row.reason]) : ''}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {subjects.map(subject => {
                  const on = row.topic === subject;
                  return (
                    <button key={subject} type="button" aria-pressed={on} onClick={() => setRows(prev => (prev ? correctRow(prev, row.path, subject) : prev))} style={on ? chosen : chip}>
                      {on && <Check size={12} aria-hidden style={{ marginRight: '4px', verticalAlign: '-2px' }} />}{subject}
                    </button>
                  );
                })}
                <button type="button" aria-pressed={row.topic === null} onClick={() => setRows(prev => (prev ? correctRow(prev, row.path, null) : prev))} style={row.topic === null ? chosen : { ...chip, color: 'var(--text-muted)' }}>
                  {t('scenario.plan.unplaced')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  const actions = (
    <>
      <button type="button" onClick={onClose} style={glass}>{t('scenario.cancel')}</button>
      <button type="button" disabled={!rows || !placeReady} onClick={() => { if (rows && placeReady) approvePlan(rows); }} style={{ ...primary, ...(rows && placeReady ? {} : disabled) }}>{t('scenario.plan.validate')}</button>
    </>
  );
  return { body, actions };
}

function fileJobParts(c: StepCtx): Parts {
  const { run, setRun, setup, courseRoot } = c;
  if (!run.plan) return { body: null, actions: null };
  const body = (
    <FileJobStep
      rows={run.plan}
      root={courseRoot ?? ''}
      snapshot={setup.status === 'ready' ? setup.snapshot : NO_COURSE}
      onDone={(result) => setRun(prev => completeFileJob(prev, result))}
      chipStyle={chip}
      disabledStyle={disabled}
    />
  );
  return { body, actions: null };
}

function stepParts(c: StepCtx): Parts {
  const { t, run, step, total, setup, onClose } = c;
  if (run.stopped) return stoppedParts(c);
  if (isFinished(run)) return finishedParts(c);
  if (step?.kind === 'drop') return dropParts(c);
  if (step?.kind === 'ask') return askParts(c, step);
  if (step?.kind === 'plan') return planParts(c);
  if (
    step?.kind === 'job' && step.run.length === 1 && step.run[0] === 'file' && run.plan
    // Nothing placed: nothing to file, so the courses need not have been read.
    && (setup.status === 'ready' || !run.plan.some(r => r.topic !== null))
  ) {
    return fileJobParts(c);
  }
  if (step && isRoutineStep(step)) {
    const body = (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Loader2 size={14} className="spin-animation" aria-hidden />
        <span>{stepLabel(step, t)}</span>
      </div>
    );
    return { body, actions: null };
  }
  if (step) {
    // A kind this build parses but does not run (a job other than `file`, offer):
    // the host never starts such a scenario (runnableScenarios), so this is a
    // guard, never a header over an empty panel. A `file` job whose courses
    // could not be read lands here too, and says it cannot run.
    const body = <p data-testid="scenario-unrunnable" style={{ margin: 0, color: 'var(--accent-danger-text)' }}>{t('scenario.unrunnable', { index: run.index + 1, total })}</p>;
    const actions = <button type="button" onClick={onClose} style={glass}>{t('scenario.close')}</button>;
    return { body, actions };
  }
  return { body: null, actions: null };
}
