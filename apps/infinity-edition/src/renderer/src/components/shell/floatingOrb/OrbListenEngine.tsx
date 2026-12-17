// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbListenEngine — the orb's continuous listen (doc 31 §14), mounted on the
 * board whatever window or desktop is shown, while the listen is asked for (the
 * board reads orbListenStore). Renders nothing; unmounted, it closes the microphone.
 *
 * It follows orbListenStore: asked for, it opens a NEW note in the Notes app's
 * folder, shows it in a read-only window, then listens one sentence at a time
 * and adds each one, with its time, until the listen is turned off.
 *
 * - One sentence at a time through the orb's own listen (useConversationListen):
 *   same engine, same microphone door, same end-of-sentence rule, each
 *   sentence read whole by the final pass. A single stream for an hour would
 *   not work: the sidecar keeps the last 120 s for its final pass and serves
 *   that pass in place of the stitched text, so everything before would be lost.
 * - 7 s without a word ends a listen with `no-speech`: the next one starts at
 *   once, silently. Any other refusal stops the listen and says why.
 * - ⛔ Never on the cloud: a room listened to without end is not sent to a
 *   provider sentence by sentence, nor billed that way. A local engine or nothing.
 * - One writer: only this engine writes the note, and before each write it
 *   checks the file is still what it last wrote. Edited elsewhere (the Notes
 *   app opened on it), the listen stops rather than write over the change.
 * - One microphone: a conversation that opens (the orb pressed, the
 *   full-screen assistant), the title bar's cut, or a dictation taking the
 *   sidecar's one stream ends it.
 * - New vectorisations are held while it listens (useEmbedPause), and the orb
 *   says so on main's word (doc 31 §14.6).
 * - ⚠️ The sentence in flight when the listen is turned off is not kept: stop
 *   means the microphone closes now.
 *
 * @module shell/floatingOrb/OrbListenEngine
 */
