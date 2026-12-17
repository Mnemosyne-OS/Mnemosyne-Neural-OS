// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureLearnPanel — teach your own pose for an action (doc 106 §31.7,
 * lot 1). A tab of the gesture studio.
 *
 *  0. Every gesture the channel reads, as the corner cheat-sheet words it
 *     for the poses in force (field report 2026-10-01: « mets à jour avec
 *     tous les gestes »). A list, nothing to press.
 *  1b. The apps' own actions (doc 106 §32, lot 2): each installed app that
 *     declares `gestures.actions` gets its tiles under its name. The app
 *     names the action; the person teaches the pose, like any other.
 *  1. The menu: one tile per learnable action, saying whether a pose is
 *     taught or the shipped gesture is in use.
 *  2. Teaching: « Show the gesture for Open the pad », three repetitions,
 *     each a countdown then the pose held still (poseCapture.ts). A refused
 *     repetition says why and is asked again.
 *  3. The verdict (learnedPose.ts): too spread, a pose the engine keeps, or
 *     too close to another taught pose — said BEFORE anything is written.
 *     Otherwise Validate writes it to gestures.json.
 *
 * The chain runs on its own after the first press: the hand that aimed at a
 * tile goes back into the pose, it does not aim again between repetitions.
 *
 * While the studio is open the engine sends nothing to the board
 * (gestureStudioStatus), so posing here triggers nothing behind.
 *
 * @module components/canvas/gesture/GestureLearnPanel
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn } from '../../settings/panelStyles';
import { withDeadline } from '../../../../../shared/lib/withDeadline';
import { GESTURE_DEBUG_FRAME_EVENT, type GestureDebugFrame } from './gestureDebugStatus';
import {
  CAPTURE_MS, CAPTURE_COUNTDOWN_S, shapedHand, judgeCapture,
  type CaptureFrame, type CaptureVerdict,
} from './poseCapture';
import { judgeLearned, type LearnVerdict } from './learnedPose';
import GestureShapeMeter from './GestureShapeMeter';
import { hudRows } from './gestureDescriptions';
import {
  LEARNABLE_ACTIONS, LEARNED_REPETITIONS, learnedFromSamples, appActionKey, parseAppActionKey,
  type GestureAssignments, type LearnableAction, type LearnedGesture, type LearnedGestures, type LearnedKey,
} from '../../../../../shared/gesture/gestureSettingsModel';
import { gesturesFromManifest, actionLabel, type ManifestGestureAction } from '../../../../../shared/plugins/cartridgeGestures';

/** Rule 9: a save that never answers. */
const SAVE_MS = 15_000;
/** Rule 9: the installed list, a local read. */
const APPS_MS = 15_000;

/** An installed app that declares its own gesture actions. */
interface AppActions {
  pluginId: string;
  name: string;
  actions: ManifestGestureAction[];
}

export interface GestureLearnPanelProps {
  assignments: GestureAssignments;
  learned: LearnedGestures;
  /** The pinch threshold in force: the human's calibration, or the default. */
  pinchOpen: number;
  /** Writes the new set of taught poses; true when main stored it. */
  onSave: (learned: LearnedGestures) => Promise<boolean>;
}

type Step = 'countdown' | 'holding' | 'review';

/** The key naming the gesture an action uses when no pose is taught. */
function defaultKey(action: LearnableAction, a: GestureAssignments): string {
  switch (action) {
    case 'pad': return 'gestures.learn.defaultOf.pad';
    case 'close': return 'gestures.learn.defaultOf.close';
    case 'recenter': return a.recenter === 'twoHand' ? 'gestures.learn.defaultOf.recenterTwo' : 'gestures.learn.defaultOf.recenterOne';
    default: return a.desktopSwitch === 'twoHand' ? 'gestures.learn.defaultOf.swipeTwo' : 'gestures.learn.defaultOf.swipeOne';
  }
}

const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };
const bad: React.CSSProperties = { ...hint, fontSize: '12px', color: 'var(--accent-warning-text, var(--text-secondary))' };

