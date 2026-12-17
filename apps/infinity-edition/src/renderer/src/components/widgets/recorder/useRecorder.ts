// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useRecorder — the recorder's state, wiring the two audio graphs to the files.
 *
 * The widget is a view over this. Kept apart so the arithmetic in
 * recorderModel and the machinery here can both be exercised without a canvas.
 *
 * Two modes (doc 249 §6): a conversation (microphone and the other side,
 * 16 kHz mono, made to be transcribed) and a music take (the computer's sound
 * alone, native rate, stereo). They share the session, the gate and the files
 * of main; they do not share a capture graph (`dualCapture` / `musicCapture`).
 * 🚨 The list is SPLIT here: `sessions` holds the conversations and
 * `musicTakes` the takes, so no transcription surface downstream (the library,
 * the batches, the far view, the line) is ever handed a music take.
 *
 * Two rules the shape here exists to keep:
 *  - 🚨 the capture NEVER outlives the component (rule 10). A hidden recorder
 *    with a live microphone and no window showing it is the worst thing this
 *    feature could do, so unmount stops the graphs first and tells main second.
 *  - 🎭 what the machine can do is asked once, at mount, and a machine that
 *    cannot capture system audio still records the human — `caps` is null
 *    until answered, and null renders as "asking", never as "cannot".
 *
 * @module widgets/recorder/useRecorder
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { startDualCapture, type SystemAudioFailure, type TrackName } from './dualCapture';
import { startMusicCapture, type MusicCaptureStart, type MusicFormat } from './musicCapture';
import { isMusicTake, type RecorderMode } from './recorderModel';
import { readAgenda, readAgendaState } from '../agenda/agendaStore';
import { meetingNow } from '../agenda/agendaGoogleSync';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

const WANT_SYSTEM_AUDIO_KEY = 'mnemo:recorder_system_audio';

function readWantSystemAudio(): boolean {
  // Default ON: recording only your own half of a call is almost never what
  // someone pressing "record the conversation" meant.
  try { return localStorage.getItem(WANT_SYSTEM_AUDIO_KEY) !== '0'; } catch { return true; }
}

/**
 * The mode a window opens in. 🚨 ALWAYS a conversation, never the one last
 * chosen. The mode used to be remembered: somebody who had tried a music take
 * once would open this window three days later for a meeting, press the red
 * button by habit, and record no microphone at all, with nothing but a ticked
 * tile to say so (cold review of 2026-11-19, doc 249 §11). One click more for
 * a music take costs less than a meeting recorded without its own voice.
 */
const OPENING_MODE: RecorderMode = 'conversation';

/** What both capture graphs give the hook: something to stop. */
interface RunningCapture { stop: () => Promise<void> }

/**
 * `mix` is the level of a music take: the computer's sound, every channel.
 * Optional: a conversation has none, and a reader takes an absent one as silence.
 */
export interface RecorderLevels { me: number; them: number; mix?: number }

const NO_LEVELS: RecorderLevels = { me: 0, them: 0, mix: 0 };

