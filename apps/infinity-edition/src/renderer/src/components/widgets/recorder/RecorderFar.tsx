// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecorderFar — the Recorder read from across the board (doc 59 §6, doc 112 §17).
 *
 * From far away one question at a time, the most urgent first:
 * - a recording runs: the red mark, its clock and the voice as it is captured;
 * - a transcription runs: a ring of the MEASURED share already heard (no
 *   measured total = no arc and no percentage), what it is doing, the time
 *   left once there is a rate, and the wave that swells with each line;
 * - a recording plays: its name, its wave and where it is;
 * - otherwise: how many recordings there are, how many wait, how long the
 *   conversations transcribed this year last, and the five newest with three
 *   doors each: summary, tasks, transcript (doc 112 §17.2).
 *
 * A press anywhere brings the camera to the window (§6.7), except on the
 * stop button a running transcription carries. A press on one of the newest
 * recordings brings the camera AND opens that recording where it was pressed:
 * from here the panel that opens cannot be read, so it must also be travelled
 * to. None of the three doors spends anything: the summary page and the tasks
 * button each wait for their own press. Drawn over the
 * window's body, so the panel underneath keeps its place and its state; the
 * type is sized by the box (container units), and every movement stops under
 * `prefers-reduced-motion`.
 *
 * @module widgets/recorder/RecorderFar
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { FileText, ListChecks, MessageSquareText, Square, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useFarView } from '../../../hooks/useFarView';
import { requestWidgetFocus } from '../../canvas/canvasPan';
import VoiceWave from './VoiceWave';
import { lastLineKey, useLinePulse } from './useLinePulse';
import { getLevel, getSnapshot, subscribe, type PlayerSnapshot } from './sessionPlayer';
import { etaMs, formatEta, jobFraction, timecode } from './transcriptModel';
import { elapsedMs, formatDuration, formatStartedAt, levelToBar, sessionDurationMs } from './recorderModel';
import { hasAudio } from './libraryModel';
import { recentSessions, spanWords, transcribedInYear, type FarOpenTarget } from './farModel';
import type { UseRecorder } from './useRecorder';

interface Props {
  id: string;
  r: UseRecorder;
  /** Open this recording in the window, at the view pressed. The camera travel is RecorderFar's. */
  onOpen: (sessionId: string, where: FarOpenTarget) => void;
}

type T = ReturnType<typeof useI18n>['t'];
type FarState = 'recording' | 'transcribing' | 'listening' | 'idle';

const R = 40;
const CIRC = 2 * Math.PI * R;

/** The three doors of a transcribed row, in the order they are asked for: summary, tasks, transcript. */
const DOORS: ReadonlyArray<readonly [FarOpenTarget, LucideIcon, string]> = [
  ['summary', FileText, 'recorder.far.openSummary'],
  ['tasks', ListChecks, 'recorder.far.openTasks'],
  ['thread', MessageSquareText, 'recorder.far.openThread'],
];

/** A recording's name as the list says it: its label, else its date. */
function titleOf(sessions: readonly RecordingSession[], sessionId: string | null | undefined, lang: string): string {
  const s = sessions.find(x => x.id === sessionId);
  return s ? (s.label || formatStartedAt(s.startedAt, lang)) : '';
}

function trackLabel(t: T, track: string | null): string {
  return track === 'me' ? t('recorder.trackMe') : track === 'them' ? t('recorder.trackThem') : track === 'solo' ? t('recorder.trackSolo') : '';
}

/** The one thing said from afar, the most urgent first. */
function farState(r: UseRecorder, snap: PlayerSnapshot): FarState {
  const listening = snap.sessionId !== null && (snap.state === 'playing' || snap.state === 'loading' || snap.state === 'paused');
  return r.active ? 'recording' : r.transcribing ? 'transcribing' : listening ? 'listening' : 'idle';
}

/**
 * The face's body for each state. Render functions, not components: the face
 * keeps one fragment whatever it says, so a node the next state also draws is
 * the same node.
 */
function recordingBody(r: UseRecorder, now: number, t: T): ReactNode {
  return (
    <>
      <div className="rec-far-kicker rec-far-rec"><span className="rec-far-dot" aria-hidden />{t('recorder.far.recording')}</div>
      <div className="rec-far-big" data-testid="recorder-far-clock">{formatDuration(elapsedMs(r.active?.startedAt, now))}</div>
      <div className="rec-far-wave">
        <VoiceWave
          // `mix` is the level of a music take (doc 249 §6), which has neither of the other two.
          getLevel={() => levelToBar(Math.max(r.levels.me, r.systemAudioLive ? Math.max(r.levels.them, r.levels.mix ?? 0) : 0))}
          active width={420} height={80} className="rec-live-wave"
        />
      </div>
    </>
  );
}

