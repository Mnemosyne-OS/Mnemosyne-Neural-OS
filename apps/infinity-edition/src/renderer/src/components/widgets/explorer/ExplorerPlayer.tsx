// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerPlayer — the explorer's music bar: the sounds of a folder, one
 * after the other (doc 174 §14).
 *
 * The queue is decided by the window (musicQueue); this bar owns the ONE
 * `<audio>` element of the explorer and what it measures: playing or paused,
 * the time, the duration, the volume. The element stays mounted while the
 * window is seen from afar (whatever the `view`), so the music does not stop when the
 * camera pulls back, and it is released when the window closes.
 *
 * A track that cannot be read is SAID, with the reason the media element gave,
 * and the next one plays. When every track of the queue failed in a row the
 * bar stops and says so: skipping forever would read as a player that works.
 *
 * The keyboard's and the OS's media keys drive it through the Media Session.
 *
 * Three views of the same element (§21): the bar up close, the deck from
 * afar (the player fills the window, its playlist under it, a click on a row
 * plays it), a strip above a film playing from afar. `pauseToken` pauses it:
 * a film must not sound over the music, and the music started again pauses
 * the film (`onMusicPlay`).
 *
 * @module components/widgets/explorer/ExplorerPlayer
 */
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import { Folder, Loader2, Music, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { currentTrack, nextPos, RESTART_AFTER_S, type QueueState, type Track } from './musicQueue';
import { formatDuration, mediaUrl } from './explorerView';
import { useReleaseMedia } from './useReleaseMedia';
import { useMusicTap } from './useMusicTap';
import { useListenRecorder } from './useListenRecorder';
import { CHOSEN, glass, iconButton, iconButtonOn, MEMORY } from './explorerStyles';

interface Props {
  queue: QueueState | null;
  mediaKey: string | null;
  /** The whole folder is still being listed behind the first track. */
  fetching: boolean;
  /** The folder held more sounds than the queue keeps. */
  cutAt: number | null;
  /** The bar up close, the deck from afar, a strip above a film playing from afar. */
  view: 'bar' | 'far' | 'mini' | 'hidden';
  /** The music started: the film playing waits. */
  onMusicPlay?: () => void;
  /** Each change pauses the music (a film started from afar). */
  pauseToken: number;
  t: (key: string, params?: Record<string, string | number>) => string;
  onNext: (why: 'ended' | 'user') => void;
  onPrev: () => void;
  onShuffle: () => void;
  onRepeat: () => void;
  onClose: () => void;
  /** A row of the deck's playlist: that track, in the same queue. */
  onJump: (track: Track) => void;
  /** The deck's « folder » button: the far view of the folder, the music going on. */
  onFolder?: () => void;
  /** The board window that plays: the face on the backdrop looks at it (doc 180 §39). */
  widgetId?: string;
}

const VOLUME_KEY = 'mnemo:explorer-volume';
const readVolume = (): number => {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return localStorage.getItem(VOLUME_KEY) !== null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  } catch (err) { console.warn('[Explorer] volume unreadable:', err); return 1; }
};
const writeVolume = (v: number): void => {
  try { localStorage.setItem(VOLUME_KEY, String(v)); } catch (err) { console.warn('[Explorer] volume not saved:', err); }
};

const deckIcon = { width: '3.6cqi', height: '3.6cqi' };
const deckButtonStyle = { width: '7cqi', height: '7cqi', borderRadius: '2cqi' };
/** A transport button of the deck, sized on the window like the rest of the far view. */
const deckButton = (label: string, on: boolean, onClick: () => void, icon: ReactNode) => (
  <button type="button" aria-pressed={on || undefined} style={{ ...(on ? iconButtonOn : iconButton), ...deckButtonStyle }} title={label} aria-label={label} onClick={onClick}>
    {icon}
  </button>
);
/** The last part of a folder path, the way the far view names it. */
const folderName = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

/** The media element's own reason, as a key: MEDIA_ERR_ABORTED … MEDIA_ERR_SRC_NOT_SUPPORTED. */
const errorReasonKey = (code: number | undefined): string =>
  code && code >= 1 && code <= 4 ? `explorer.player.err.${code}` : 'explorer.player.err.unknown';

