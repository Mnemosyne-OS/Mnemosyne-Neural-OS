// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WorkCard — what the machine is doing, where the eye goes.
 *
 * Tony's design, 2026-09-01: the wave's question and the work that follows it
 * are one object that changes state, not three things in three places. It
 * arrives expanded under the header, folds to a thin bar once it has been read,
 * and can be pinned open or asked to ring when it finishes.
 *
 * ⚖️ What it will NOT do:
 *
 *  - print a percentage it did not measure. A task with no census draws an
 *    indeterminate sweep, and the total time says "estimating" rather than 0;
 *  - claim a job is "working". A row means the job reported recently
 *    (`useShellWork` drops it on silence for the one channel that never says
 *    it is done);
 *  - block anything. Centred is not modal — the stack lets clicks through
 *    everywhere except on the card itself.
 *
 * ## 2026-09-06 — two smaller shapes
 *
 * The field complaint was the cost of MOVING it during a wave (fixed in
 * `ShellCardStack`), and underneath it a second one: a 380px card over the
 * board is a lot of screen for a line of progress. The readout now has three
 * forms and the human picks:
 *
 *  - **full** — a row per job, what it always was;
 *  - **mini** — one pill: the count, the remaining time, one bar. Still
 *    floating, still movable;
 *  - **anchored** — no card at all. The readout moves into the window's own
 *    header (`WorkHeaderReadout`), where it covers nothing and cannot be
 *    dragged — which also makes it the cheapest thing it can be during a wave,
 *    since the gesture that started all this no longer exists.
 *
 * 🚨 Anchored, this component subscribes to NOTHING. Hooks run before a
 * component may decide to render nothing, so a plain early `return null` would
 * have left a full set of IPC listeners alive for a surface nobody can see,
 * doing the work twice on every event of a wave — the defect doc 63 §13.10
 * names for the retired beta HUD.
 */
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import {
  Loader2, Bell, BellOff, Pin, PinOff, ChevronDown, ChevronUp,
  Minimize2, Maximize2, Anchor, X, Snail, Zap, AudioLines,
} from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useVoiceHold } from './voice/useVoiceHold';
import { useShellWork } from './useShellWork';
import { taskPercent, elapsedSeconds, type WorkTask } from './shellWorkModel';
import { formatDuration } from './updateDownloadFormat';
import WorkProgressBar from './WorkProgressBar';
import { useWorkChime } from './useWorkChime';
import { useWorkPrefs, patchWorkPrefs } from './workCardPrefsStore';
import { etaDisplay, meanPercent } from './workCardModel';

/** How long the card stays open before folding itself away. */
const AUTO_FOLD_MS = 6_000;

/**
 * Under this, the running clock says nothing: "since 2 s" is noise, and the
 * clock is there for the job that has been "estimating" for minutes.
 */
const ELAPSED_SHOWN_FROM_S = 10;

/** Rule 9: a cancel that never answers must not leave the button spinning. */
const CANCEL_TIMEOUT_MS = 15_000;

type CancelState = 'idle' | 'cancelling' | 'failed';
type FastState = 'idle' | 'asking' | 'failed';

/**
 * Ask main to lift the pacing of a slowed-down wave. Resolves to whether the
 * press landed; never throws. `accelerated: false` counts as done: the wave
 * finished or already runs fast, and its next event redraws the row.
 */
async function accelerateWave(vaultId: string): Promise<boolean> {
  const call = window.mnemo?.docwatch?.accelerateWave?.(vaultId);
  if (!call) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      call,
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), CANCEL_TIMEOUT_MS); }),
    ]);
    if (!res) { console.warn('[WorkCard] accelerate did not answer in time'); return false; }
    if (!res.success) { console.warn('[WorkCard] accelerate refused:', res.error); return false; }
    return true;
  } catch (err) {
    console.warn('[WorkCard] accelerate failed:', err);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Ask main to stop the document-image catch-up. Resolves to what happened;
 * never throws. `running: false` counts as done: the pass ended on its own
 * between the frame that drew the button and the press, and its close is
 * already on its way.
 */
async function cancelDocImages(): Promise<boolean> {
  const call = window.mnemo?.theia?.cancelDocImages?.();
  if (!call) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      call,
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), CANCEL_TIMEOUT_MS); }),
    ]);
    if (!res) { console.warn('[WorkCard] cancel of the image catch-up did not answer in time'); return false; }
    if (!res.success) { console.warn('[WorkCard] cancel of the image catch-up refused:', res.error); return false; }
    return true;
  } catch (err) {
    console.warn('[WorkCard] cancel of the image catch-up failed:', err);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const iconBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 22, height: 22, borderRadius: 6, cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-muted)',
};