export interface UseRecorder {
  /** null while the capability probe is in flight — not "cannot". */
  caps: RecorderCapabilities | null;
  /** The conversations. 🚨 Never a music take: those are `musicTakes`. */
  sessions: RecordingSession[];
  /** The music takes (doc 249 §6), newest first as main lists them. */
  musicTakes: RecordingSession[];
  /** The recording in flight, or null. */
  active: { id: string; startedAt: string } | null;
  /** What the recording in flight is, or null when nothing records. */
  activeKind: RecorderMode | null;
  /** What the next recording will be. A window always opens on a conversation. */
  mode: RecorderMode;
  /** Ignored while a recording runs: a recording does not change kind midway. */
  setMode: (m: RecorderMode) => void;
  /**
   * The format of the music take in flight, MEASURED by the capture (the rate
   * the audio context runs at, the channels the tap reads). Null otherwise,
   * and for a take this window is not driving.
   */
  musicFormat: MusicFormat | null;
  /**
   * Why the last music take did not start. 🎭 In this mode a refusal is the
   * whole answer: there is no microphone to fall back on, so nothing recorded.
   */
  musicFailure: SystemAudioFailure | null;
  /** The last music take was stopped before any sound arrived: nothing was kept. */
  musicNothingCaptured: boolean;
  /**
   * Whether the other side is actually being captured right now.
   *
   * 🚨 MEASURED — true once a sample has arrived on the `them` track of a
   * conversation or on the `mix` track of a music take, which is the same
   * rule main writes into the manifest (a writer exists for that track).
   * It used to be the stream HANDSHAKE: a `getDisplayMedia` that returned an
   * audio track was enough to print "Recording both sides" for a whole meeting.
   * Those are two different facts and they disagree on exactly the machine
   * this matters on — `platformSupportsLoopback` says yes to every Linux
   * without asking anything, and a Chromium whose Pulseaudio backend is not
   * there can hand back a track that never delivers. The manifest would then
   * say `systemAudio: false` with no file, while the window had said the
   * opposite for an hour.
   */
  systemAudioLive: boolean;
  /**
   * The stream was obtained, but nothing has come down it yet.
   *
   * Its own state because the alternative sentences are both wrong: "recording
   * both sides" is a claim, and "microphone only, as asked" blames a choice the
   * person did not make.
   */
  systemAudioSilent: boolean;
  /** Why it is not, when a recording asked for it and did not get it. */
  systemAudioFailure: SystemAudioFailure | null;
  levels: RecorderLevels;
  busy: boolean;
  error: string | null;
  wantSystemAudio: boolean;
  setWantSystemAudio: (v: boolean) => void;
  /** `declared`: the appointment a meeting card asked this recording for (doc 154). */
  start: (declared?: RecordingMeetingDTO) => Promise<void>;
  stop: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Name a recording. An empty string takes its name away. */
  rename: (id: string, label: string) => Promise<void>;
  reveal: (id: string) => Promise<void>;
  /**
   * What this machine can transcribe with.
   *
   * 🎭 null until main has answered — which renders as "checking", never as
   * "you have no engine". Same rule as `caps`, and the same reason: the
   * sentence for "not installed" tells someone to go and install something.
   */
  readiness: TranscribeReadiness | null;
  /** The transcription in flight, whichever window started it, or null. */
  transcribing: TranscribeJob | null;
  /** Why the last transcription stopped, when it did not finish. */
  transcribeError: string | null;
  /** Ticks on every finished job, so a view can re-read its transcript. */
  transcribedAt: number;
  transcribe: (id: string, modelId: string) => Promise<void>;
  cancelTranscribe: () => Promise<void>;
  /** Re-read the list from main. Used after an import adds sessions. */
  refresh: () => Promise<void>;
  /** Groups of imported files (doc 112 §13). */
  batches: RecorderBatch[];
  /** The batch file is on disk and does not parse: said, never drawn as « no batch ». */
  batchesUnreadable: boolean;
  /** The transcription line, running or just ended, or null. */
  queue: RecorderQueueState | null;
  /**
   * Whether the list has been read (rule 11).
   *
   * 🎭 `loading` until main first answers: an empty `sessions` before that is
   * NOT « nothing recorded », and saying so for the first half-second is what
   * makes the window look unfinished. `failed` only when the FIRST read fails;
   * a later failure keeps the list on screen and says the error beside it.
   */
  listState: 'loading' | 'ready' | 'failed';
}

/**
 * The setters and refs every recorder step writes through. All of them keep
 * their identity for the life of the hook (React setters and refs), so the
 * kit is made once and the callbacks built on it keep theirs.
 */
interface RecorderKit {
  setCaps: Dispatch<SetStateAction<RecorderCapabilities | null>>;
  setSessions: Dispatch<SetStateAction<RecordingSession[]>>;
  setMusicTakes: Dispatch<SetStateAction<RecordingSession[]>>;
  setActive: Dispatch<SetStateAction<{ id: string; startedAt: string } | null>>;
  setActiveKind: Dispatch<SetStateAction<RecorderMode | null>>;
  setModeState: Dispatch<SetStateAction<RecorderMode>>;
  setMusicFormat: Dispatch<SetStateAction<MusicFormat | null>>;
  setMusicFailure: Dispatch<SetStateAction<SystemAudioFailure | null>>;
  setMusicNothingCaptured: Dispatch<SetStateAction<boolean>>;
  setSystemAudioLive: Dispatch<SetStateAction<boolean>>;
  setSystemAudioOpened: Dispatch<SetStateAction<boolean>>;
  setSystemAudioFailure: Dispatch<SetStateAction<SystemAudioFailure | null>>;
  setLevels: Dispatch<SetStateAction<RecorderLevels>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setReadiness: Dispatch<SetStateAction<TranscribeReadiness | null>>;
  setTranscribing: Dispatch<SetStateAction<TranscribeJob | null>>;
  setTranscribeError: Dispatch<SetStateAction<string | null>>;
  setTranscribedAt: Dispatch<SetStateAction<number>>;
  setBatches: Dispatch<SetStateAction<RecorderBatch[]>>;
  setBatchesUnreadable: Dispatch<SetStateAction<boolean>>;
  setQueue: Dispatch<SetStateAction<RecorderQueueState | null>>;
  setListState: Dispatch<SetStateAction<'loading' | 'ready' | 'failed'>>;
  captureRef: { current: RunningCapture | null };
  levelRef: { current: RecorderLevels };
  mounted: { current: boolean };
  writeFailed: { current: boolean };
}

