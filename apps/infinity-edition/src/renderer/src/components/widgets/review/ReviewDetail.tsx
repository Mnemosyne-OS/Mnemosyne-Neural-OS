// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReviewDetail — the "Review" step of a video (doc 244 §7): its versions side
 * by side, the answer (buttons, text, the mic, the moment of the video) and
 * the thread (doc 196 §5). The file's folder, copies, thumbnail and platforms
 * are the "Prepare" step's; publishing is the "Publish" step's (PublishBox).
 *
 *  - The page keeps this step mounted while another step shows (`active`
 *    false): a comment typed here survives a look at the thumbnail. Hidden,
 *    the video pauses, and a voice note being recorded ends and leaves (the
 *    mic never stays open behind a hidden step).
 *  - An old version whose file a newer one rendered again says so (doc 244 §2),
 *    instead of showing the newer picture under its name.
 *
 *  - The video plays through `mnemo-media://` with the per-run key; main serves
 *    a review's exact file and nothing next to it.
 *  - The mic records here, main keeps and transcribes the note.
 *  - Frame by frame: the player steps one frame at a time at the review's fps,
 *    and each note pinned on an exact frame leaves as soon as it is added (a
 *    comment, no verdict). Main holds those notes as one packet and wakes the
 *    agent 30 s after the last one, so it renders once; the bar shows the
 *    countdown, "cancel wake" to keep pinning, "wake now". A note whose send
 *    failed stays in the draft; "Send to the agent" or a verdict sends it.
 *    The draft survives a closed window (per-viewer storage).
 *  - A line says whether an agent is blocked in `review.wait` right now, so
 *    the person knows if what they send is read now or on the agent's next call.
 *  - Layout (doc 196 §18): the picture in one column, everything that answers
 *    it in the other, once the detail is wide or the film is a Short (its own
 *    width and height say so). Narrow, it stacks; the rules are in review.css.
 *    The answer block sticks to the bottom of its column: the verdicts stay on
 *    screen while the notes and the thread scroll.
 *
 * @module widgets/review/ReviewDetail
 */
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { mediaUrl } from '../explorer/explorerView';
import { openMic } from '../chat/micDevice';
import {
  addNote, DEFAULT_FPS, formatFrame, formatMoment, frameAt, HOST_MS, isPortrait, isUsableFps, isVideo, noteAt, seekTimeOfFrame,
  mediaKey, withDeadline, type FrameNote, type PanelReview,
} from './reviewPanelModel';
import { rewrittenBy } from './reviewFilms';

type T = (key: string, params?: Record<string, string | number>) => string;
type Verdict = 'approve' | 'changes' | 'reject';

const DRAFT_PREFIX = 'mnemo.review.frameNotes.';

/** The notes drafted on a review and not sent yet ([] when storage is closed). */
function loadDraft(id: string): FrameNote[] {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + id);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as FrameNote[]) : [];
  } catch (err) {
    console.warn('[review] frame notes draft not read:', err);
    return [];
  }
}

/** Keeps the draft; an empty one is removed. */
function saveDraft(id: string, notes: readonly FrameNote[]): void {
  try {
    if (notes.length) window.localStorage.setItem(DRAFT_PREFIX + id, JSON.stringify(notes));
    else window.localStorage.removeItem(DRAFT_PREFIX + id);
  } catch (err) {
    console.warn('[review] frame notes draft not kept:', err);
  }
}

interface PlayerProps {
  file: string; mkey: string | null; t: T;
  onTime?: (s: number) => void;
  onPlaying?: (playing: boolean) => void;
  /** The picture's own width and height, once known: a 9:16 Short lays the detail out in two columns. */
  onShape?: (width: number, height: number) => void;
  videoRef?: RefObject<HTMLVideoElement>;
  /** The video is loaded: the detail may put it at a moment and play it (another language of the film, doc 244 §7). */
  onLoaded?: (v: HTMLVideoElement) => void;
}