/** One job's own line. */
function TaskRow({ task, label, sim }: { task: WorkTask; label: string; sim: string }): React.JSX.Element {
  const { t } = useI18n();
  const [cancel, setCancel] = useState<CancelState>('idle');
  // Only the job that can honour it gets a cancel. A button on a row that
  // cannot stop is a control that does nothing.
  const cancellable = task.kind === 'docImages' && !task.simulated;
  const onCancel = (): void => {
    setCancel('cancelling');
    void cancelDocImages().then(ok => { if (!ok) setCancel('failed'); });
  };
  // The slow lane gets its own badge and the way out of it, on the row itself.
  const slowed = !!task.throttled && !task.paused;
  const [fast, setFast] = useState<FastState>('idle');
  // A row that leaves the slow lane forgets the press, so a later slowed wave
  // of the same vault starts from a live button.
  useEffect(() => { if (!slowed) setFast('idle'); }, [slowed]);
  const canGoFast = slowed && task.kind === 'ingest' && !!task.vaultId && !task.simulated;
  const onFast = (): void => {
    if (!task.vaultId) return;
    setFast('asking');
    void accelerateWave(task.vaultId).then(ok => { if (!ok) setFast('failed'); });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 11 }}>
        <span style={{ color: 'var(--text-secondary)', flexShrink: 0 }}>{label}</span>
        {/* Never silent about it: an invented number that looks measured is the
            one thing this card must not produce. */}
        {task.simulated && (
          <span
            data-testid="simulated-tag"
            style={{
              flexShrink: 0, fontSize: 9.5, letterSpacing: 0.3, textTransform: 'uppercase',
              padding: '1px 5px', borderRadius: 4,
              color: 'var(--accent-warning-text, #e0a030)',
              border: '1px solid var(--accent-warning-text, #e0a030)',
            }}
          >
            {sim}
          </span>
        )}
        {slowed && (
          <span
            data-testid="work-throttled-badge"
            style={{
              flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3,
              alignSelf: 'center', fontSize: 10, fontWeight: 600,
              padding: '1px 6px', borderRadius: 999,
              color: 'var(--accent-warning-text)',
              background: 'var(--accent-warning-bg)',
              border: '1px solid var(--accent-warning-border)',
            }}
          >
            <Snail size={10} />
            {t('work.throttled')}
          </span>
        )}
        <span style={{
          flex: 1, minWidth: 0, color: 'var(--text-muted)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {task.subject}{task.detail ? ` · ${task.detail}` : ''}
        </span>
        {/* A count only when there is one. "0/0" is not progress. */}
        {task.total !== null && task.done !== null && (
          <span style={{ color: 'var(--text-muted)', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
            {task.done}/{task.total}
          </span>
        )}
        {canGoFast && (
          <button
            type="button"
            data-testid="work-go-fast"
            title={t('work.goFastHint')}
            disabled={fast === 'asking'}
            onClick={onFast}
            style={{
              flexShrink: 0, alignSelf: 'center',
              display: 'inline-flex', alignItems: 'center', gap: 3,
              padding: '2px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 600,
              cursor: fast === 'asking' ? 'default' : 'pointer',
              color: 'var(--accent-violet, #7c4dff)',
              background: 'transparent',
              border: '1px solid var(--accent-violet, #7c4dff)',
              opacity: fast === 'asking' ? 0.6 : 1,
            }}
          >
            <Zap size={10} />
            {t('work.goFast')}
          </button>
        )}
        {cancellable && (
          <button
            type="button"
            data-testid="work-cancel"
            aria-label={t('work.cancel')}
            title={t('work.cancel')}
            disabled={cancel === 'cancelling'}
            style={{ ...iconBtn, width: 18, height: 18, flexShrink: 0, cursor: cancel === 'cancelling' ? 'default' : 'pointer' }}
            onClick={onCancel}
          >
            <X size={12} />
          </button>
        )}
      </div>
      {/* The press is answered on screen: the document in flight finishes
          first, and a row that just sat there would read as a dead button. */}
      {cancel !== 'idle' && (
        <span data-testid="work-cancel-state" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          {t(cancel === 'cancelling' ? 'work.cancelling' : 'work.cancelFailed')}
        </span>
      )}
      {fast === 'failed' && (
        <span data-testid="work-go-fast-failed" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          {t('work.goFastFailed')}
        </span>
      )}
      <WorkProgressBar percent={taskPercent(task)} muted={task.throttled || task.paused} />
    </div>
  );
}

export default function WorkCard(): React.JSX.Element | null {
  const { t } = useI18n();
  const prefs = useWorkPrefs();
  const { tasks, summary } = useShellWork({ enabled: !prefs.anchored });
  // [DOC-178 §14] While Tony talks to the orb the work is parked, not running:
  // the card says it waits for the end of the conversation (Tony, 2026-11-24).
  const voiceHeld = useVoiceHold(!prefs.anchored);
  const [expanded, setExpanded] = useState(true);
  const foldTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const working = tasks.length > 0;
  const mini = prefs.mini;
  const [now, setNow] = useState(() => Date.now());

  useWorkChime({ working, notify: prefs.notify, active: !prefs.anchored });

  // Open on arrival, fold once it has had time to be read. Pinned means the
  // human decided, so nothing folds under them; mini has nothing to fold.
  useEffect(() => foldOnWork(working, prefs.pinned || mini, foldTimer, setExpanded), [working, prefs.pinned, mini]);

  // The running clock ticks only while something runs with no estimate: that
  // is the one case where it is the only number on the line (rule 13 spirit —
  // no timer for a card that is not showing it).
  const eta = etaDisplay(summary);
  const clockNeeded = working && !prefs.anchored && !voiceHeld && eta.kind === 'estimating';
  useEffect(() => {
    if (!clockNeeded) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [clockNeeded]);

  // The readout lives in the header instead — and nothing above subscribed.
  if (prefs.anchored) return null;
  if (!working) return null;

  const etaText = etaLine(t, voiceHeld, eta, clockNeeded ? elapsedSeconds(tasks, now) : null);
  const view: CardView = { t, prefs, tasks, summary, voiceHeld, expanded, setExpanded, mini, etaText };

  return (
    <div
      data-testid="work-card"
      data-form={mini ? 'mini' : 'full'}
      style={{
        pointerEvents: 'auto',
        // Mini is a pill, not a narrower card: it takes the width of what it
        // says and centres itself in the stack rather than stretching.
        ...(mini
          ? { alignSelf: 'center', width: 'auto', maxWidth: '100%' }
          : { width: '100%' }),
        background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
        borderRadius: 12,
        padding: mini ? '5px 8px 5px 10px' : (expanded ? '12px 13px' : '8px 12px'),
        boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
        display: 'flex', flexDirection: 'column',
        gap: !mini && expanded ? 10 : 0,
      }}
    >
      {cardHead(view)}

      {!mini && expanded && taskRows(view)}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the head and the rows read. */
interface CardView {
  t: Translate;
  prefs: ReturnType<typeof useWorkPrefs>;
  tasks: WorkTask[];
  summary: ReturnType<typeof useShellWork>['summary'];
  voiceHeld: boolean;
  expanded: boolean;
  setExpanded: Dispatch<SetStateAction<boolean>>;
  mini: boolean;
  etaText: string;
}

/**
 * Open on arrival, fold once it has had time to be read. `held` (pinned or
 * mini) means nothing folds. Returns the cleanup of the fold timer.
 */
function foldOnWork(
  working: boolean, held: boolean,
  foldTimer: MutableRefObject<ReturnType<typeof setTimeout> | null>, setExpanded: (v: boolean) => void,
): (() => void) | undefined {
  if (foldTimer.current) { clearTimeout(foldTimer.current); foldTimer.current = null; }
  if (!working) { setExpanded(true); return undefined; }   // ready for the next burst
  if (held) { setExpanded(true); return undefined; }
  foldTimer.current = setTimeout(() => { setExpanded(false); foldTimer.current = null; }, AUTO_FOLD_MS);
  return () => {
    if (foldTimer.current) { clearTimeout(foldTimer.current); foldTimer.current = null; }
  };
}

/** The remaining time as the head says it: held by the voice, estimating (since…), paused, or about / at least. */
function etaLine(t: Translate, voiceHeld: boolean, eta: ReturnType<typeof etaDisplay>, elapsed: number | null): string {
  const sinceText = elapsed !== null && elapsed >= ELAPSED_SHOWN_FROM_S
    ? ` · ${t('work.runningFor').replace('{d}', formatDuration(elapsed))}`
    : '';
  const etaText = voiceHeld ? t('work.voiceWaitResume')
    : eta.kind === 'estimating' ? t('work.estimating') + sinceText
      : eta.kind === 'paused' ? t('work.paused')
      : eta.kind === 'eta'
        ? (eta.atLeast ? '≥ ' : '~ ') + formatDuration(eta.seconds)
        : '';
  return etaText;
}

/** The head of the card: its state, its title or its count, the slow lane, and its buttons. */
function cardHead(view: CardView): JSX.Element {
  const { t, prefs, tasks, voiceHeld, expanded, setExpanded, mini } = view;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: mini ? 7 : 8 }}>
      {voiceHeld
        ? <AudioLines data-testid="work-voice-wait" size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        : <Loader2 size={13} className="mnemo-spin" style={{ color: 'var(--accent-violet, #7c4dff)', flexShrink: 0 }} />}

      {/* The title is what a 380px card can afford. The pill spends its width
          on the numbers instead — they are what anyone looks for. */}
      {headText(view)}

      {/* Rows hidden (folded or pill): the slow lane still shows in the head,
          so a wave that crawls never looks like a stuck one. */}
      {(mini || !expanded) && tasks.some(x => x.throttled && !x.paused) && (
        <span
          data-testid="work-throttled-head"
          title={t('work.throttled')}
          style={{
            flexShrink: 0, display: 'inline-flex', alignItems: 'center',
            padding: '1px 5px', borderRadius: 999,
            color: 'var(--accent-warning-text)',
            background: 'var(--accent-warning-bg)',
            border: '1px solid var(--accent-warning-border)',
          }}
        >
          <Snail size={11} />
        </span>
      )}

      {/* One bar for everything, and only when everything WAS measured (see
          meanPercent). Otherwise the same sweep an unmeasured job draws. */}
      {mini && <WorkProgressBar percent={meanPercent(tasks)} width={56} />}

      <button
        type="button"
        aria-label={t(prefs.notify ? 'work.notifyOff' : 'work.notifyOn')}
        aria-pressed={prefs.notify}
        style={{ ...iconBtn, color: prefs.notify ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)' }}
        onClick={() => patchWorkPrefs({ notify: !prefs.notify })}
      >
        {prefs.notify ? <Bell size={13} /> : <BellOff size={13} />}
      </button>

      {!mini && (
        <button
          type="button"
          aria-label={t(prefs.pinned ? 'work.unpin' : 'work.pin')}
          aria-pressed={prefs.pinned}
          style={{ ...iconBtn, color: prefs.pinned ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)' }}
          onClick={() => patchWorkPrefs({ pinned: !prefs.pinned })}
        >
          {prefs.pinned ? <Pin size={13} /> : <PinOff size={13} />}
        </button>
      )}

      <button
        type="button"
        data-testid="work-mini-toggle"
        aria-label={t(mini ? 'work.full' : 'work.mini')}
        aria-pressed={mini}
        style={iconBtn}
        onClick={() => patchWorkPrefs({ mini: !mini })}
      >
        {mini ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
      </button>

      <button
        type="button"
        data-testid="work-anchor-toggle"
        aria-label={t('work.anchor')}
        aria-pressed={false}
        style={iconBtn}
        onClick={() => patchWorkPrefs({ anchored: true })}
      >
        <Anchor size={13} />
      </button>

      {!mini && (
        <button
          type="button"
          aria-label={t(expanded ? 'work.collapse' : 'work.expand')}
          aria-expanded={expanded}
          style={iconBtn}
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      )}
    </div>
  );
}

/** The title over the numbers on the full card, the numbers alone on the pill. */
function headText(view: CardView): JSX.Element {
  const { t, summary, voiceHeld, mini, etaText } = view;
  return (
    mini ? (
      <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0, whiteSpace: 'nowrap' }}>
        {t('work.tasks').replace('{n}', String(summary.count))}
        {etaText ? ` · ${etaText}` : ''}
      </span>
    ) : (
      // Title over the numbers, both in the width the buttons leave: side
      // by side, a long title crushed the numbers into one word per line
      // under the buttons (Tony's screenshot, 2026-11-24).
      <div data-testid="work-head-text" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
          {voiceHeld ? t('work.voiceWaitTitle') : t('work.title')}
        </span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {t('work.tasks').replace('{n}', String(summary.count))}
          {etaText ? ` · ${etaText}` : ''}
        </span>
      </div>
    )
  );
}

/** One row per job. */
function taskRows(view: CardView): JSX.Element {
  const { t, tasks } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      {tasks.map(task => (
        <TaskRow
          key={task.id}
          task={task}
          label={t(`work.kind.${task.kind}`)
            + (task.paused ? ` · ${t('work.paused')}` : '')}
          sim={t('work.simulated')}
        />
      ))}
    </div>
  );
}