/** What `start` reads from the render it was made in. */
interface StartInputs {
  declared?: RecordingMeetingDTO;
  busy: boolean;
  caps: RecorderCapabilities | null;
  wantSystemAudio: boolean;
  mode: RecorderMode;
  startMusic: () => Promise<void>;
}

/** The recorder's state and actions. 🚨 Unmount stops the capture graphs
 *  before telling main, so a microphone never outlives the widget. */
export function useRecorder(): UseRecorder {
  const [caps, setCaps] = useState<RecorderCapabilities | null>(null);
  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [musicTakes, setMusicTakes] = useState<RecordingSession[]>([]);
  const [active, setActive] = useState<{ id: string; startedAt: string } | null>(null);
  const [activeKind, setActiveKind] = useState<RecorderMode | null>(null);
  const [mode, setModeState] = useState<RecorderMode>(OPENING_MODE);
  const [musicFormat, setMusicFormat] = useState<MusicFormat | null>(null);
  const [musicFailure, setMusicFailure] = useState<SystemAudioFailure | null>(null);
  const [musicNothingCaptured, setMusicNothingCaptured] = useState(false);
  const [systemAudioLive, setSystemAudioLive] = useState(false);
  /** The loopback stream was obtained. Not the same as it carrying anything. */
  const [systemAudioOpened, setSystemAudioOpened] = useState(false);
  const [systemAudioFailure, setSystemAudioFailure] = useState<SystemAudioFailure | null>(null);
  const [levels, setLevels] = useState<RecorderLevels>(NO_LEVELS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wantSystemAudio, setWant] = useState(readWantSystemAudio);
  const [readiness, setReadiness] = useState<TranscribeReadiness | null>(null);
  const [transcribing, setTranscribing] = useState<TranscribeJob | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [transcribedAt, setTranscribedAt] = useState(0);
  const [batches, setBatches] = useState<RecorderBatch[]>([]);
  const [batchesUnreadable, setBatchesUnreadable] = useState(false);
  const [queue, setQueue] = useState<RecorderQueueState | null>(null);
  const [listState, setListState] = useState<'loading' | 'ready' | 'failed'>('loading');

  const captureRef = useRef<RunningCapture | null>(null);
  /** Latest levels, written from the audio callbacks and flushed on a timer —
   *  setState per frame would re-render the widget ~8 times a second. */
  const levelRef = useRef<RecorderLevels>(NO_LEVELS);
  const mounted = useRef(true);
  /** Set the first time a chunk is refused for a reason that is not teardown. */
  const writeFailed = useRef(false);
  const [kit] = useState<RecorderKit>(() => ({
    setCaps, setSessions, setMusicTakes, setActive, setActiveKind, setModeState, setMusicFormat, setMusicFailure,
    setMusicNothingCaptured, setSystemAudioLive, setSystemAudioOpened, setSystemAudioFailure, setLevels, setBusy,
    setError, setReadiness, setTranscribing, setTranscribeError, setTranscribedAt, setBatches, setBatchesUnreadable,
    setQueue, setListState, captureRef, levelRef, mounted, writeFailed,
  }));

  const refresh = useCallback(() => refreshList(kit), [kit]);

  useEffect(() => {
    mounted.current = true;
    // Capabilities do not change within a session (rule 15) — asked once.
    void window.mnemo.recorder.capabilities().then((res) => applyCapabilities(kit, res));
    void refresh();
    return () => { mounted.current = false; };
  }, [kit, refresh]);

  /**
   * The transcription state, pushed from main.
   *
   * Subscribed for the life of the widget rather than for the life of a job:
   * a job outlives the view that started it, and a widget reopened halfway
   * through must see it move. Every event carries the whole state, so this
   * replaces and never merges.
   */
  useEffect(() => {
    const off = window.mnemo.recorder.onTranscribe((e) => onTranscribePushed(kit, e, refresh));
    return off;
  }, [kit, refresh]);

  /**
   * The transcription line, pushed from main (doc 112 §13). Replaced whole.
   *
   * A file that ends ALSO ends a job, and `onTranscribe` already re-reads the
   * list for it. The line's own end is re-read here too: a batch whose last
   * file was filed into a vault has rows that changed.
   */
  useEffect(() => {
    const off = window.mnemo.recorder.onQueue((e) => {
      if (!mounted.current) return;
      setQueue(e.queue);
      if (e.queue?.ended) void refresh();
    });
    return off;
  }, [refresh]);

  // Level meters: one flush per 100 ms while a capture is running, and no
  // timer at all when nothing is being recorded.
  useEffect(() => {
    if (!captureRef.current && !active) return;
    const h = window.setInterval(() => setLevels({ ...levelRef.current }), 100);
    return () => window.clearInterval(h);
  }, [active]);

  useEffect(() => () => {
    // 🚨 The capture dies with the component, always. Stopping the graphs is
    // synchronous enough to matter; telling main is best-effort. A session
    // left open by a WINDOW that vanished (closed, reloaded, renderer crash)
    // is closed by main itself, which watches the starting WebContents
    // (ipc/recorderHandlers `hookWindowGone`) — the on-disk repair on the next
    // list only covers a death of main.
    const cap = captureRef.current;
    if (cap) {
      captureRef.current = null;
      void cap.stop().then(() => window.mnemo.recorder.stop());
    }
  }, []);

  const setWantSystemAudio = useCallback((v: boolean) => {
    setWant(v);
    try { localStorage.setItem(WANT_SYSTEM_AUDIO_KEY, v ? '1' : '0'); } catch { /* private mode */ }
  }, []);

  const setMode = useCallback((m: RecorderMode) => {
    // A recording in flight keeps the kind it started with, whichever window drives it.
    if (captureRef.current || active) return;
    setModeState(m);
    // What the last music take said belongs to that take, not to the next choice.
    setMusicFailure(null);
    setMusicNothingCaptured(false);
  }, [active]);

  const startMusic = useCallback((): Promise<void> => startMusicTake(kit), [kit]);

  /**
   * @param declared The appointment this recording is FOR, when a meeting card
   *   asked for it (doc 154). It wins over the clock: the card knows which
   *   meeting it is about, `meetingNow` would guess between two overlapping ones.
   */
  const start = useCallback((declared?: RecordingMeetingDTO) => (
    startRecording(kit, { declared, busy, caps, wantSystemAudio, mode, startMusic })
  ), [kit, busy, caps, wantSystemAudio, mode, startMusic]);

  const stop = useCallback(() => stopRecording(kit, busy, refresh), [kit, busy, refresh]);

  const remove = useCallback(async (id: string) => {
    const res = await window.mnemo.recorder.delete(id);
    if (!res.success) setError(res.error ?? 'DELETE_FAILED');
    await refresh();
  }, [refresh]);

  /**
   * Name a recording, or clear its name with an empty string.
   *
   * 🚨 The list is re-read rather than patched in place: main trims, collapses
   * and caps the name, so the only true version of it is the one that came
   * back from the file.
   */
  const rename = useCallback(async (id: string, label: string) => {
    const res = await window.mnemo.recorder.rename(id, label);
    if (!res.success) setError(res.error ?? 'RENAME_FAILED');
    await refresh();
  }, [refresh]);

  const reveal = useCallback(async (id: string) => {
    const res = await window.mnemo.recorder.reveal(id);
    if (!res.success) setError(res.error ?? 'REVEAL_FAILED');
  }, []);

  /**
   * Start a transcription and do NOT sit on it.
   *
   * The reply lands when the whole job ends, which is minutes away; every
   * frame of that is on the event channel instead, so a window that closes
   * and reopens picks the job back up. The reply is still read: a job that
   * never started (no model, another one running) fails here, before a single
   * event exists to carry the news.
   */
  const transcribe = useCallback(async (id: string, modelId: string) => {
    setTranscribeError(null);
    const res = await window.mnemo.recorder.transcribe(id, modelId);
    if (!mounted.current) return;
    if (!res.success) setTranscribeError(res.error ?? 'TRANSCRIBE_FAILED');
  }, []);

  const cancelTranscribe = useCallback(() => cancelTranscription(kit, refresh), [kit, refresh]);

  return {
    caps, sessions, musicTakes, active, activeKind, mode, setMode, musicFormat, musicFailure, musicNothingCaptured,
    systemAudioLive, systemAudioFailure, levels, busy, error,
    // Opened but silent: the stream exists and has carried nothing.
    systemAudioSilent: systemAudioOpened && !systemAudioLive,
    wantSystemAudio, setWantSystemAudio, start, stop, remove, rename, reveal,
    readiness, transcribing, transcribeError, transcribedAt, transcribe, cancelTranscribe,
    refresh, batches, batchesUnreadable, queue, listState,
  };
}