function phaseLine(t: T, job: TranscribeJob): string {
  return job.phase === 'transcribing'
    ? t('recorder.phaseTranscribing', { track: trackLabel(t, job.track) })
    : job.phase === 'loading' ? t('recorder.phaseLoading')
    : job.phase === 'identifying' ? t('recorder.phaseIdentifying')
    : t('recorder.phaseSaving');
}

function transcribingBody(job: TranscribeJob, now: number, title: string, pulse: () => number, t: T): ReactNode {
  const fraction = jobFraction(job);
  const pct = fraction !== null ? Math.round(Math.min(1, Math.max(0, fraction)) * 100) : null;
  const eta = etaMs(job, now);
  return (
    <>
      <div className="rec-far-kicker">{t('recorder.far.transcribing')}</div>
      <svg className="rec-far-ring" viewBox="0 0 100 100" aria-hidden>
        <circle className="rec-hud-orbit" cx="50" cy="50" r="48" />
        <circle className="rec-hud-inner" cx="50" cy="50" r="33" />
        <circle className="rec-hud-track" cx="50" cy="50" r={R} />
        {pct !== null ? (
          <circle
            className="rec-hud-arc" cx="50" cy="50" r={R}
            strokeDasharray={`${(CIRC * pct) / 100} ${CIRC}`} transform="rotate(-90 50 50)"
          />
        ) : (
          <circle className="rec-hud-arc rec-hud-arc-free" cx="50" cy="50" r={R} strokeDasharray={`${CIRC * 0.22} ${CIRC}`} />
        )}
        {pct !== null && (
          <text x="50" y="50" className="rec-far-pct" textAnchor="middle" dominantBaseline="central" data-testid="recorder-far-pct">
            {pct}%
          </text>
        )}
      </svg>
      <div className="rec-far-title">{title}</div>
      <div className="rec-far-sub">
        {phaseLine(t, job)}
        {eta !== null && <> · {t('recorder.remaining')} {formatEta(eta)}</>}
      </div>
      <div className="rec-far-wave rec-far-wave-low">
        <VoiceWave getLevel={pulse} active width={420} height={60} className="rec-live-wave" />
      </div>
    </>
  );
}

function listeningBody(snap: PlayerSnapshot, title: string, t: T): ReactNode {
  return (
    <>
      <div className="rec-far-kicker">{t('recorder.far.listening')}</div>
      <div className="rec-far-title">{title}</div>
      <div className="rec-far-wave">
        <VoiceWave getLevel={getLevel} active={snap.state === 'playing'} width={420} height={80} className="rec-live-wave" />
      </div>
      <div className="rec-far-sub rec-far-mono">
        {timecode(snap.positionMs)}{snap.durationMs !== null ? ` / ${timecode(snap.durationMs)}` : ''}
      </div>
    </>
  );
}

/** The year's transcribed length, said at the foot of the box (doc 112 §17.2). */
function yearLineOf(sessions: readonly RecordingSession[], ready: boolean, now: number, t: T): string | null {
  const span = ready ? transcribedInYear(sessions, now) : null;
  const words = span ? spanWords(span.ms) : null;
  if (!span || !words) return null;
  return t('recorder.far.yearTotal', {
    span: `${span.partial ? '≥ ' : ''}${t(words.key, {
      h: 'h' in words ? String(words.h) : '',
      m: 'm' in words ? String(words.m) : '',
    })}`,
    year: String(span.year),
  });
}

function idleBody(r: UseRecorder, ready: boolean, waiting: number, t: T): ReactNode {
  return (
    <>
      {/* 🎭 A list not read yet is « — », never a confident 0 (doc 59 §6.7). */}
      <div className="rec-far-big" data-testid="recorder-far-count">{ready ? r.sessions.length : '—'}</div>
      <div className="rec-far-kicker">{t('recorder.far.recordings')}</div>
      {waiting > 0 && <div className="rec-far-sub">{t('recorder.far.toTranscribe', { n: String(waiting) })}</div>}
      {/* 🎭 Unreadable is not loading: from afar too, it is said (the panel offers the retry). */}
      {r.listState === 'failed' && (
        <div className="rec-far-sub" data-testid="recorder-far-unreadable">{t('recorder.ui.loadFailed')}</div>
      )}
    </>
  );
}

/** The face's body for the state, and the year line said under the rows at rest. */
function faceOf(
  state: FarState, r: UseRecorder, snap: PlayerSnapshot, ready: boolean, now: number, pulse: () => number, lang: string, t: T,
): { body: ReactNode; yearLine: string | null } {
  const job = r.transcribing;
  if (state === 'recording') return { body: recordingBody(r, now, t), yearLine: null };
  if (state === 'transcribing' && job) return { body: transcribingBody(job, now, titleOf(r.sessions, job.sessionId, lang), pulse, t), yearLine: null };
  if (state === 'listening') return { body: listeningBody(snap, titleOf(r.sessions, snap.sessionId, lang), t), yearLine: null };
  const waiting = r.sessions.filter(s => !s.broken && !s.transcript && hasAudio(s)).length;
  const yearLine = yearLineOf(r.sessions, ready, now, t);
  return { body: idleBody(r, ready, waiting, t), yearLine };
}