/** The menu of actions, and the teaching of one. */
export default function GestureLearnPanel({ assignments, learned, pinchOpen, onSave }: GestureLearnPanelProps) {
  const { t, lang } = useI18n();
  const [action, setAction] = useState<LearnedKey | null>(null);
  /** The apps' own actions: null while reading, an error, or the list. */
  const [apps, setApps] = useState<AppActions[] | null>(null);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('countdown');
  const [left, setLeft] = useState(CAPTURE_COUNTDOWN_S);
  const [count, setCount] = useState(0);
  /** Why the last repetition was refused, as a meter key suffix. */
  const [refusal, setRefusal] = useState<'tooFewFrames' | 'moved' | null>(null);
  const [candidate, setCandidate] = useState<LearnedGesture | null>(null);
  const [verdict, setVerdict] = useState<LearnVerdict | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The line the menu shows after a save or a forget. */
  const [flash, setFlash] = useState<string | null>(null);
  /** The hand-shape meter (lot 0), folded under the menu. */
  const [showMeter, setShowMeter] = useState(false);
  const samplesRef = useRef<number[][]>([]);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // The installed apps that declare gesture actions. A manifest the install
  // check would refuse shows nothing here either (same module).
  useEffect(() => {
    let alive = true;
    withDeadline('plugins.getInstalled', APPS_MS, window.mnemo.plugins.getInstalled())
      .then(res => {
        if (!alive) return;
        setApps(appsWithActions(res));
      })
      .catch(err => {
        console.error('[GESTURE LEARN] could not read the installed apps:', err);
        if (alive) setAppsError(err instanceof Error ? err.message : String(err));
      });
    return () => { alive = false; };
  }, []);

  const name = useCallback((a: LearnedKey) => actionName(a, t, apps, lang), [t, apps, lang]);

  const begin = useCallback((a: LearnedKey) => {
    samplesRef.current = [];
    setCount(0);
    setCandidate(null);
    setVerdict(null);
    setRefusal(null);
    setSaveError(null);
    setFlash(null);
    setLeft(CAPTURE_COUNTDOWN_S);
    setStep('countdown');
    setAction(a);
  }, []);

  /** One repetition ended: keep it, ask again, or judge the three. */
  const finish = useCallback((v: CaptureVerdict) => {
    if (!action) return;
    endRepetition(v, action, learned, pinchOpen, samplesRef, {
      setRefusal, setLeft, setStep, setCount, setCandidate, setVerdict,
    });
  }, [action, learned, pinchOpen]);
  const finishRef = useRef(finish);
  finishRef.current = finish;

  // The countdown before each repetition (rule 13: cleared on every exit).
  useEffect(() => {
    if (!action || step !== 'countdown') return;
    return runCountdown(setLeft, setStep);
  }, [action, step]);

  // The pose held still: collect the frames, then judge them.
  useEffect(() => {
    if (!action || step !== 'holding') return;
    return holdPose(finishRef);
  }, [action, step]);

  const write = useCallback(async (next: LearnedGestures, done: string) => {
    await saveLearned(next, done, onSave, aliveRef, t, { setSaving, setSaveError, setAction, setFlash });
  }, [onSave, t]);

  const validate = () => {
    if (!action || !candidate || !verdict?.ok) return;
    void write({ ...learned, [action]: candidate }, t('gestures.learn.saved', { action: name(action) }));
  };

  const forget = (a: LearnedKey) => {
    const next = { ...learned };
    delete next[a];
    void write(next, t('gestures.learn.forgotten', { action: name(a) }));
  };

  /** One tile: the action's name, whether a pose is taught, and Forget. */
  const tile = (a: LearnedKey, testId: string, untaught: string) => {
    const taught = learned[a];
    return (
      <div key={a} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <button
          type="button"
          data-testid={`gesture-learn-tile-${testId}`}
          data-gesture-button={`learn-${testId}`}
          disabled={saving}
          onClick={() => begin(a)}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '4px',
            textAlign: 'left', padding: '12px 14px', borderRadius: '10px', cursor: 'pointer',
            background: taught ? 'rgba(120, 220, 160, 0.10)' : 'transparent',
            border: `1px solid ${taught ? 'rgba(120, 220, 160, 0.45)' : 'var(--border-subtle)'}`,
            color: 'var(--text-primary)', fontFamily: 'inherit',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 600 }}>{name(a)}</span>
          <span data-testid={`gesture-learn-status-${testId}`} style={{ ...hint, fontSize: '11px' }}>
            {taught ? t('gestures.learn.status.learned') : untaught}
          </span>
        </button>
        {taught && (
          <button
            type="button"
            data-testid={`gesture-learn-forget-${testId}`}
            data-gesture-button={`learn-forget-${testId}`}
            disabled={saving}
            onClick={() => forget(a)}
            style={{ ...panelBtn, alignSelf: 'flex-start', fontSize: '11px' }}
          >
            {t('gestures.learn.forget')}
          </button>
        )}
      </div>
    );
  };

  const view: PanelView = {
    t, assignments, learned, saving, flash, saveError, apps, appsError, showMeter, setShowMeter, tile, name, action,
    count, step, left, refusal, verdict, verdictLine: null, validate, begin, setAction,
  };

  // ── The menu ────────────────────────────────────────────────────────────
  if (!action) {
    return menuView(view);
  }

  // ── Teaching one action ─────────────────────────────────────────────────
  return teachView({ ...view, action, verdictLine: verdictText(verdict, t, name) });
}