type ListAnswer = Awaited<ReturnType<typeof window.mnemo.recorder.list>>;

/** Re-reads the list from main. */
async function refreshList(kit: RecorderKit): Promise<void> {
  let res: ListAnswer;
  try {
    res = await window.mnemo.recorder.list();
  } catch (err) {
    // A bridge that throws is a read that failed, said like one (rule 7).
    if (!kit.mounted.current) return;
    kit.setError(err instanceof Error ? err.message : String(err));
    kit.setListState(prev => (prev === 'ready' ? 'ready' : 'failed'));
    return;
  }
  if (!kit.mounted.current) return;
  if (!res.success || !res.data) {
    kit.setListState(prev => (prev === 'ready' ? 'ready' : 'failed'));
  }
  if (res.success && res.data) {
    applyListData(kit, res.data);
  } else if (res.error) {
    kit.setError(res.error);
  }
}

/** Writes one list answer into the state. */
function applyListData(kit: RecorderKit, data: NonNullable<ListAnswer['data']>): void {
  kit.setListState('ready');
  // 🚨 Split once, here: everything that offers a transcription reads
  // `sessions`, and a music take is never in it.
  kit.setSessions(data.sessions.filter(s => !isMusicTake(s)));
  kit.setMusicTakes(data.sessions.filter(isMusicTake));
  // 🎭 `?? null` and not the raw field: an answer that carries no readiness
  // is "nobody has told us yet", which is the state the interface draws as
  // "checking". Passed through undefined it is neither null nor a readiness
  // — every `=== null` check below reads false and the next line dereferences
  // it. An older main, or a mock, is enough to produce that shape.
  kit.setReadiness(data.readiness ?? null);
  // The job main is holding, which may have been started by another window
  // or before this one was reopened. The push events keep it moving; this
  // is how a widget that mounted mid-job starts out truthful.
  kit.setTranscribing(data.transcribing);
  // `?? []` / `?? null`: an older main answers without these fields, and
  // that is « nothing known about batches », the same as having none.
  kit.setBatches(data.batches ?? []);
  kit.setBatchesUnreadable(data.batchesUnreadable === true);
  kit.setQueue(data.queue ?? null);
  kit.setActive(data.active ? { id: data.active.id, startedAt: data.active.startedAt } : null);
  // An older main says no kind: it only knew conversations.
  kit.setActiveKind(data.active ? (data.active.kind === 'music' ? 'music' : 'conversation') : null);
  // A recording main knows about but this window is not driving (the widget
  // was reopened): its levels are unknowable from here, and the honest
  // reading is silence rather than a bar somebody would take for signal.
  // 🎭 Main's `active.systemAudio` is the MEASURED fact (a `them.wav` exists
  // because a sample landed), which is now the same rule this window uses —
  // so a widget that mounted mid-session and one that started the session
  // say the same thing about the same recording. `opened` cannot be known
  // from here: this window does not hold that stream.
  if (data.active) {
    kit.setSystemAudioLive(data.active.systemAudio);
    kit.setSystemAudioOpened(data.active.systemAudio);
  }
}