export default function ExplorerPlayer({ queue, mediaKey, fetching, cutAt, view, pauseToken, t, onNext, onPrev, onShuffle, onRepeat, onClose, onJump, onFolder, widgetId, onMusicPlay }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  const [volume, setVolumeState] = useState(readVolume);
  const [muted, setMuted] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const failures = useRef(0);
  const skipWhenListed = useRef(false);
  useReleaseMedia(audioRef, null);
  const tap = useMusicTap(audioRef, widgetId ?? null);

  const track = currentTrack(queue);
  const token = queue?.token ?? 0;
  // Listens are counted in their own vault (doc 199); the hook owns its listeners.
  const listens = useListenRecorder(audioRef, track, token);
  const count = queue?.tracks.length ?? 0;

  // A new token = a track to START. Pause and seek never come through here.
  useEffect(function startTheTrack() {
    const el = audioRef.current;
    if (!el || !track || !mediaKey) return;
    const url = mediaUrl(track.path, mediaKey);
    tap.beforeLoad(url);
    el.src = url;
    setTime(0);
    setDuration(null);
    const p = el.play() as Promise<void> | undefined;
    // `play()` does not always return a promise (older engines, jsdom).
    if (p && typeof p.then === 'function') {
      p.catch((err: unknown) => {
        // A newer start aborts the previous one: that is not a failure.
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.warn('[Explorer] play refused:', err);
        setLine(t('explorer.player.refused', { name: track.name, reason: err instanceof Error ? err.message : String(err) }));
      });
    }
  }, [track?.path, token, mediaKey]); // eslint-disable-line react-hooks/exhaustive-deps -- `t` and the track object are read, not watched

  // No queue: the element lets go of its file.
  useEffect(function releaseTheFile() {
    const el = audioRef.current;
    if (queue || !el) return;
    el.pause();
    el.removeAttribute('src');
    el.load();
    setPaused(true);
    setLine(null);
    failures.current = 0;
  }, [queue]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = muted;
  }, [volume, muted]);

  // A film started from afar: the music waits, where it was.
  const firstPause = useRef(pauseToken);
  useEffect(() => {
    if (pauseToken === firstPause.current) return;
    audioRef.current?.pause();
  }, [pauseToken]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el || !track) return;
    if (el.paused) {
      const p = el.play() as Promise<void> | undefined;
      if (p && typeof p.then === 'function') p.catch((err: unknown) => console.warn('[Explorer] resume refused:', err));
    } else el.pause();
  };

  const previous = () => {
    const el = audioRef.current;
    if (el && el.currentTime > RESTART_AFTER_S) { el.currentTime = 0; return; }
    onPrev();
  };

  // The media keys of the keyboard and of the OS.
  useEffect(function bindMediaKeys() {
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    if (!ms || !track) return;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({ title: track.name, album: queue?.folder ?? '' });
      }
      ms.setActionHandler('play', () => { void audioRef.current?.play(); });
      ms.setActionHandler('pause', () => audioRef.current?.pause());
      ms.setActionHandler('nexttrack', () => onNext('user'));
      ms.setActionHandler('previoustrack', previous);
    } catch (err) {
      console.warn('[Explorer] media session refused:', err);
    }
    return () => {
      try {
        for (const a of ['play', 'pause', 'nexttrack', 'previoustrack'] as const) ms.setActionHandler(a, null);
      } catch (err) {
        console.warn('[Explorer] media session not cleared:', err);
      }
    };
  }); // every render: the handlers close over the current queue

  const onError = () => {
    const el = audioRef.current;
    if (!track || !el?.getAttribute('src')) return;
    const reason = t(errorReasonKey(el.error?.code));
    console.warn(`[Explorer] cannot play ${track.path}: code ${el.error?.code ?? '?'} ${el.error?.message ?? ''}`);
    failures.current += 1;
    setPaused(true);
    // The clicked sound alone, the folder still being listed: the skip waits for the list.
    if (fetching) {
      skipWhenListed.current = true;
      setLine(t('explorer.player.skipped', { name: track.name, reason }));
      return;
    }
    if (failures.current >= count) {
      setLine(t('explorer.player.allFailed', { reason }));
      return;
    }
    // The last track with repeat off: there is no next one to announce.
    if (queue && nextPos(queue, 'user') === null) {
      setLine(t('explorer.player.failed', { name: track.name, reason }));
      return;
    }
    setLine(t('explorer.player.skipped', { name: track.name, reason }));
    onNext('user');
  };

  // The list arrived behind a sound that failed: now there is a next one.
  useEffect(function skipOnceListed() {
    if (fetching || !skipWhenListed.current) return;
    skipWhenListed.current = false;
    if (queue && count > 1 && nextPos(queue, 'user') !== null) onNext('user');
  }, [fetching]); // eslint-disable-line react-hooks/exhaustive-deps -- fires on the end of the listing only

  const pos = queue ? queue.pos + 1 : 0;
  // The playlist is drawn in the folder's order; with shuffle on, the row that plays moves.
  const playingIndex = queue ? queue.order[queue.pos] ?? -1 : -1;

  // The row that plays stays in sight. `scrollTop` and not `scrollIntoView`:
  // the board is a transformed plane, scrollIntoView would move it too.
  const listRef = useRef<HTMLOListElement | null>(null);
  useEffect(function scrollToPlaying() {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>('[data-current]');
    if (!list || !row) return;
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - list.clientHeight / 3);
    }
  }, [view, playingIndex]);
  const RepeatIcon = queue?.repeat === 'one' ? Repeat1 : Repeat;
  const repeatKey = `explorer.player.repeat.${queue?.repeat ?? 'off'}`;

  const d: PlayerDeck = { audioRef, count, cutAt, duration, fetching, line, listens, listRef, muted, onClose, onFolder, onJump, onNext, onRepeat, onShuffle, paused, playingIndex, pos, previous, queue, RepeatIcon, repeatKey, setMuted, setVolumeState, t, time, toggle, track, view, volume };

  return (
    <>
      <audio
        ref={audioRef}
        preload="metadata"
        onPlay={() => { setPaused(false); onMusicPlay?.(); }}
        onPlaying={() => { failures.current = 0; setLine(null); }}
        onPause={() => setPaused(true)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : null)}
        onEnded={() => onNext('ended')}
        onError={onError}
        style={{ display: 'none' }}
      />
      <PlayerBar d={d} />
      <PlayerMini d={d} />
      <PlayerFarDeck d={d} />
    </>
  );
}