type Translate = ReturnType<typeof useI18n>['t'];

/** The setters the end of a repetition writes. */
interface RepetitionSetters {
  setRefusal: (v: 'tooFewFrames' | 'moved' | null) => void;
  setLeft: (v: number) => void;
  setStep: (v: Step) => void;
  setCount: (v: number) => void;
  setCandidate: (v: LearnedGesture | null) => void;
  setVerdict: (v: LearnVerdict | null) => void;
}

/** The setters a save writes. */
interface SaveSetters {
  setSaving: (v: boolean) => void;
  setSaveError: (v: string | null) => void;
  setAction: (v: LearnedKey | null) => void;
  setFlash: (v: string | null) => void;
}

/** Everything the menu and the teaching read. */
interface PanelView {
  t: Translate;
  assignments: GestureAssignments;
  learned: LearnedGestures;
  saving: boolean;
  flash: string | null;
  saveError: string | null;
  apps: AppActions[] | null;
  appsError: string | null;
  showMeter: boolean;
  setShowMeter: (f: (v: boolean) => boolean) => void;
  tile: (a: LearnedKey, testId: string, untaught: string) => JSX.Element;
  name: (a: LearnedKey) => string;
  action: LearnedKey | null;
  count: number;
  step: Step;
  left: number;
  refusal: 'tooFewFrames' | 'moved' | null;
  verdict: LearnVerdict | null;
  verdictLine: string | null;
  validate: () => void;
  begin: (a: LearnedKey) => void;
  setAction: (v: LearnedKey | null) => void;
}

/** The installed apps that declare gesture actions; a refused list throws. */
function appsWithActions(res: Awaited<ReturnType<typeof window.mnemo.plugins.getInstalled>>): AppActions[] {
  if (!res?.success || !res.plugins) throw new Error(res?.error ?? 'no list');
  const out: AppActions[] = [];
  for (const p of res.plugins) {
    const g = gesturesFromManifest(p.manifest);
    if (!g.ok || g.actions.length === 0) continue;
    const display = (p.manifest as { displayName?: unknown } | undefined)?.displayName;
    out.push({ pluginId: p.id, name: typeof display === 'string' && display ? display : (p.name ?? p.id), actions: g.actions });
  }
  return out;
}

/** An action's name: the shipped key, the app's own label, or the raw id. */
function actionName(a: LearnedKey, t: Translate, apps: AppActions[] | null, lang: string): string {
  const app = parseAppActionKey(a);
  if (!app) return t(`gestures.learn.action.${a}`);
  const found = apps?.find(x => x.pluginId === app.pluginId)?.actions.find(x => x.id === app.actionId);
  return found ? actionLabel(found, lang) : app.actionId;
}

/** One repetition ended: keep it, ask again, or judge the three. */
function endRepetition(
  v: CaptureVerdict,
  action: LearnedKey,
  learned: LearnedGestures,
  pinchOpen: number,
  samplesRef: MutableRefObject<number[][]>,
  s: RepetitionSetters,
): void {
  const { setRefusal, setLeft, setStep, setCount, setCandidate, setVerdict } = s;
  if (!v.ok) {
    setRefusal(v.reason);
    setLeft(CAPTURE_COUNTDOWN_S);
    setStep('countdown');
    return;
  }
  setRefusal(null);
  const next = [...samplesRef.current, v.vec];
  samplesRef.current = next;
  setCount(next.length);
  if (next.length < LEARNED_REPETITIONS) {
    setLeft(CAPTURE_COUNTDOWN_S);
    setStep('countdown');
    return;
  }
  const g = learnedFromSamples(next, new Date().toISOString());
  setCandidate(g);
  setVerdict(g ? judgeLearned(g, action, learned, pinchOpen) : { ok: false, reason: 'spread' });
  setStep('review');
}