function applyCapabilities(kit: RecorderKit, res: Awaited<ReturnType<typeof window.mnemo.recorder.capabilities>>): void {
  if (!kit.mounted.current) return;
  if (res.success && res.data) kit.setCaps(res.data);
  else kit.setError(res.error ?? 'CAPABILITIES_UNREADABLE');
}

function onTranscribePushed(
  kit: RecorderKit,
  e: Parameters<Parameters<typeof window.mnemo.recorder.onTranscribe>[0]>[0],
  refresh: () => Promise<void>,
): void {
  if (!kit.mounted.current) return;
  kit.setTranscribing(e.job);
  if (!e.finished) return;
  kit.setTranscribeError(e.finished.ok ? null : (e.finished.error ?? 'TRANSCRIBE_FAILED'));
  // The row now has a transcript (or does not): both the list and whatever
  // view is showing that session have to look again.
  kit.setTranscribedAt(Date.now());
  void refresh();
}

/** The teardown after a music take that did not hold: best-effort, said when incomplete. */
function warnMusicTeardown(err: unknown): void {
  console.warn('[recorder] music take: the teardown after a start that did not hold was not complete', err);
}

/**
 * Start a music take: the computer's sound alone (doc 249 §6).
 *
 * Main first, as for a conversation: `recorder.start` arms the loopback
 * gate, and the capture's request is refused until it is. No microphone is
 * opened anywhere on this path.
 *
 * 🚨 A refused loopback ends the take at once. There is no other track to
 * record, and a session left open with the gate armed and nothing captured
 * is the state this feature must never sit in.
 */