import { useCallback, useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import {
  PREVIEW_NOTE_EVENT, NOTE_WRITTEN_EVENT, NOTE_TITLE_ANSWER_EVENT, NOTE_TITLE_OFFER_EVENT, NOTE_TITLE_PROPOSAL_EVENT, sameNotePath,
  type NoteTitleAnswer, type NoteTitleOffer, type NoteTitleProposal,
} from '../../../lib/noteDeepLink';
import { MICS_CUT_EVENT, openMics, subscribeMics } from '../../widgets/chat/micDevice';
import { useEmbedPause } from '../../neural/useEmbedPause';
import { useConversationListen, resolveEngine, type ListenError } from '../voice/useConversationListen';
import { noteFileName, notesRoot } from '../../canvas/builtinApps/notesAgentHandlers';
import { failOrbListen, journalOrbListen, orbListenState, reportOrbListen, stopOrbListen, useOrbListen, type OrbListenSource } from './orbListenStore';
import {
  LISTEN_SENTENCE_CEILING_MS, cloudProviderLabel, freeListenNotePath, listenNoteBody, listenNoteLine, listenNoteStamp, listenTitlePrompt, readyForTitle, titleSourceText,
} from './orbListenNote';
import { cleanProposedTitle } from '../../../lib/noteTitle';
import { ROOM_LISTENER } from '../../../lib/userVoice';

/**
 * The microphone door of a dictation (pcmCapture's default label): it opens a
 * stream of the sidecar's own, the one this listen speaks into.
 */
const DICTATION_MIC = 'dictation';

/** The free-name probe's answer for a file that is not there (dialog:readFile). */
const NO_SUCH_FILE = 'File does not exist';

type Heard =
  | { kind: 'text'; text: string }
  | { kind: 'error'; error: ListenError }
  | { kind: 'lost' }
  | { kind: 'stopped' };

export interface OrbListenEngineProps {
  /** A conversation is open on this board (the full-screen assistant, the called orb). */
  talking: boolean;
}

/** The continuous listen's loop; nothing on screen. */
export default function OrbListenEngine({ talking }: OrbListenEngineProps) {
  const { t, lang } = useI18n();
  // Named in main's journal: « [STT] stream start … by=orb-listen » (doc 31 §12.11).
  const listen = useConversationListen(ROOM_LISTENER);
  const { phase, source } = useOrbListen();
  // Read inside the loop, which outlives renders.
  const listenRef = useRef(listen);
  listenRef.current = listen;
  const tRef = useRef(t);
  tRef.current = t;
  const langRef = useRef(lang);
  langRef.current = lang;
  /** Bumped by every stop: a loop of an older value stands down at its next step. */
  const genRef = useRef(0);
  const runningRef = useRef(false);
  /** Settles the sentence being listened to (a stop must not leave the loop waiting). */
  const settleRef = useRef<((heard: Heard) => void) | null>(null);

  const halt = useCallback(() => haltListen({ genRef, runningRef, settleRef, listenRef }), []);

  const listenOnce = useCallback((): Promise<Heard> => listenOnceWith({ settleRef, listenRef, langRef }), []);

  /** The note this listen writes, once it exists: only this engine writes it. */
  const noteRef = useRef<{ gen: number; path: string; title: string; lines: string[]; written: string } | null>(null);
  /** One write at a time: a sentence and a change of source never cross. */
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  /** A title was asked for this listen already (once per listen, doc 31 §14.8). */
  const titleAskedRef = useRef(false);

  const headOf = useCallback((title: string) => noteHead(title, tRef), []);

  /**
   * Writes the note again with `line` added (or none: a change of source),
   * after checking the file is still what this engine last wrote.
   */
  const persist = useCallback(
    (gen: number, line: string | null): Promise<void> => persistLine(gen, line, { chainRef, noteRef, genRef, halt, headOf }),
    [halt, headOf],
  );

  /**
   * [DOC-31 §14.8, §14.13] A title for the note, proposed to the person in its
   * reader (NoteTitleProposal), never applied by itself.
   *
   * - A local model ALREADY loaded titles it (loading one for a title would take
   *   the GPU from the transcription).
   * - Otherwise (none loaded, or nothing usable from it) the reader ASKS the
   *   person, naming where the paragraph would go (Tony, 2026-10-16: « demande
   *   d'autorisation et donner options donner un titre manuellement »). ⛔ This
   *   engine never sends it to the cloud: the reader does, on a yes, and always
   *   offers to type the title instead.
   */
  const proposeTitle = useCallback((path: string, lines: readonly string[]) => proposeListenTitle(path, lines, tRef), []);

  const run = useCallback(
    (gen: number) => runListen(gen, { genRef, tRef, noteRef, titleAskedRef, halt, listenOnce, persist, headOf, proposeTitle }),
    [halt, listenOnce, persist, headOf, proposeTitle],
  );

  // [DOC-31 §14.8] The person kept or changed the proposed title: this engine
  // still writes the note, so it applies it (one writer) and says it did.
  useEffect(() => followTitleAnswer({ noteRef, runningRef, genRef }, persist), [persist]);

  // [DOC-31 §14.7] Another source picked during the listen: the note says it at once.
  useEffect(() => { rewriteOnSource({ noteRef, runningRef, genRef }, persist); }, [source, persist]);

  // Start and stop with the store.
  useEffect(() => { followPhase(phase, { runningRef, genRef }, run, halt); }, [phase, run, halt]);

  // The microphone is live: the icon says « à l'écoute », not « ça démarre ».
  useEffect(() => { if (listen.listening) reportOrbListen({ live: true }); }, [listen.listening]);

  // [DOC-31 §14.6] No new vectorisation while it listens (measured on the night
  // of 2026-10-16: a DocWatch batch took the final transcription from ~0.6 s to
  // 4.1 s). The arcade's lease: renewed every 30 s, let go at the stop and on
  // unmount, let go by main on its own 90 s after a window that died. Parked
  // embeddings wait and go on afterwards (the listen's own note among them).
  const holding = phase === 'starting' || phase === 'listening';
  useEmbedPause(holding, 'orb-listen');
  // Said under the orb on MAIN's word that new vectorisations are held, never on the request.
  // 🎭 Only a pause the listen's lease explains: with the person's own hold on
  // (Settings, 30 min, until restart), « it resumes when you stop » is false.
  useEffect(() => followEmbedState(holding), [holding]);

  // A conversation that opens takes the microphone (its rising edge only:
  // the icon's own press ends a conversation and starts the listen together).
  const wasTalking = useRef(talking);
  useEffect(() => {
    if (talking && !wasTalking.current) stopOrbListen('conversation');
    wasTalking.current = talking;
  }, [talking]);

  // The title bar's cut, and a dictation taking the sidecar's stream.
  useEffect(() => followMics(), []);

  // Leaving the board closes the microphone, and a listen still asked for is
  // said stopped: the icon must not stay on « à l'écoute » over a dead engine.
  // [DOC-31 §14.14] main.tsx renders under <React.StrictMode>: in development
  // React runs this cleanup and mounts the effect again in the same commit, and
  // the board mounts this engine only once a listen is asked for, so a verdict
  // taken here killed every listen the instant it started (main's journal of
  // 2026-10-16: 8 « lost after 0 sentence(s) », no stream ever opened). The
  // verdict waits a microtask: a remount re-arms `mountedRef` before it runs,
  // only a real unmount finds it down. A real unmount always stops this loop,
  // but says « lost » only of the listen it still carried: a listen asked for
  // in the meantime (the store changed) belongs to the next engine.
  const mountedRef = useRef(false);
  useEffect(() => armUnmountVerdict(mountedRef, halt), [halt]);

  return null;
}

type Box<V> = { current: V };
type T = ReturnType<typeof useI18n>['t'];
type Listen = ReturnType<typeof useConversationListen>;
type Engine = Awaited<ReturnType<typeof resolveEngine>>;
type Settle = (heard: Heard) => void;
type OrbListenPhase = ReturnType<typeof orbListenState>['phase'];
/** The note this listen writes, once it exists: only this engine writes it. */
type ListenNote = { gen: number; path: string; title: string; lines: string[]; written: string };
type NoteHead = { title: string; source: OrbListenSource | null; sourceLine: string | undefined };
type Persist = (gen: number, line: string | null) => Promise<void>;

/** The refs a note's handlers read. */
interface NoteRefs {
  noteRef: Box<ListenNote | null>;
  runningRef: Box<boolean>;
  genRef: Box<number>;
}

/** What a write of the note needs. */
interface PersistDeps {
  chainRef: Box<Promise<void>>;
  noteRef: Box<ListenNote | null>;
  genRef: Box<number>;
  halt: () => void;
  headOf: (title: string) => NoteHead;
}

/** What the loop needs. */
interface RunDeps {
  genRef: Box<number>;
  tRef: Box<T>;
  noteRef: Box<ListenNote | null>;
  titleAskedRef: Box<boolean>;
  halt: () => void;
  listenOnce: () => Promise<Heard>;
  persist: Persist;
  headOf: (title: string) => NoteHead;
  proposeTitle: (path: string, lines: readonly string[]) => Promise<void>;
}

/** Stops the loop: a newer generation, the sentence settled as stopped, the microphone closed. */
function haltListen(d: { genRef: Box<number>; runningRef: Box<boolean>; settleRef: Box<Settle | null>; listenRef: Box<Listen> }): void {
  const { genRef, runningRef, settleRef, listenRef } = d;
  genRef.current++;
  runningRef.current = false;
  settleRef.current?.({ kind: 'stopped' });
  listenRef.current.stop();
}

/** Listens to one sentence; a stop, a refusal or the ceiling settles it. */
function listenOnceWith(d: { settleRef: Box<Settle | null>; listenRef: Box<Listen>; langRef: Box<string> }): Promise<Heard> {
  const { settleRef, listenRef, langRef } = d;
  return new Promise<Heard>(resolve => {
    let settled = false;
    const settle = (heard: Heard) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (settleRef.current === settle) settleRef.current = null;
      resolve(heard);
    };
    const timer = window.setTimeout(() => settle({ kind: 'lost' }), LISTEN_SENTENCE_CEILING_MS);
    settleRef.current = settle;
    listenRef.current.start(
      langRef.current,
      (text) => settle({ kind: 'text', text }),
      (error) => settle({ kind: 'error', error }),
    ).catch((err: unknown) => settle({ kind: 'error', error: err instanceof Error ? err.message : String(err) }));
  });
}