/** The countdown before each repetition; returns its clearing (rule 13). */
function runCountdown(setLeft: (n: number) => void, setStep: (s: Step) => void): () => void {
  let n = CAPTURE_COUNTDOWN_S;
  const id = setInterval(() => {
    n -= 1;
    if (n > 0) { setLeft(n); return; }
    clearInterval(id);
    setStep('holding');
  }, 1000);
  return () => clearInterval(id);
}

/** The pose held still: collect the frames, then judge them; returns the cleanup. */
function holdPose(finishRef: MutableRefObject<(v: CaptureVerdict) => void>): () => void {
  const frames: CaptureFrame[] = [];
  const onFrame = (e: Event) => {
    const h = shapedHand((e as CustomEvent<GestureDebugFrame>).detail);
    if (h?.shape) frames.push({ shape: h.shape, x: h.x, y: h.y });
  };
  window.addEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
  const id = setTimeout(() => finishRef.current(judgeCapture(frames)), CAPTURE_MS);
  return () => {
    clearTimeout(id);
    window.removeEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
  };
}

/** Writes the taught poses; a refusal or a throw is said, success goes back to the menu. */
async function saveLearned(
  next: LearnedGestures,
  done: string,
  onSave: (learned: LearnedGestures) => Promise<boolean>,
  aliveRef: MutableRefObject<boolean>,
  t: Translate,
  s: SaveSetters,
): Promise<void> {
  const { setSaving, setSaveError, setAction, setFlash } = s;
  setSaving(true);
  setSaveError(null);
  try {
    const ok = await withDeadline('gesture learn save', SAVE_MS, onSave(next));
    if (!aliveRef.current) return;
    if (!ok) { setSaveError(t('gestures.learn.saveRefused')); return; }
    setAction(null);
    setFlash(done);
  } catch (err) {
    console.error('[GESTURE LEARN] could not save the taught pose:', err);
    if (aliveRef.current) setSaveError(err instanceof Error ? err.message : String(err));
  } finally {
    if (aliveRef.current) setSaving(false);
  }
}

/** Why the three repetitions are not kept, or null when they are. */
function verdictText(verdict: LearnVerdict | null, t: Translate, name: (a: LearnedKey) => string): string | null {
  return verdict && !verdict.ok
    ? verdict.reason === 'spread' ? t('gestures.learn.spread')
      : verdict.reason === 'reserved' ? t(`gestures.learn.reserved.${verdict.pose}`)
      : t('gestures.learn.near', { action: name(verdict.action) })
    : null;
}