async function startMusicTake(kit: RecorderKit): Promise<void> {
  const started = await window.mnemo.recorder.start(true, undefined, 'music');
  if (!started.success || !started.data) throw new Error(started.error ?? 'START_FAILED');

  if (!kit.mounted.current) {
    // The widget closed while main was arming the session (see `start`).
    await window.mnemo.recorder.stop().catch((err) => { warnMusicTeardown(err); });
    return;
  }

  const res = await openMusicCapture(kit);

  if ('failure' in res) {
    await window.mnemo.recorder.stop().catch((err) => { warnMusicTeardown(err); });
    if (kit.mounted.current) kit.setMusicFailure(res.failure);
    return;
  }

  if (!kit.mounted.current) {
    // Closed while the loopback request was pending (see `start`).
    await res.capture.stop().catch((err) => { warnMusicTeardown(err); });
    await window.mnemo.recorder.stop().catch((err) => { warnMusicTeardown(err); });
    return;
  }

  kit.captureRef.current = res.capture;
  kit.setActive({ id: started.data.id, startedAt: started.data.startedAt });
  kit.setActiveKind('music');
  kit.setMusicFormat(res.capture.format);
  // Opened is what the handshake proves. Live waits for a chunk.
  kit.setSystemAudioOpened(true);
}

/** Builds the music capture graph; a graph that cannot be built closes main's session first. */
async function openMusicCapture(kit: RecorderKit): Promise<MusicCaptureStart> {
  try {
    return await startMusicCapture({
      onChunk: (pcm, format) => {
        // A chunk arrived: the stream delivers. Same rule as `them`.
        if (kit.mounted.current) kit.setSystemAudioLive(true);
        void sendChunk('mix', pcm, (code) => {
          if (kit.writeFailed.current || !kit.mounted.current) return;
          kit.writeFailed.current = true;
          kit.setError(code);
        }, format);
      },
      onLevel: (rms) => { kit.levelRef.current = { ...kit.levelRef.current, mix: rms }; },
    });
  } catch (err) {
    // The audio graph could not be built. Close the session main just
    // opened: its answer (nothing captured) is expected and not the news.
    await window.mnemo.recorder.stop().catch((err) => { warnMusicTeardown(err); });
    throw err;
  }
}

async function startRecording(kit: RecorderKit, input: StartInputs): Promise<void> {
  const { declared, busy, caps, wantSystemAudio, mode, startMusic } = input;
  if (kit.captureRef.current || busy) return;
  kit.setBusy(true);
  kit.setError(null);
  kit.setSystemAudioFailure(null);
  kit.setSystemAudioOpened(false);
  kit.setSystemAudioLive(false);
  kit.setMusicFailure(null);
  kit.setMusicNothingCaptured(false);
  kit.setMusicFormat(null);
  const askSystemAudio = wantSystemAudio && caps?.systemAudio === true;
  kit.writeFailed.current = false;
  try {
    // 🚨 A meeting card asks for ITS appointment to be recorded: that is a
    // conversation whatever tile is chosen, never a music take.
    if (mode === 'music' && !declared) {
      await startMusic();
      return;
    }
    // The tile follows: when this conversation stops, the window must show
    // the conversations, with the one just recorded among them, and not the
    // list of music takes.
    if (mode === 'music') kit.setModeState('conversation');
    return await startConversation(kit, declared, askSystemAudio);
  } catch (err) {
    kit.setError(err instanceof Error ? err.message : String(err));
    kit.levelRef.current = NO_LEVELS;
    kit.setLevels(NO_LEVELS);
  } finally {
    kit.setBusy(false);
  }
}