/** The head of the note: its title, and the source asked for. */
function noteHead(title: string, tRef: Box<T>): NoteHead {
  const source = orbListenState().source;
  return { title, source, sourceLine: source ? tRef.current('voice.listenSource.sourceLine', { name: source.name }) : undefined };
}

/** Writes the note again with `line` added (or none), after checking the file is still what this engine wrote. */
function persistLine(gen: number, line: string | null, d: PersistDeps): Promise<void> {
  const { chainRef, noteRef, genRef, halt, headOf } = d;
  const step = chainRef.current.then(async () => {
    const note = noteRef.current;
    if (!note || note.gen !== gen || gen !== genRef.current) return;
    const now = await withIpcTimeout(window.mnemo.dialog.readFile(note.path), 'dialog.readFile')
      .catch((err: unknown) => ({ success: false, content: undefined, error: err instanceof Error ? err.message : String(err) }));
    if (gen !== genRef.current) return;
    if (!now.success || typeof now.content !== 'string') { failOrbListen({ key: 'writeFailed', params: { why: now.error ?? 'unreadable' } }); halt(); return; }
    // Still the file this listen wrote? A change from elsewhere is never written over.
    if (now.content !== note.written) { failOrbListen({ key: 'editedElsewhere' }); halt(); return; }
    const lines = line ? [...note.lines, line] : note.lines;
    const body = listenNoteBody(headOf(note.title), lines);
    if (body === note.written) return;
    const res = await withIpcTimeout(window.mnemo.dialog.writeFile(note.path, body), 'dialog.writeFile')
      .catch((err: unknown) => ({ success: false, error: err instanceof Error ? err.message : String(err) }));
    if (gen !== genRef.current) return;
    if (!res.success) { failOrbListen({ key: 'writeFailed', params: { why: res.error ?? 'unknown' } }); halt(); return; }
    note.lines = lines;
    note.written = body;
    if (line) reportOrbListen({ lines: lines.length });
    window.dispatchEvent(new CustomEvent(NOTE_WRITTEN_EVENT, { detail: { path: note.path } }));
  });
  chainRef.current = step.catch((err: unknown) => console.warn('[orb-listen] a write failed outside its own checks:', err instanceof Error ? err.message : err));
  return step;
}