/** What the three faces of the player read: the parent's state, handlers and props. */
interface PlayerDeck {
  audioRef: RefObject<HTMLAudioElement | null>;
  count: number;
  cutAt: number | null;
  duration: number | null;
  fetching: boolean;
  line: string | null;
  listens: ReturnType<typeof useListenRecorder>;
  listRef: MutableRefObject<HTMLOListElement | null>;
  muted: boolean;
  onClose: () => void;
  onFolder: (() => void) | undefined;
  onJump: (track: Track) => void;
  onNext: (why: 'ended' | 'user') => void;
  onRepeat: () => void;
  onShuffle: () => void;
  paused: boolean;
  playingIndex: number;
  pos: number;
  previous: () => void;
  queue: QueueState | null;
  RepeatIcon: typeof Repeat;
  repeatKey: string;
  setMuted: Dispatch<SetStateAction<boolean>>;
  setVolumeState: Dispatch<SetStateAction<number>>;
  t: Props['t'];
  time: number;
  toggle: () => void;
  track: Track | null;
  view: Props['view'];
  volume: number;
}

/** The bar under the files: the track, its place in the queue, the transport, the time and the volume. */
function PlayerBar({ d }: { d: PlayerDeck }) {
  const { RepeatIcon, audioRef, count, cutAt, duration, fetching, line, listens, muted, onClose, onNext, onRepeat, onShuffle, paused, pos, previous, queue, repeatKey, setMuted, setVolumeState, t, time, toggle, track, view, volume } = d;
  return (
    <>
      {queue && track && view === 'bar' && (
        <div
          role="region"
          aria-label={t('explorer.player.label')}
          style={{ ...glass, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 14, marginTop: 8, flex: '0 0 auto' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: '1 1 200px' }}>
            <span style={{ width: 32, height: 32, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-void)', color: MEMORY, flex: '0 0 auto' }}>
              <Music size={16} />
            </span>
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <span title={track.path} style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.name}</span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
                {t('explorer.player.position', { at: pos, count })}
                {fetching && <Loader2 size={10} className="mnemo-spin" aria-label={t('explorer.player.listing')} />}
                {listens.count !== null && listens.rule && (
                  <span data-testid="explorer-listens" title={t('explorer.player.listensRule', { min: listens.rule.minTrackS, cap: listens.rule.capS / 60 })}>{t('explorer.player.listens', { count: listens.count })}</span>
                )}
                {cutAt !== null && <span>{t('explorer.player.cut', { count: cutAt })}</span>}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button type="button" style={iconButton} title={t('explorer.player.prev')} aria-label={t('explorer.player.prev')} onClick={previous}>
              <SkipBack size={15} />
            </button>
            <button
              type="button"
              style={{ ...iconButtonOn, width: 36, height: 36, borderRadius: 18 }}
              title={t(paused ? 'explorer.player.play' : 'explorer.player.pause')}
              aria-label={t(paused ? 'explorer.player.play' : 'explorer.player.pause')}
              onClick={toggle}
            >{paused ? <Play size={16} /> : <Pause size={16} />}</button>
            <button type="button" style={iconButton} title={t('explorer.player.next')} aria-label={t('explorer.player.next')} onClick={() => onNext('user')}>
              <SkipForward size={15} />
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flex: '2 1 220px', minWidth: 160 }}>
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{formatDuration(time)}</span>
            <input
              type="range"
              min={0}
              max={duration ?? 0}
              step={0.1}
              value={Math.min(time, duration ?? 0)}
              disabled={duration === null}
              aria-label={t('explorer.player.seek')}
              onChange={(e) => { const el = audioRef.current; if (el) el.currentTime = Number(e.target.value); }}
              style={{ flex: 1, minWidth: 0, accentColor: 'var(--accent-success-text)' }}
            />
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{formatDuration(duration)}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button type="button" aria-pressed={queue.shuffle} style={queue.shuffle ? iconButtonOn : iconButton}
              title={t('explorer.player.shuffle')} aria-label={t('explorer.player.shuffle')} onClick={onShuffle}>
              <Shuffle size={14} />
            </button>
            <button type="button" aria-pressed={queue.repeat !== 'off'} style={queue.repeat !== 'off' ? iconButtonOn : iconButton}
              title={t(repeatKey)} aria-label={t(repeatKey)} onClick={onRepeat}>
              <RepeatIcon size={14} />
            </button>
            <button type="button" style={iconButton} title={t(muted ? 'explorer.player.unmute' : 'explorer.player.mute')}
              aria-label={t(muted ? 'explorer.player.unmute' : 'explorer.player.mute')} onClick={() => setMuted(m => !m)}>
              {muted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              aria-label={t('explorer.player.volume')}
              onChange={(e) => { const v = Number(e.target.value); setVolumeState(v); setMuted(false); }}
              onPointerUp={() => writeVolume(volume)}
              onKeyUp={() => writeVolume(volume)}
              onBlur={() => writeVolume(volume)}
              style={{ width: 70, accentColor: 'var(--accent-success-text)' }}
            />
            <button type="button" style={iconButton} title={t('explorer.player.close')} aria-label={t('explorer.player.close')} onClick={onClose}>
              <X size={14} />
            </button>
          </div>

          {line && <div role="status" style={{ flexBasis: '100%', fontSize: 11, color: 'var(--accent-warning-text)' }}>{line}</div>}
        </div>
      )}
    </>
  );
}