/** Puts a video at the moment asked, within its length, and plays it when asked. */
function startFrom(v: HTMLVideoElement, startAt: number | undefined, autoPlay: boolean | undefined): void {
  if (startAt !== undefined && startAt > 0) {
    const end = Number.isFinite(v.duration) && v.duration > 0 ? v.duration - 0.05 : startAt;
    v.currentTime = Math.min(startAt, end);
  }
  if (!autoPlay) return;
  // A play the system refuses (no sound device, a policy) leaves the video paused: said in the log.
  void v.play()?.catch((err: unknown) => console.warn('[review] video not resumed:', err));
}

function Player({ file, mkey, onTime, onPlaying, onShape, videoRef, onLoaded, t }: PlayerProps) {
  if (!mkey) return <p className="lab">{t('review.noPlayer')}</p>;
  const url = mediaUrl(file, mkey);
  return isVideo(file)
    ? <video className="rv-media" ref={videoRef} src={url} controls preload="metadata"
      onLoadedMetadata={(e) => {
        onShape?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight);
        onLoaded?.(e.currentTarget);
      }}
      onTimeUpdate={(e) => onTime?.(e.currentTarget.currentTime)}
      onSeeked={(e) => onTime?.(e.currentTarget.currentTime)}
      onPlay={() => onPlaying?.(true)} onPause={() => onPlaying?.(false)} />
    : <img className="rv-media" src={url} alt="" onLoad={(e) => onShape?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />;
}

/** Keys the player takes; a field being typed in keeps its own. */
/**
 * The packet of frame notes main holds before waking the agent: a countdown
 * with "cancel wake" (hold, keep pinning) and "wake now". Ticks once a second
 * only while a countdown runs.
 */