/** [DOC-31 §14.8, §14.13] A title for the note, proposed to the person in its reader, never applied by itself. */
async function proposeListenTitle(path: string, lines: readonly string[], tRef: Box<T>): Promise<void> {
  const request = listenTitlePrompt(titleSourceText(lines));
  const offer = async (why: string) => {
    const provider = await cloudProviderLabel(tRef.current);
    journalOrbListen(`title: ${why}, the person is asked (${provider ? `cloud: ${provider}` : 'no cloud set up, manual title only'})`);
    window.dispatchEvent(new CustomEvent<NoteTitleOffer>(NOTE_TITLE_OFFER_EVENT, { detail: { path, provider, request } }));
  };
  try {
    const status = await withIpcTimeout(window.mnemo.model.getStatus(), 'model.getStatus') as { localEngineLoaded?: boolean } | null;
    if (status?.localEngineLoaded !== true) { await offer('no local model loaded'); return; }
    const res = await withIpcTimeout(window.mnemo.model.infer({
      ...request, stream: false, disableRAG: true, disableImageRecall: true,
      forceMode: 'local', temperature: 0.3, maxTokens: 32,
    }) as Promise<{ success?: boolean; text?: string; error?: string } | undefined>, 'model.infer');
    if (!res || res.success === false || typeof res.text !== 'string') { await offer(`the local model did not answer (${res?.error ?? 'no text'})`); return; }
    const title = cleanProposedTitle(res.text);
    if (!title) { await offer('the local model gave nothing usable'); return; }
    journalOrbListen('title proposed (shown by the reader of the note, when one is open)');
    window.dispatchEvent(new CustomEvent<NoteTitleProposal>(NOTE_TITLE_PROPOSAL_EVENT, { detail: { path, title } }));
  } catch (err) {
    await offer(err instanceof Error ? err.message : String(err)).catch((e: unknown) => journalOrbListen(`title: ${e instanceof Error ? e.message : String(e)}`));
  }
}