/**
 * The appointment on right now, if the Agenda has been read (doc 153 §5):
 * declared at REC so a later move of the appointment never re-attributes
 * this recording. An agenda not read yet links nothing (absent, not guessed).
 */
function meetingFor(declared: RecordingMeetingDTO | undefined): RecordingMeetingDTO | undefined {
  const on = declared ? null : readAgendaState().status === 'ready' ? meetingNow(readAgenda().events, Date.now()) : null;
  return declared
    ?? (on ? { eventId: on.id, title: on.title, ...(on.sourceId ? { sourceId: on.sourceId } : {}) } : undefined);
}

async function startConversation(kit: RecorderKit, declared: RecordingMeetingDTO | undefined, askSystemAudio: boolean): Promise<void> {
  // Main first: `recorder:start` is what arms the loopback gate, and the
  // getDisplayMedia below is refused until it is.
  const meeting = meetingFor(declared);
  const started = await window.mnemo.recorder.start(askSystemAudio, meeting);
  if (!started.success || !started.data) throw new Error(started.error ?? 'START_FAILED');

  if (!kit.mounted.current) {
    // 🚨 The widget closed while main was still arming the session — there
    // is nothing left to show it to, and nobody else will ever call stop()
    // on a session only this closure knows exists.
    await window.mnemo.recorder.stop().catch(() => { /* best-effort teardown */ });
    return;
  }

  const capture = await openDualCapture(kit, askSystemAudio);

  if (!kit.mounted.current) {
    // 🚨 The window closed while the mic/loopback permission prompt was
    // still pending — an OS dialog can sit open for as long as the human
    // takes to answer it. The cleanup effect already ran and found
    // `captureRef.current` null (this promise had not resolved yet), so
    // it stopped nothing: a live microphone and a live loopback tap with
    // no window showing them, and no code path left to release them. Stop
    // this capture NOW instead of assigning it to the ref of a component
    // that is already gone.
    await capture.stop().catch(() => { /* best-effort teardown */ });
    await window.mnemo.recorder.stop().catch(() => { /* best-effort teardown */ });
    return;
  }

  kit.captureRef.current = capture;
  kit.setActive({ id: started.data.id, startedAt: started.data.startedAt });
  kit.setActiveKind('conversation');
  // Opened is what the handshake proves. Live waits for a sample.
  kit.setSystemAudioOpened(capture.systemAudio);
  kit.setSystemAudioFailure(capture.systemAudioFailure ?? null);
}

/** Builds the conversation's capture graph; a microphone that fails closes main's session first. */
async function openDualCapture(kit: RecorderKit, askSystemAudio: boolean): Promise<Awaited<ReturnType<typeof startDualCapture>>> {
  try {
    return await startDualCapture({
      wantSystemAudio: askSystemAudio,
      onChunk: (track, pcm) => {
        // The first sample on `them` is what makes the track real — the
        // same moment main decides to create `them.wav`.
        if (track === 'them' && kit.mounted.current) kit.setSystemAudioLive(true);
        void sendChunk(track, pcm, (code) => {
          // Once per recording: the disk that refused this chunk refuses
          // every chunk after it, and the human needs the news, not sixty
          // copies of it a minute.
          if (kit.writeFailed.current || !kit.mounted.current) return;
          kit.writeFailed.current = true;
          kit.setError(code);
        });
      },
      onLevel: (track, rms) => { kit.levelRef.current = { ...kit.levelRef.current, [track]: rms }; },
    });
  } catch (err) {
    // The microphone itself failed. Close the session main just opened, or
    // it stays in the list as an empty interrupted recording.
    await window.mnemo.recorder.stop();
    throw err;
  }
}

async function stopRecording(kit: RecorderKit, busy: boolean, refresh: () => Promise<void>): Promise<void> {
  if (busy) return;
  kit.setBusy(true);
  try {
    const cap = kit.captureRef.current;
    kit.captureRef.current = null;
    // Graphs down BEFORE the file is finalized, so no chunk can arrive after
    // the header has been patched.
    await cap?.stop();
    const res = await window.mnemo.recorder.stop();
    // 🎭 A music take stopped before any sound arrived is not an error: main
    // kept nothing, and the window says so in its own sentence.
    if (!res.success && res.error === 'NO_SOUND_CAPTURED') kit.setMusicNothingCaptured(true);
    else if (!res.success) kit.setError(res.error ?? 'STOP_FAILED');
    kit.setActive(null);
    kit.setActiveKind(null);
    kit.setMusicFormat(null);
    kit.setSystemAudioLive(false);
    kit.setSystemAudioOpened(false);
    kit.levelRef.current = NO_LEVELS;
    kit.setLevels(NO_LEVELS);
    await refresh();
  } finally {
    kit.setBusy(false);
  }
}