/** The rolled-up deck: the track, its time and play/pause. */
function PlayerMini({ d }: { d: PlayerDeck }) {
  const { duration, paused, queue, t, time, toggle, track, view } = d;
  return (
    <>
      {queue && track && view === 'mini' && (
        <div
          role="region"
          aria-label={t('explorer.player.label')}
          data-far-mini=""
          style={{ width: '100%', containerType: 'inline-size', padding: '3.5cqi 4cqi 0', boxSizing: 'border-box' }}
        >
          <div style={{ ...glass, borderRadius: '2cqi', padding: '1.4cqi 2.4cqi', display: 'flex', alignItems: 'center', gap: '2cqi', minWidth: 0 }}>
            <Music style={{ width: '3.6cqi', height: '3.6cqi', color: MEMORY, flex: '0 0 auto' }} />
            <span title={track.path} style={{ fontSize: '3cqi', fontWeight: 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.name}</span>
            <span style={{ fontSize: '2.8cqi', fontVariantNumeric: 'tabular-nums', fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-muted)', flex: '0 0 auto' }}>
              {formatDuration(time)} / {formatDuration(duration)}
            </span>
            <button
              type="button"
              style={{ ...iconButtonOn, width: '6cqi', height: '6cqi', borderRadius: '3cqi', flex: '0 0 auto' }}
              title={t(paused ? 'explorer.player.play' : 'explorer.player.pause')}
              aria-label={t(paused ? 'explorer.player.play' : 'explorer.player.pause')}
              onClick={toggle}
            >{paused ? <Play style={{ width: '3cqi', height: '3cqi' }} /> : <Pause style={{ width: '3cqi', height: '3cqi' }} />}</button>
          </div>
        </div>
      )}
    </>
  );
}

/** The deck seen from afar: the transport in large, and the playlist. */
function PlayerFarDeck({ d }: { d: PlayerDeck }) {
  const { RepeatIcon, audioRef, count, cutAt, duration, fetching, line, muted, onClose, onFolder, onNext, onRepeat, onShuffle, paused, pos, previous, queue, repeatKey, setMuted, setVolumeState, t, time, toggle, track, view, volume } = d;
  return (
    <>
      {queue && track && view === 'far' && (
        <div
          role="region"
          aria-label={t('explorer.player.label')}
          data-far-deck=""
          style={{ height: '100%', width: '100%', containerType: 'inline-size', display: 'flex', flexDirection: 'column', gap: '2cqi', padding: '3.5cqi', boxSizing: 'border-box', minHeight: 0 }}
        >
          <div style={{ ...glass, borderRadius: '2.2cqi', padding: '2.6cqi 3cqi', display: 'flex', flexDirection: 'column', gap: '1.8cqi', flex: '0 0 auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '2.4cqi', minWidth: 0 }}>
              <Music style={{ width: '6cqi', height: '6cqi', color: MEMORY, flex: '0 0 auto' }} />
              <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '0.6cqi' }}>
                <span title={track.path} style={{ fontSize: '5cqi', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.name}</span>
                <span style={{ fontSize: '2.6cqi', color: 'var(--text-muted)', display: 'flex', gap: '1.4cqi', alignItems: 'center', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{folderName(queue.folder)}</span>
                  <span>{t('explorer.player.position', { at: pos, count })}</span>
                  {fetching && <Loader2 style={{ width: '2.6cqi', height: '2.6cqi' }} className="mnemo-spin" aria-label={t('explorer.player.listing')} />}
                  {cutAt !== null && <span>{t('explorer.player.cut', { count: cutAt })}</span>}
                </span>
              </div>
              <span style={{ fontSize: '5cqi', fontVariantNumeric: 'tabular-nums', fontFamily: 'var(--font-mono, monospace)', color: CHOSEN, flex: '0 0 auto' }}>
                {formatDuration(time)}
                <span style={{ fontSize: '2.8cqi', color: 'var(--text-muted)' }}> / {formatDuration(duration)}</span>
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={duration ?? 0}
              step={0.1}
              value={Math.min(time, duration ?? 0)}
              disabled={duration === null}
              aria-label={t('explorer.player.seek')}
              onChange={(e) => { const el = audioRef.current; if (el) el.currentTime = Number(e.target.value); }}
              style={{ width: '100%', height: '2cqi', margin: 0, accentColor: 'var(--accent-success-text)' }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '1.2cqi' }}>
              {deckButton(t('explorer.player.prev'), false, previous, <SkipBack style={deckIcon} />)}
              <button
                type="button"
                style={{ ...iconButtonOn, width: '9cqi', height: '9cqi', borderRadius: '4.5cqi' }}
                title={t(paused ? 'explorer.player.play' : 'explorer.player.pause')}
                aria-label={t(paused ? 'explorer.player.play' : 'explorer.player.pause')}
                onClick={toggle}
              >{paused ? <Play style={{ width: '4.4cqi', height: '4.4cqi' }} /> : <Pause style={{ width: '4.4cqi', height: '4.4cqi' }} />}</button>
              {deckButton(t('explorer.player.next'), false, () => onNext('user'), <SkipForward style={deckIcon} />)}
              <span style={{ flex: 1 }} />
              {deckButton(t('explorer.player.shuffle'), queue.shuffle, onShuffle, <Shuffle style={deckIcon} />)}
              {deckButton(t(repeatKey), queue.repeat !== 'off', onRepeat, <RepeatIcon style={deckIcon} />)}
              {deckButton(t(muted ? 'explorer.player.unmute' : 'explorer.player.mute'), false, () => setMuted(m => !m),
                muted || volume === 0 ? <VolumeX style={deckIcon} /> : <Volume2 style={deckIcon} />)}
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={volume}
                aria-label={t('explorer.player.volume')}
                onChange={(e) => { const v = Number(e.target.value); setVolumeState(v); setMuted(false); }}
                onPointerUp={() => writeVolume(volume)}
                onKeyUp={() => writeVolume(volume)}
                onBlur={() => writeVolume(volume)}
                style={{ width: '14cqi', accentColor: 'var(--accent-success-text)' }}
              />
              {onFolder && deckButton(t('explorer.far.showFolder'), false, onFolder, <Folder style={deckIcon} />)}
              {deckButton(t('explorer.player.close'), false, onClose, <X style={deckIcon} />)}
            </div>
            {line && <div role="status" style={{ fontSize: '2.6cqi', color: 'var(--accent-warning-text)' }}>{line}</div>}
          </div>

          <PlayerPlaylist d={d} queue={queue} />
        </div>
      )}
    </>
  );
}

/** The deck's playlist, in the folder's order: the row that plays is marked, a press plays or pauses it. */
function PlayerPlaylist({ d, queue }: { d: PlayerDeck; queue: QueueState }) {
  const { listRef, onJump, paused, playingIndex, t, toggle } = d;
  return (
      <ol
        ref={listRef}
        aria-label={t('explorer.far.playlist')}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5cqi' }}
      >
        {queue.tracks.map((tr, i) => {
          const on = i === playingIndex;
          return (
            <li key={tr.path} data-current={on ? '' : undefined}>
              <button
                type="button"
                aria-current={on ? 'true' : undefined}
                title={tr.path}
                onClick={() => { if (on) toggle(); else onJump(tr); }}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: '2cqi', padding: '1.1cqi 2cqi', borderRadius: '1.4cqi',
                  cursor: 'pointer', textAlign: 'left', fontSize: '3cqi',
                  color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
                  background: on ? `color-mix(in srgb, ${CHOSEN} 18%, transparent)` : 'transparent',
                  border: on ? `1px solid color-mix(in srgb, ${CHOSEN} 55%, transparent)` : '1px solid transparent',
                }}
              >
                <span style={{ width: '5cqi', flex: '0 0 auto', fontVariantNumeric: 'tabular-nums', color: on ? CHOSEN : 'var(--text-muted)' }}>
                  {on ? (paused ? <Pause style={{ width: '2.8cqi', height: '2.8cqi' }} /> : <Play style={{ width: '2.8cqi', height: '2.8cqi' }} />) : String(i + 1).padStart(2, '0')}
                </span>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tr.name}</span>
              </button>
            </li>
          );
        })}
      </ol>
  );
}