/** The listen's loop: the note made, then one sentence at a time until it is stopped. */
async function runListen(gen: number, d: RunDeps): Promise<void> {
  const { genRef, tRef, noteRef, titleAskedRef, halt, listenOnce, persist, headOf, proposeTitle } = d;
  const alive = () => gen === genRef.current;
  try {
    const engine = await withIpcTimeout(resolveEngine(), 'orb.listen.engine');
    if (!alive()) return;
    if (refusedEngine(engine)) return;
    const root = await notesRoot();
    if (!alive()) return;
    if (!root) { failOrbListen({ key: 'noNotesFolder' }); return; }

    // The folder exists only once Notes has been opened (its explorer makes
    // it) and writeFile makes no folder: made here, said when it cannot be.
    const made = await withIpcTimeout(window.mnemo.dialog.mkdir(root), 'dialog.mkdir')
      .catch(failedCall);
    if (!alive()) return;
    if (!made.success) { failOrbListen({ key: 'writeFailed', params: { why: made.error ?? 'no notes folder' } }); return; }

    const title = tRef.current('voice.listenNote.title', { stamp: listenNoteStamp(new Date()) });
    // 🎭 Free only when main SAYS there is no such file: a probe that times out
    // or is refused is an unknown, read as taken, never as room to write over.
    const path = await freeListenNotePath(root, noteFileName(title), probeTaken);
    if (!alive()) return;
    const first = listenNoteBody(headOf(title), []);
    const res = await withIpcTimeout(window.mnemo.dialog.writeFile(path, first), 'dialog.writeFile')
      .catch(failedCall);
    if (!alive()) return;
    if (!res.success) { failOrbListen({ key: 'writeFailed', params: { why: res.error ?? 'unknown' } }); return; }
    noteRef.current = { gen, path, title, lines: [], written: first };
    titleAskedRef.current = false;
    reportOrbListen({ notePath: path, lines: 0 });
    window.dispatchEvent(new CustomEvent(PREVIEW_NOTE_EVENT, { detail: { path, title } }));

    while (alive()) {
      // ⛔ Never on the cloud, asked again before EVERY sentence: the listen
      // resolves its engine per sentence, and a local engine that falls (or
      // « local » unticked in Settings › Voice) would hand the next one to the cloud.
      const engineNow = await withIpcTimeout(resolveEngine(), 'orb.listen.engine')
        .catch((err: unknown) => { journalOrbListen(`engine unreadable before a sentence: ${messageOf(err)}`); return undefined; });
      if (!alive()) return;
      if (refusedBeforeSentence(engineNow)) { halt(); return; }
      const heard = await listenOnce();
      if (!alive() || heard.kind === 'stopped') return;
      if (heard.kind === 'lost') { failOrbListen({ key: 'lost' }); halt(); return; }
      if (heard.kind === 'error') {
        if (heard.error === 'no-speech') continue;
        endOnHeardError(heard.error);
        halt();
        return;
      }
      const text = heard.text.trim();
      if (!text) continue;
      await persist(gen, listenNoteLine(new Date(), text));
      const written = noteRef.current;
      if (titleDue(titleAskedRef.current, written, gen)) {
        titleAskedRef.current = true;
        void proposeTitle(written.path, written.lines);
      }
    }
  } catch (err) {
    if (!alive()) return;
    failOrbListen({ key: 'failed', params: { why: messageOf(err) } });
    halt();
  }
}

/** ⛔ The engine read before the note: none, or only the cloud, refuses the listen. */
function refusedEngine(engine: Engine): boolean {
  if (!engine) { failOrbListen({ key: 'noEngine' }); return true; }
  if (engine === 'cloud') { failOrbListen({ key: 'cloudOnly' }); return true; }
  return false;
}

/** 🎭 A name is free only when main SAYS there is no such file: an unsure probe reads as taken. */
async function probeTaken(p: string): Promise<boolean> {
  const res = await withIpcTimeout(window.mnemo.dialog.readFile(p), 'dialog.readFile')
    .catch(failedCall);
  if (res.success) return true;
  if (res.error === NO_SUCH_FILE) return false;
  journalOrbListen(`name probe unsure for ${p} (${res.error ?? 'no answer'}), the next name is tried`);
  return true;
}

/** ⛔ The engine asked again before a sentence: the cloud, none, or unreadable ends the listen. */
function refusedBeforeSentence(engineNow: Engine | undefined): boolean {
  if (engineNow === 'cloud') { failOrbListen({ key: 'cloudOnly' }); return true; }
  if (engineNow === null) { failOrbListen({ key: 'noEngine' }); return true; }
  if (engineNow === undefined) { failOrbListen({ key: 'failed', params: { why: 'engine unreadable' } }); return true; }
  return false;
}

/** A refusal heard (not silence): a stream taken by another window stops it without an error; anything else is said. */
function endOnHeardError(error: ListenError): void {
  // STREAM_TAKEN_OVER (doc 31 §12.11): main keeps ONE live stream, and
  // another window took it (the floating orb, talking). [§14.14] One
  // microphone across windows ends the listen as a conversation here
  // does, without an error (Tony, 2026-10-16: « arrêt sans erreur »).
  if (String(error).includes('STREAM_TAKEN_OVER')) {
    stopOrbListen('otherWindow');
    return;
  }
  failOrbListen(error === 'mic-denied' ? { key: 'micDenied' }
    : error === 'no-engine' ? { key: 'noEngine' }
    : { key: 'failed', params: { why: String(error) } });
}