/**
 * Stop the job in flight.
 *
 * Field 2026-10-23: « Arrêter » pressed, the ring kept turning, and the
 * journal held nothing to say whether the press ever left this window. Each
 * press and main's answer are now written to it.
 *
 * 🎭 `stopped: false` is main saying it holds no job: the screen was showing
 * one main had already finished, so it is read again rather than left lying.
 * (`logs.note` and not `console.info`: a renderer console line reaches no
 * journal, doc 31.)
 */
async function cancelTranscription(kit: RecorderKit, refresh: () => Promise<void>): Promise<void> {
  window.mnemo.logs?.note?.('[RECORDER] stop pressed');
  let res: Awaited<ReturnType<typeof window.mnemo.recorder.cancelTranscribe>>;
  try {
    res = await withDeadlineCode(window.mnemo.recorder.cancelTranscribe(), 'CANCEL_TIMEOUT');
  } catch (err) {
    res = { success: false, error: err instanceof Error ? err.message : 'CANCEL_FAILED' };
  }
  window.mnemo.logs?.note?.(`[RECORDER] stop answered: ${res.success ? `stopped=${String(res.data?.stopped)}` : res.error}`);
  if (!kit.mounted.current) return;
  if (!res.success) { kit.setTranscribeError(res.error ?? 'CANCEL_FAILED'); return; }
  if (res.data?.stopped === false) void refresh();
}

/**
 * The two errors a chunk gets during ordinary teardown.
 *
 * A chunk in flight when the file is finalized is not a failure — it is what
 * stopping looks like from the renderer's side, once per stop. Everything
 * ELSE is a write that did not happen: a full disk, a permission, a track
 * main never opened.
 */
const TEARDOWN_ERRORS = new Set(['NOT_RECORDING', 'WAV_CLOSED']);

/**
 * One chunk across the bridge.
 *
 * 🚨 The result is READ. Until it was, nothing on either side of the channel
 * looked at it: main deliberately does not log a chunk failure (one line per
 * second of a stale stream is how a log dies) and the renderer discarded the
 * reply — so an ENOSPC at minute three of a meeting produced a running timer,
 * bouncing level meters, a red REC dot, and not one byte on disk for the next
 * fifty-seven minutes. Nobody was looking.
 *
 * Reported ONCE per recording: the condition that loses a chunk loses every
 * chunk after it, and sixty identical banners a minute is the same silence by
 * other means.
 */
async function sendChunk(
  track: TrackName | 'mix',
  pcm: Int16Array,
  onWriteFailure: (code: string) => void,
  /** A music chunk says its measured format; the speech tracks have one by contract. */
  format?: MusicFormat,
): Promise<void> {
  try {
    // 🪤 Not `pcm.buffer as ArrayBuffer`. The cast hid two things: `.buffer`
    // is `ArrayBufferLike` and may be a `SharedArrayBuffer`, and it ignores
    // the view's `byteOffset`/`byteLength` — so a view into a larger buffer
    // would write MORE than this chunk into the track's wav, and a recording
    // that is wrong by construction sounds exactly like one that is right.
    // `floatToInt16` returns a tight array today; this makes that irrelevant
    // rather than true-for-now, and the type follows instead of being asserted.
    // The format only when there is one: a speech chunk is sent exactly as before.
    const buffer = new Int16Array(pcm).buffer;
    const res = await (format
      ? window.mnemo.recorder.chunk(track, buffer, format)
      : window.mnemo.recorder.chunk(track, buffer));
    if (res?.success === false) {
      const code = res.error ?? 'CHUNK_FAILED';
      if (!TEARDOWN_ERRORS.has(code)) onWriteFailure(code);
    }
  } catch (err) {
    // The channel itself is gone, which only happens while the window is being
    // torn down — the capture is going with it. Logged so that assumption
    // stays checkable if it is ever wrong (rule 7).
    console.warn('[recorder] chunk channel threw', track, err);
  }
}