function FarRow({ s, name, t, open }: {
  s: RecordingSession; name: string; t: T; open: (sessionId: string, where: FarOpenTarget) => void;
}) {
  const len = sessionDurationMs(s);
  return (
    <li
      className={`rec-far-row${s.transcript ? '' : ' rec-far-row-pending'}`}
      data-testid={`recorder-far-row-${s.id}`}
      onClick={() => open(s.id, 'thread')}
    >
      <span className="rec-far-row-name">{name}</span>
      {len !== null && <span className="rec-far-row-len">{formatDuration(len)}</span>}
      {s.transcript ? (
        <span className="rec-far-row-doors">
          {DOORS.map(([where, Icon, key]) => (
            <button
              key={where}
              type="button"
              className="rec-far-door"
              data-testid={`recorder-far-${where}-${s.id}`}
              aria-label={`${t(key)} · ${name}`}
              title={t(key)}
              onClick={(e) => { e.stopPropagation(); open(s.id, where); }}
            >
              <Icon aria-hidden />
            </button>
          ))}
        </span>
      ) : (
        <span className="rec-far-row-tag">{t('recorder.far.rowPending')}</span>
      )}
    </li>
  );
}

/** The Recorder seen from afar: drawn only while the window is far, over its body (doc 112 §17). */
export default function RecorderFar({ id, r, onOpen }: Props) {
  const far = useFarView(id);
  const { t, lang } = useI18n();
  const snap = useSyncExternalStore(subscribe, getSnapshot);
  const job = r.transcribing;
  const pulse = useLinePulse(lastLineKey(job?.tail));
  const [now, setNow] = useState(() => Date.now());

  // A clock only while far and while something counts (rule 13's spirit:
  // nothing ticks for a view nobody is shown).
  const counting = far && (r.active !== null || job !== null);
  useEffect(() => {
    if (!counting) return undefined;
    setNow(Date.now());
    const h = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(h);
  }, [counting]);

  if (!far) return null;

  const state = farState(r, snap);
  const ready = r.listState === 'ready';
  /** Offered only at rest: a recording, a transcription or a playback says its one thing alone. */
  const recent = state === 'idle' && ready ? recentSessions(r.sessions) : [];
  const { body, yearLine } = faceOf(state, r, snap, ready, now, pulse, lang, t);

  /** Bring the camera to the window, and open this recording there. */
  const openFromAfar = (sessionId: string, where: FarOpenTarget) => {
    onOpen(sessionId, where);
    requestWidgetFocus(id);
  };

  return (
    <div className={`rec-far${recent.length > 0 ? ' rec-far-has-recent' : ''}`} data-testid="recorder-far" data-state={state}>
      <button
        type="button"
        className="rec-far-face"
        data-testid="recorder-far-open"
        aria-label={t('recorder.far.open')}
        onClick={() => requestWidgetFocus(id)}
      >
        {body}
      </button>
      {/* The newest recordings: siblings of the face, never inside it (a
          button nested in a button is invalid). A press on a row opens its
          transcript, a press on a door opens that door; a short or wide box
          drops the oldest rows in CSS (container query), never a cap computed
          on a box nobody measured. */}
      {recent.length > 0 && (
        <ul
          className={`rec-far-recent${yearLine ? ' rec-far-recent-footed' : ''}`}
          aria-label={t('recorder.far.recent')}
          data-testid="recorder-far-recent"
          // The gaps around the rows are part of « a press anywhere »: the
          // camera comes, nothing opens. A press on a row never lands here.
          onClick={(e) => { if (e.target === e.currentTarget) requestWidgetFocus(id); }}
        >
          {recent.map((s) => (
            <FarRow key={s.id} s={s} name={s.label || formatStartedAt(s.startedAt, lang)} t={t} open={openFromAfar} />
          ))}
        </ul>
      )}
      {/* A baseline, quieter than the count: a fun fact, not a state. Under
          the rows, so a transcribed recording (which the line needs) is always
          there above it; a press on it brings the camera like the rest. */}
      {yearLine && recent.length > 0 && (
        <div className="rec-far-foot" data-testid="recorder-far-year" onClick={() => requestWidgetFocus(id)}>
          {yearLine}
        </div>
      )}
      {/* A transcription can be stopped from here too: from across the board
          the panel's own button is out of reach. A sibling of the face, never
          inside it — a button nested in a button is invalid. */}
      {state === 'transcribing' && (
        <button
          type="button"
          className="rec-far-stop"
          data-testid="recorder-far-stop"
          onClick={() => void r.cancelTranscribe()}
        >
          <Square size={12} aria-hidden /> {t('recorder.cancelTranscribe')}
        </button>
      )}
    </div>
  );
}