/** A title is asked once per listen, once the note holds enough to name it. */
function titleDue(asked: boolean, written: ListenNote | null, gen: number): written is ListenNote {
  return !asked && !!written && written.gen === gen && readyForTitle(written.lines);
}

/** [DOC-31 §14.8] The person kept or changed the proposed title: this engine still writes the note, so it applies it. */
function followTitleAnswer(d: NoteRefs, persist: Persist): () => void {
  const { noteRef, runningRef, genRef } = d;
  const on = (e: Event) => {
    const d = (e as CustomEvent<NoteTitleAnswer>).detail;
    const note = noteRef.current;
    if (!d || !note || !runningRef.current || note.gen !== genRef.current) return;
    if (!sameNotePath(d.path, note.path)) return;
    d.handled = true;
    note.title = d.title;
    void persist(note.gen, null);
  };
  window.addEventListener(NOTE_TITLE_ANSWER_EVENT, on);
  return () => window.removeEventListener(NOTE_TITLE_ANSWER_EVENT, on);
}

/** [DOC-31 §14.7] Another source picked during the listen: the note says it at once. */
function rewriteOnSource(d: NoteRefs, persist: Persist): void {
  const { noteRef, runningRef, genRef } = d;
  const note = noteRef.current;
  if (note && note.gen === genRef.current && runningRef.current) void persist(note.gen, null);
}

/** Starts and stops the loop with the store. */
function followPhase(phase: OrbListenPhase, d: { runningRef: Box<boolean>; genRef: Box<number> }, run: (gen: number) => Promise<void>, halt: () => void): void {
  const { runningRef, genRef } = d;
  const wanted = phase === 'starting' || phase === 'listening';
  if (wanted && !runningRef.current) {
    runningRef.current = true;
    const gen = ++genRef.current;
    void run(gen).finally(() => { if (gen === genRef.current) runningRef.current = false; });
  } else if (!wanted && runningRef.current) {
    halt();
  }
}

/** [DOC-31 §14.6] Said under the orb on MAIN's word that new vectorisations are held, and only for the listen's lease. */
function followEmbedState(holding: boolean): (() => void) | undefined {
  if (!holding) return;
  const model = window.mnemo?.model;
  let alive = true;
  const leaseOnly = (s: { paused: boolean; hold?: unknown }) => s.paused && !s.hold;
  const off = model?.onEmbedState?.((s) => { if (alive) reportOrbListen({ backgroundPaused: leaseOnly(s) }); });
  Promise.resolve().then(() => model?.embedState?.()).then((r) => {
    if (alive && r?.success) reportOrbListen({ backgroundPaused: leaseOnly(r.data) });
  }).catch((err: unknown) => console.warn('[orb-listen] could not read whether vectorisation is held:', err instanceof Error ? err.message : err));
  return () => { alive = false; if (typeof off === 'function') off(); };
}

/** The title bar's cut, and a dictation taking the sidecar's stream. */
function followMics(): () => void {
  const onCut = () => stopOrbListen('micCut');
  window.addEventListener(MICS_CUT_EVENT, onCut);
  const offMics = subscribeMics(() => {
    const { phase: now } = orbListenState();
    if ((now === 'starting' || now === 'listening') && openMics().some(m => m.label === DICTATION_MIC)) {
      failOrbListen({ key: 'dictation' });
    }
  });
  return () => { window.removeEventListener(MICS_CUT_EVENT, onCut); offMics(); };
}

/** [DOC-31 §14.14] A real unmount (not StrictMode's remount) stops the loop and says « lost » of the listen it carried. */
function armUnmountVerdict(mountedRef: Box<boolean>, halt: () => void): () => void {
  mountedRef.current = true;
  return () => {
    mountedRef.current = false;
    const carried = orbListenState();
    queueMicrotask(() => {
      if (mountedRef.current) return;
      halt();
      if (orbListenState() === carried) failOrbListen({ key: 'lost' });
    });
  };
}

/** The message of what was thrown. */
function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** A bridge call that threw, read as a refusal with its message. */
function failedCall(err: unknown): { success: boolean; error: string } {
  return { success: false, error: messageOf(err) };
}
