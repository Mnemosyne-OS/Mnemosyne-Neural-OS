// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SessionPlayerBar — listen to a whole recording, wherever it is shown.
 *
 * One bar per place (the open recording, a row of the list), one player for
 * the whole Recorder (`sessionPlayer`): pressing play here stops whatever else
 * was playing. The wave swells with the voice actually heard.
 *
 * 🎭 No duration measured = no scrub bar and no total: the button still plays,
 * the clock still counts, but nothing pretends to know where the end is.
 *
 * @module widgets/recorder/SessionPlayerBar
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import VoiceWave from './VoiceWave';
import { timecode } from './transcriptModel';
import { playableDurationMs } from './sessionPlayerModel';
import {
  getLevel, getSnapshot, pause, play, retain, seek, subscribe, type PlayableSession, type PlayerSnapshot,
} from './sessionPlayer';

/** What a bar sees while ANOTHER recording plays: one stable object, so the
 *  thirty rows of the list do not re-render ten times a second for a playhead
 *  that is not theirs. */
const NOT_MINE: PlayerSnapshot = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };

type T = (key: string, params?: Record<string, string>) => string;

interface Props {
  session: PlayableSession;
  /** Called before this bar starts the sound: stops a line excerpt playing elsewhere. */
  onBeforePlay?: () => void;
  /** A row of the list: the button, and the wave and clock only while it plays. No scrub bar. */
  compact?: boolean;
}

/** What the bar shows of the player's snapshot: its own state, or rest. */
interface BarView {
  position: number;
  playing: boolean;
  loading: boolean;
  /** A row stays one round button until it is the one being heard: a list of
   *  thirty waves is a wall, one wave that opens is the answer to a press. */
  expanded: boolean;
  failed: boolean;
}

function barView(snap: PlayerSnapshot, sessionId: string, compact: boolean): BarView {
  const mine = snap.sessionId === sessionId;
  const state = mine ? snap.state : 'idle';
  return {
    position: mine ? snap.positionMs : 0,
    playing: state === 'playing',
    loading: state === 'loading',
    expanded: !compact || (mine && state !== 'idle' && state !== 'error'),
    failed: mine && state === 'error',
  };
}

/** The button's name. A row has no room for a sentence: its button carries the failure. */
function buttonTitle(t: T, v: BarView, compact: boolean, error: string | null): string {
  const label = v.playing || v.loading ? t('recorder.player.pause') : t('recorder.player.play');
  return v.failed && compact ? `${t('recorder.player.failed')} ${error ?? ''}`.trim() : label;
}

function PlayButton({ v, compact, title, sessionId, onClick }: {
  v: BarView; compact: boolean; title: string; sessionId: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`rec-glass rec-icon-btn rec-player-btn${v.playing ? ' rec-primary' : ''}${v.failed && compact ? ' rec-danger' : ''}`}
      onClick={onClick}
      aria-label={title}
      title={title}
      aria-busy={v.loading}
      data-testid={compact ? `row-play-${sessionId}` : 'session-play'}
    >
      {v.loading ? <Loader2 size={14} className="rec-spin" /> : v.playing ? <Pause size={14} /> : <Play size={14} />}
    </button>
  );
}

function WaveAndClock({ playing, compact, sessionId, shownMs, duration }: {
  playing: boolean; compact: boolean; sessionId: string; shownMs: number; duration: number | null;
}) {
  return (
    <>
      <VoiceWave
        getLevel={getLevel}
        active={playing}
        width={compact ? 120 : 260}
        height={compact ? 22 : 34}
        className="rec-player-wave"
        testId={compact ? `row-wave-${sessionId}` : 'session-wave'}
      />
      <span className="rec-player-time" data-testid={compact ? `row-time-${sessionId}` : 'session-time'}>
        {timecode(shownMs)}
        {!compact && duration !== null ? ` / ${timecode(duration)}` : ''}
      </span>
    </>
  );
}

function SeekBar({ duration, value, label, onDraft, onCommit }: {
  duration: number; value: number; label: string; onDraft: (ms: number) => void; onCommit: () => void;
}) {
  return (
    <input
      type="range"
      className="rec-player-seek"
      min={0}
      max={duration}
      step={500}
      value={value}
      aria-label={label}
      data-testid="session-seek"
      onChange={(e) => onDraft(Number(e.target.value))}
      onPointerUp={onCommit}
      onKeyUp={onCommit}
      onBlur={onCommit}
    />
  );
}

export default function SessionPlayerBar({ session, onBeforePlay, compact = false }: Props) {
  const { t } = useI18n();
  const snap = useSyncExternalStore(subscribe, () => {
    const s = getSnapshot();
    return s.sessionId === session.id ? s : NOT_MINE;
  });
  useEffect(() => retain(), []);

  const v = barView(snap, session.id, compact);
  const duration = playableDurationMs(session.tracks);

  /** The place being dragged to: committed on release, never per pixel. */
  const [draft, setDraft] = useState<number | null>(null);
  const commit = () => {
    if (draft === null) return;
    seek(session, draft);
    setDraft(null);
  };

  const toggle = () => {
    if (v.playing || v.loading) { pause(); return; }
    onBeforePlay?.();
    play(session);
  };

  const title = buttonTitle(t, v, compact, snap.error);

  return (
    <div
      className={`rec-player rec-glass${compact ? ' rec-player-compact' : ''}${v.playing ? ' rec-player-on' : ''}`}
      data-testid={compact ? `row-player-${session.id}` : 'session-player'}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="rec-player-row">
        <PlayButton v={v} compact={compact} title={title} sessionId={session.id} onClick={toggle} />
        {v.expanded && (
          <WaveAndClock playing={v.playing} compact={compact} sessionId={session.id} shownMs={draft ?? v.position} duration={duration} />
        )}
      </div>
      {!compact && duration !== null && (
        <SeekBar duration={duration} value={draft ?? v.position} label={t('recorder.player.seek')} onDraft={setDraft} onCommit={commit} />
      )}
      {v.failed && !compact && (
        <div className="rec-line rec-line-warn" data-testid="session-player-error">
          {t('recorder.player.failed')} <code>{snap.error}</code>
        </div>
      )}
    </div>
  );
}