function WakeBar({ review, t }: { review: PanelReview; t: T }) {
  const [clock, setClock] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wakeAt = review.wakeAt;
  useEffect(() => {
    if (wakeAt === undefined) return;
    setClock(Date.now());
    const tick = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(tick);
  }, [wakeAt]);
  if (wakeAt === undefined && !review.wakeHeld) return null;
  const act = async (action: 'hold' | 'now') => {
    setBusy(true);
    setError(null);
    try {
      const res = await withDeadline(window.mnemo.review.wake({ id: review.id, action }));
      if (!res.success) setError(res.error ?? 'FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const seconds = wakeAt === undefined ? 0 : Math.max(0, Math.ceil((wakeAt - clock) / 1000));
  return (
    <div className="rv-row rv-wake" role="group" aria-label={t('review.wake.label')}>
      <span className="lab rv-grow">{review.wakeHeld ? t('review.wake.held') : t('review.wake.in', { seconds })}</span>
      {!review.wakeHeld && <button disabled={busy} onClick={() => void act('hold')}>{t('review.wake.hold')}</button>}
      <button className="primary" disabled={busy} onClick={() => void act('now')}>{t('review.wake.now')}</button>
      {error && <span className="rv-error" role="alert">{t('review.answerFailed', { error })}</span>}
    </div>
  );
}

function typingIn(target: EventTarget): boolean {
  const tag = (target as HTMLElement).tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** One video: its versions (latest by default), the answer, the thread. */
export function ReviewDetail({ chain, t, active = true, startAt, autoPlay, onPlayhead }: {
  chain: PanelReview[]; t: T;
  /** Shown now; hidden while another step of the page shows (the video pauses). */
  active?: boolean;
  /** Where the latest version starts and whether it plays: the moment another language of the film was at. */
  startAt?: number;
  autoPlay?: boolean;
  /** Where the video is and whether it plays, as it goes: the page carries it to the next language. */
  onPlayhead?: (seconds: number, playing: boolean) => void;
}) {
  // null = follow the latest version, so a retake shows up here by itself.
  const [picked, setPicked] = useState<string | null>(null);
  const shownIndex = Math.max(0, picked ? chain.findIndex((v) => v.id === picked) : chain.length - 1);
  // A group always holds at least one version.
  const review = (chain[shownIndex] ?? chain[chain.length - 1]) as PanelReview;
  const [mkey, setMkey] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [now, setNow] = useState(0);
  const [pinned, setPinned] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What became of the last wake mail: 'SENT', or why it was not written. */
  const [woke, setWoke] = useState<string | null>(null);
  // Picking another version of the same film: its line says nothing about this one.
  useEffect(() => { setWoke(null); }, [review.id]);
  const [recording, setRecording] = useState(false);
  const [compare, setCompare] = useState(false);
  /** Valider was pressed once: the approval waits for its confirmation. */
  const [confirmApprove, setConfirmApprove] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  /** Notes sent on add whose answer has not come back yet. */
  const inFlight = useRef(new Set<FrameNote>());
  const [fps, setFps] = useState<number>(review.fps ?? DEFAULT_FPS);
  const [notes, setNotes] = useState<FrameNote[]>(() => loadDraft(review.id));
  const [noteText, setNoteText] = useState('');
  const [playing, setPlaying] = useState(false);
  /** A picture taller than wide (a 9:16 Short): the side column takes the empty half. */
  const [portrait, setPortrait] = useState(false);
  // The moment another language was at, taken once by the first video that
  // loads: a version picked later starts where it starts.
  const pendingStart = useRef(startAt !== undefined || autoPlay ? { at: startAt, play: autoPlay } : null);
  const takeStart = (v: HTMLVideoElement) => {
    const start = pendingStart.current;
    if (!start) return;
    pendingStart.current = null;
    startFrom(v, start.at, start.play);
  };
  // Where the video is, as it goes: the page carries it to the next language of the film.
  const playheadTo = useRef(onPlayhead);
  playheadTo.current = onPlayhead;
  useEffect(() => { playheadTo.current?.(now, playing); }, [now, playing]);

  // Another version shown: its own draft and its own rate.
  useEffect(() => {
    setNotes(loadDraft(review.id));
    setFps(review.fps ?? DEFAULT_FPS);
    setNow(0);
    // A confirmation asked on one version never approves another.
    setConfirmApprove(false);
  }, [review.id, review.fps]);

  // Another step of the page shows: the film stops, it never plays unseen, and
  // a voice note being recorded ends and leaves as if Stop were pressed (a
  // comment, no verdict): the mic never stays open behind a hidden step.
  useEffect(() => {
    if (active) return;
    videoRef.current?.pause();
    const rec = recRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, [active]);

  const updateNotes = (next: FrameNote[]) => {
    setNotes(next);
    saveDraft(review.id, next);
  };
  const frame = frameAt(now, fps);
  /** A note already sent counted frames at this rate: it stays fixed. */
  const sentNotes = review.answers.some((a) => (a.notes?.length ?? 0) > 0);
  const oneSecond = Math.max(1, Math.round(fps));

  /** Shows frame `n` (clamped to the video), paused. */
  const showFrame = (n: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    const last = Number.isFinite(v.duration) ? Math.max(0, frameAt(v.duration, fps) - 1) : Number.POSITIVE_INFINITY;
    v.currentTime = seekTimeOfFrame(Math.min(Math.max(0, n), last), fps);
    setNow(v.currentTime);
  };
  const step = (frames: number) => {
    const v = videoRef.current;
    if (v) showFrame(frameAt(v.currentTime, fps) + frames);
  };
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch((err: unknown) => console.warn('[review] play refused:', err));
    else v.pause();
  };
  /** Drops one note from the draft, whatever else was added meanwhile. */
  const dropDraftNote = (note: FrameNote) => {
    setNotes((cur) => {
      const next = cur.filter((n) => n !== note);
      saveDraft(review.id, next);
      return next;
    });
  };
  // A note leaves as soon as it is added (a comment, no verdict): the agent
  // sees it while the person keeps watching. It sits in the draft until main
  // has it, so a failed send stays on screen for "Send to the agent".
  const addFrameNote = () => {
    const txt = noteText.trim();
    if (!txt) return;
    const note = noteAt(frame, fps, txt);
    updateNotes(addNote(notes, note));
    setNoteText('');
    setError(null);
    inFlight.current.add(note);
    void withDeadline(window.mnemo.review.answer({ id: review.id, verdict: null, notes: [note], fps }))
      .then((res) => {
        if (res.success) dropDraftNote(note);
        else setError(res.error ?? 'FAILED');
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => inFlight.current.delete(note));
  };
  const onKeys = (e: KeyboardEvent<HTMLElement>) => {
    if (!isVideo(review.file) || typingIn(e.target)) return;
    if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -oneSecond : -1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? oneSecond : 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); videoRef.current?.pause(); noteRef.current?.focus(); }
  };

  useEffect(() => {
    let live = true;
    void mediaKey().then((k) => { if (live) setMkey(k); });
    return () => {
      live = false;
      // Never leave the mic open behind a closed review.
      // Its stop must not send a note to a review the person just left.
      const rec = recRef.current;
      if (rec) { rec.onstop = null; rec.ondataavailable = null; }
      if (rec && rec.state !== 'inactive') rec.stop();
      rec?.stream.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const previous = shownIndex > 0 ? chain[shownIndex - 1] : undefined;
  /** A newer version rendered this version's file again: what plays is no longer this version. */
  const rewritten = rewrittenBy(chain, review.id);

  const send = async (verdict: Verdict | null) => {
    setBusy(true);
    setError(null);
    setWoke(null);
    // A note already on its way is not sent a second time with the button.
    const pending = notes.filter((n) => !inFlight.current.has(n));
    try {
      const res = await withDeadline(window.mnemo.review.answer({
        id: review.id, verdict, ...(text.trim() ? { text: text.trim() } : {}), ...(pinned !== null ? { atSecond: pinned } : {}),
        ...(pending.length ? { notes: pending, fps } : {}),
      }));
      if (!res.success) setError(res.error ?? 'FAILED');
      else { setText(''); setPinned(null); updateNotes(notes.filter((n) => inFlight.current.has(n))); }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  // Mail for the session that opened the review (doc 196 §15.5.1): every
  // answer since the last mail, the draft first recorded when there is one.
  // Pinned notes already left on add, so an empty draft is the usual case. A
  // note still in flight is not resent: it stays in the draft, like `send`.
  const wake = async () => {
    setBusy(true);
    setError(null);
    setWoke(null);
    const pending = notes.filter((n) => !inFlight.current.has(n));
    try {
      const res = await withDeadline(window.mnemo.review.wakeAgent({
        id: review.id, ...(text.trim() ? { text: text.trim() } : {}), ...(pinned !== null ? { atSecond: pinned } : {}),
        ...(pending.length ? { notes: pending, fps } : {}),
      }));
      if (!res.success || !res.data) { setError(res.error ?? 'FAILED'); return; }
      setText(''); setPinned(null); updateNotes(notes.filter((n) => inFlight.current.has(n)));
      setWoke(res.data.mail);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = async () => {
    if (recording) { recRef.current?.stop(); return; }
    setError(null);
    try {
      // Through the registry door: the open-mic light counts this note, and the
      // device chosen in Settings › Voice is the one that records it.
      const stream = await openMic('review voice note');
      const rec = new MediaRecorder(stream);
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onstop = async () => {
        setRecording(false);
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(parts, { type: rec.mimeType || 'audio/webm' });
        if (!blob.size) return;
        setBusy(true);
        try {
          // Transcription runs in main: give it the long bound.
          const res = await withDeadline(window.mnemo.review.answerVoice({
            // A voice note decides nothing by itself: the buttons do.
            id: review.id, bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type, verdict: null,
            ...(pinned !== null ? { atSecond: pinned } : {}),
          }), HOST_MS);
          if (!res.success) setError(res.error ?? 'FAILED');
          else setPinned(null);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBusy(false);
        }
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (err) {
      setError(t('review.micDenied', { error: err instanceof Error ? err.message : String(err) }));
    }
  };

  return (
    // Two columns once the detail is wide enough (or the film is a Short): the
    // picture on the left, everything that answers it on the right, so the
    // answer is on screen without scrolling. Narrow, it all stacks (review.css).
    <div className="rv-detail-wrap" hidden={!active}>
    <section className={`rv-detail${portrait ? ' rv-portrait' : ''}`} onKeyDown={onKeys}>
      <div className="rv-detail-in">
      <div className="rv-stage-col">
        <div className={`rv-stage${compare && previous ? ' rv-two' : ''}`}>
          {compare && previous && (
            <figure className="hud rv-fig">
              <Player file={previous.file} mkey={mkey} t={t} />
              <figcaption className="lab">V{previous.version}</figcaption>
            </figure>
          )}
          <figure className="hud rv-fig">
            <Player file={review.file} mkey={mkey} onTime={setNow} onPlaying={setPlaying} videoRef={videoRef} onLoaded={takeStart} t={t}
              onShape={(w, h) => setPortrait(isPortrait(w, h))} />
            <figcaption className="lab">V{review.version} · {review.askedBy.label}</figcaption>
          </figure>
        </div>
      </div>

      <div className="rv-side">
      <div className="rv-row">
        <h3 className="rv-title">{review.title}</h3>
        {previous && (
          <button className={compare ? 'chosen' : ''} aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
            {t('review.compare', { version: previous.version })}
          </button>
        )}
      </div>
      {review.missing && <p className="rv-error">{t('review.lib.missing')}</p>}
      {rewritten && <p className="lab rv-warn" role="note">{t('review.video.rewritten', { version: rewritten.version })}</p>}
      {chain.length > 1 && (
        <div role="group" aria-label={t('review.versionsLabel')} className="segmented rv-versions">
          {chain.map((v, i) => (
            <button key={v.id} className={i === shownIndex ? 'chosen' : ''} aria-pressed={i === shownIndex}
              onClick={() => setPicked(i === chain.length - 1 ? null : v.id)}>V{v.version}</button>
          ))}
        </div>
      )}
      {review.question && <p className="rv-question">{review.question}</p>}
      {review.telegramError && <p className="rv-error">{t('review.telegramFailed', { error: review.telegramError })}</p>}

      {isVideo(review.file) && mkey && (
        <div className="rv-frames hud" role="group" aria-label={t('review.frames.label')}>
          <div className="rv-row">
            <button onClick={() => step(-oneSecond)}>{t('review.frames.back1s')}</button>
            <button onClick={() => step(-1)}>{t('review.frames.back1f')}</button>
            <button className="primary" aria-pressed={playing} onClick={togglePlay}>{playing ? t('review.frames.pause') : t('review.frames.play')}</button>
            <button onClick={() => step(1)}>{t('review.frames.fwd1f')}</button>
            <button onClick={() => step(oneSecond)}>{t('review.frames.fwd1s')}</button>
            <output className="rv-tc">{formatMoment(now)} · {formatFrame(frame)}</output>
            <span className="rv-grow" />
            <label className="lab rv-fps">{t('review.frames.fps')}
              {/* The rate is fixed once a note counts frames with it. */}
              <input type="number" min={1} max={240} value={fps} disabled={notes.length > 0 || sentNotes}
                onChange={(e) => { const v = Number(e.target.value); if (isUsableFps(v)) setFps(v); }} />
            </label>
          </div>
          <p className="lab">{t('review.frames.hint')}</p>
          <div className="rv-row">
            <input ref={noteRef} className="rv-grow" value={noteText} onChange={(e) => setNoteText(e.target.value)}
              placeholder={t('review.frames.notePlaceholder')} aria-label={t('review.frames.notePlaceholder')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); addFrameNote(); }
                else if (e.key === 'Escape') { e.currentTarget.blur(); }
              }} />
            <button className="primary" disabled={!noteText.trim()} onClick={addFrameNote}>{t('review.frames.add')}</button>
          </div>
          {notes.length > 0 && (
            <>
              <span className="lab">{t('review.frames.notes', { count: notes.length })}</span>
              <ol className="rv-notes">
                {notes.map((n, i) => (
                  <li key={`${n.atFrame}-${i}`}>
                    <button className="rv-note-go" title={t('review.frames.goTo', { frame: n.atFrame })} onClick={() => showFrame(n.atFrame)}>
                      {formatMoment(n.atSecond)} · {formatFrame(n.atFrame)}
                    </button>
                    <span className="rv-grow">{n.text}</span>
                    <button aria-label={t('review.frames.remove')} title={t('review.frames.remove')}
                      onClick={() => updateNotes(notes.filter((_, j) => j !== i))}>×</button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}

      {review.answers.length > 0 && (
        <details className="rv-thread-box" open={review.answers.length <= 3}>
          <summary className="lab">{t('review.thread', { count: review.answers.length })}</summary>
          <ol className="rv-thread">
            {review.answers.map((a, i) => (
              <li key={i} className="hud">
                <span className="lab">{t(`review.from.${a.from}`)}{a.atSecond !== undefined ? ` · ${formatMoment(a.atSecond)}` : ''}</span>
                {a.verdict && <span className={`rv-state rv-state-${a.verdict}`}>{t(`review.verdict.${a.verdict}`)}</span>}
                {a.text && <p>{a.text}</p>}
                {a.notes && a.notes.length > 0 && (
                  <>
                    <span className="lab">{t('review.frames.sentNotes', { count: a.notes.length, fps: a.fps ?? fps })}</span>
                    <ol className="rv-notes">
                      {a.notes.map((n, j) => (
                        <li key={j}>
                          {/* Jump only when the frames were counted at the rate shown. */}
                          <button className="rv-note-go" disabled={a.fps !== undefined && a.fps !== fps}
                            title={t('review.frames.goTo', { frame: n.atFrame })} onClick={() => showFrame(n.atFrame)}>
                            {formatMoment(n.atSecond)} · {formatFrame(n.atFrame)}
                          </button>
                          <span className="rv-grow">{n.text}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                {a.audioPath && !a.text && <p className="lab">{t(a.transcript === 'NO_MODEL' ? 'review.voiceNoModel' : 'review.voiceFailed')}</p>}
                {a.audioPath && mkey && <audio controls preload="none" src={mediaUrl(a.audioPath, mkey)} />}
              </li>
            ))}
          </ol>
        </details>
      )}

      <div className="rv-answer hud">
        <p className={`lab rv-listening${review.listening ? ' on' : ''}`} role="status">
          {review.listening ? t('review.listening') : t('review.notListening')}
        </p>
        <WakeBar review={review} t={t} />
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t('review.placeholder')} rows={2} aria-label={t('review.placeholder')} />
        <div className="rv-row">
          {isVideo(review.file) && (
            <button className={pinned !== null ? 'chosen' : ''} onClick={() => setPinned(pinned === null ? Math.floor(now) : null)}>
              {pinned === null ? t('review.pin', { at: formatMoment(now) }) : t('review.pinned', { at: formatMoment(pinned) })}
            </button>
          )}
          <button className={recording ? 'rv-rec' : ''} aria-pressed={recording} onClick={() => void toggleMic()} disabled={busy && !recording}>
            {recording ? t('review.micStop') : t('review.mic')}
          </button>
          {/* The verdicts wrap together, to the right: Approve never ends alone on a line. */}
          <div className="rv-row rv-verdicts">
          {/* No verdict: the text and the frame notes reach the agent now, the state does not move. */}
          <button disabled={busy || (!text.trim() && notes.every((n) => inFlight.current.has(n)))} title={t('review.sendHint')}
            onClick={() => void send(null)}>{t('review.send')}</button>
          {review.agent?.session && review.agent.tree && (
            <button disabled={busy} title={t('review.mail.hint')}
              onClick={() => void wake()}>{t('review.mail.button')}</button>
          )}
          <button disabled={busy} onClick={() => void send('reject')}>{t('review.reject')}</button>
          <button disabled={busy} onClick={() => void send('changes')}>{t('review.change')}</button>
          <button className="primary" disabled={busy || confirmApprove} aria-pressed={confirmApprove}
            onClick={() => setConfirmApprove(true)}>{t('review.approve')}</button>
          </div>
        </div>
        {/* An approval is asked twice: a double click must not approve twice. */}
        {confirmApprove && (
          <div className="rv-row rv-confirm" role="group" aria-label={t('review.approveConfirm.question')}>
            <span className="lab rv-grow">{t('review.approveConfirm.question')}</span>
            <button disabled={busy} onClick={() => setConfirmApprove(false)}>{t('review.approveConfirm.no')}</button>
            <button className="primary" disabled={busy}
              onClick={() => { setConfirmApprove(false); void send('approve'); }}>{t('review.approveConfirm.yes')}</button>
          </div>
        )}
        {error && <p className="rv-error" role="alert">{t('review.answerFailed', { error })}</p>}
        {woke === 'SENT' && <p className="lab" role="status">{t('review.mail.sent')}</p>}
        {woke !== null && woke !== 'SENT' && <p className="rv-error" role="alert">{t('review.mail.failed', { error: woke })}</p>}
      </div>
      </div>
      </div>
    </section>
    </div>
  );
}