/** The menu: every gesture, the tiles, the apps' actions, the meter. */
function menuView(view: PanelView): JSX.Element {
  const { t, assignments, flash, saveError, apps, appsError, showMeter, setShowMeter, tile } = view;
  return (
    <div data-testid="gesture-learn-menu" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <p style={hint}>{t('gestures.learn.hint')}</p>
      {flash && <p data-testid="gesture-learn-flash" style={{ ...hint, color: 'var(--accent-success-text, var(--text-secondary))' }}>{flash}</p>}
      {saveError && <p data-testid="gesture-learn-error" style={bad}>{t('gestures.learn.saveFailed', { error: saveError })}</p>}
      <section data-testid="gesture-learn-all" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <p style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{t('gestures.learn.allTitle')}</p>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '4px 12px' }}>
          {hudRows(assignments).map(row => (
            <li key={row.id} data-testid={`gesture-learn-all-${row.id}`} style={{ display: 'flex', gap: '8px', alignItems: 'baseline', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              <span aria-hidden="true" style={{ width: 28, flexShrink: 0, textAlign: 'center' }}>{row.icon}</span>
              <span>{t(row.labelKey)}</span>
            </li>
          ))}
        </ul>
      </section>
      <p style={{ margin: '6px 0 0', fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{t('gestures.learn.teachTitle')}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' }}>
        {LEARNABLE_ACTIONS.map(a => tile(a, a, t('gestures.learn.status.default', { gesture: t(defaultKey(a, assignments)) })))}
      </div>
      {/* The apps' own actions, under each app's name (doc 106 §32). */}
      {apps === null && !appsError && <p data-testid="gesture-learn-apps-loading" style={hint}>{t('gestures.learn.appsLoading')}</p>}
      {appsError && <p data-testid="gesture-learn-apps-error" style={bad}>{t('gestures.learn.appsFailed', { error: appsError })}</p>}
      {apps && apps.length > 0 && (
        <section data-testid="gesture-learn-apps" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <p style={{ margin: '6px 0 0', fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{t('gestures.learn.appsTitle')}</p>
          {apps.map(app => (
            <div key={app.pluginId} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <p style={{ ...hint, fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>{app.name}</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' }}>
                {app.actions.map(act => tile(appActionKey(app.pluginId, act.id), `app-${app.pluginId}-${act.id}`, t('gestures.learn.status.noPose')))}
              </div>
            </div>
          ))}
        </section>
      )}
      <button
        type="button"
        data-testid="gesture-learn-meter-toggle"
        data-gesture-button="learn-meter"
        aria-expanded={showMeter}
        onClick={() => setShowMeter(v => !v)}
        style={{ ...panelBtn, alignSelf: 'flex-start', fontSize: '11px' }}
      >
        {showMeter ? t('gestures.learn.measureHide') : t('gestures.learn.measure')}
      </button>
      {showMeter && <GestureShapeMeter />}
    </div>
  );
}

/** Teaching one action: the repetitions, the step, the verdict, the buttons. */
function teachView(view: PanelView & { action: LearnedKey }): JSX.Element {
  const { t, saving, saveError, name, action, count, step, left, refusal, verdict, verdictLine, validate, begin, setAction } = view;
  return (
    <div data-testid="gesture-learn-teach" style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center', textAlign: 'center' }}>
      <p style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>
        {t('gestures.learn.show', { action: name(action) })}
      </p>
      <div data-testid="gesture-learn-count" aria-label={t('gestures.learn.rep', { n: Math.min(count + 1, LEARNED_REPETITIONS) })} style={{ display: 'flex', gap: '8px' }}>
        {Array.from({ length: LEARNED_REPETITIONS }, (_, i) => (
          <span key={i} style={{
            width: 14, height: 14, borderRadius: '50%',
            background: i < count ? 'hsl(140, 70%, 60%)' : 'transparent',
            border: '2px solid rgba(255,255,255,0.45)',
          }} />
        ))}
      </div>

      {step !== 'review' && (
        <p data-testid="gesture-learn-step" style={{ margin: 0, fontSize: '22px', fontWeight: 600, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
          {step === 'countdown' ? t('gestures.learn.countdown', { n: left }) : t('gestures.learn.hold')}
        </p>
      )}
      {step !== 'review' && refusal && <p data-testid="gesture-learn-refusal" style={bad}>{t(`gestures.meter.${refusal}`)}</p>}

      {step === 'review' && (
        verdict?.ok
          ? <p data-testid="gesture-learn-ready" style={{ ...hint, fontSize: '12.5px', color: 'var(--text-secondary)' }}>{t('gestures.learn.ready')}</p>
          : <p data-testid="gesture-learn-verdict" style={bad}>{verdictLine}</p>
      )}
      {saveError && <p data-testid="gesture-learn-error" style={bad}>{t('gestures.learn.saveFailed', { error: saveError })}</p>}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
        {step === 'review' && verdict?.ok && (
          <button type="button" data-testid="gesture-learn-validate" data-gesture-button="learn-validate" disabled={saving} onClick={validate} style={panelBtn}>
            {saving ? t('gestures.learn.saving') : t('gestures.learn.validate')}
          </button>
        )}
        {step === 'review' && (
          <button type="button" data-testid="gesture-learn-restart" data-gesture-button="learn-restart" disabled={saving} onClick={() => begin(action)} style={panelBtn}>
            {t('gestures.learn.restart')}
          </button>
        )}
        <button type="button" data-testid="gesture-learn-back" data-gesture-button="learn-back" disabled={saving} onClick={() => setAction(null)} style={panelBtn}>
          {t('gestures.learn.back')}
        </button>
      </div>
    </div>
  );
}
