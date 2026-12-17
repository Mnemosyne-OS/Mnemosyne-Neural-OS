// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQuickStudio — the far view's state, kept in the widget (doc 92 §32).
 *
 * The words, the picked models and the running batch outlive the far view:
 * stepping closer unmounts it, and coming back must find the same sentence,
 * the same picks, and the pictures still forming. So all of it lives here, one
 * call from ImageStudioWidget, and the far view only draws it.
 *
 * @module studio/useQuickStudio
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { withCeiling } from './callCeiling';
import { improveImagePrompt, ComposeError } from './promptComposer';
import {
  batchRow, modelKey, orderPicks, parsePicks, quickModelsOf,
  QUICK_PICKS_KEY, type QuickJob, type QuickModel, type QuickRouteRow,
} from './quickBatch';
import { useQuickBatch, type QuickBatch, type QuickDoors, type QuickReply } from './useQuickBatch';
import { makeBoard, newBoardId, placeChild, type Artboard } from './studioBoardStore';
import { STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT } from './callCeiling';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';

/** The rewrite's answer, however slow the model is (same ceiling as the near view's, doc 92 §24). */
const ASSIST_CEILING_MS = 90_000;

export interface UseQuickStudioOptions {
  routes: readonly QuickRouteRow[] | null;
  /** The model the near view points at: picked by default when nothing else is. */
  fallback: { route: string; modelId: string };
  aspect: string;
  /** The planes as they are now: where a picture's file is read from. */
  boards: readonly Artboard[];
  setBoards: Dispatch<SetStateAction<Artboard[]>>;
  land: (boardId: string, res: QuickReply | null) => Promise<boolean | void>;
  patch: (id: string, next: Partial<Artboard>) => void;
  /** The board point under the eye, for a batch on an empty board. */
  eye: () => { x: number; y: number };
  errorText: (code: string) => string;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Tests hand fakes; the app uses the bridge. */
  doors?: QuickDoors;
  /** Deletes a staged picture from the disk (`theia:generationDiscard`). Tests hand a fake. */
  discardFile?: (path: string) => Promise<{ success: boolean; error?: string }>;
  /**
   * Takes planes off the board through the studio's layers, as one undoable
   * step. `keepFiles` leaves their files on disk (« Remove from board » up
   * close is the same call).
   */
  removePlanes: (ids: string[], keepFiles: boolean) => void;
  /** Strikes a plane from every undo step: deleted for good, no Ctrl+Z brings it back. */
  purgeHistory: (boardId: string) => void;
  /** Whether another plane, on this plan or another, still shows this file. */
  pathShared: (path: string, exceptBoardId: string) => boolean;
  infer?: (req: unknown) => Promise<unknown>;
}

/**
 * Why the last rewrite failed: the sentence, already phrased, and, when buying
 * Mnemosyne credit is what fixes it, why (read from the raw `errorCode`, never
 * from the sentence). The composer draws the packs under the sentence then.
 */
export interface AssistFailure {
  text: string;
  credit: CreditRefusal | null;
}

export interface QuickStudio {
  models: QuickModel[];
  picks: string[];
  setPicks: (next: string[]) => void;
  ordered: QuickModel[];
  prompt: string;
  setPrompt: (text: string) => void;
  ownWords: string | null;
  restoreWords: () => void;
  assist: () => Promise<void>;
  assisting: boolean;
  assistError: AssistFailure | null;
  generate: () => number;
  batch: QuickBatch;
  /**
   * Takes a finished picture off the far view AND off the board (doc 92 §33).
   * `plan` leaves its file in the staging folder; `disk` deletes the file too.
   * A failed one has no file, so both read the same. Resolves to an error code
   * when the file could not be deleted (nothing is removed then), else null.
   */
  removePicture: (jobId: string, how: 'plan' | 'disk') => Promise<string | null>;
  /** Whether a finished picture's file is also shown by another plane: then it is not erased. */
  fileShared: (boardId: string) => boolean;
  /**
   * Where a picture was kept: the vault's name, '' when kept somewhere the
   * studio did not hear the name of (saved from the near view), null when not.
   */
  keptIn: (boardId: string) => string | null;
}

/** The stable setters the rewrite step writes (made once per mount). */
interface AssistSetters {
  setAssisting: Dispatch<SetStateAction<boolean>>;
  setAssistError: Dispatch<SetStateAction<AssistFailure | null>>;
  setOwnWords: Dispatch<SetStateAction<string | null>>;
  setPromptState: Dispatch<SetStateAction<string>>;
}

/** A path's file name, either separator. */
const leafOf = (p: string): string => p.split(/[\\/]/).pop() ?? p;

/**
 * The far view's state: the words, the picked models and the running batch.
 * It lives in the widget because the far view unmounts when the window steps closer.
 * Coming back finds the same words and picks, and the batch still running.
 */
export function useQuickStudio(o: UseQuickStudioOptions): QuickStudio {
  const models = useMemo(() => quickModelsOf(o.routes), [o.routes]);
  /** null = never chosen here: the near view's model stands in. [] = chosen nothing. */
  const [stored, setStored] = useState<string[] | null>(readStoredPicks);
  useEffect(() => saveStoredPicks(stored), [stored]);

  /**
   * What is picked NOW: the remembered picks still offered, or, when none of
   * them is, the model the near view points at. Never "every model": each
   * pick is a picture, and often a bill.
   */
  const picks = useMemo(() => picksNow(stored, models, o.fallback.route, o.fallback.modelId), [stored, models, o.fallback.route, o.fallback.modelId]);
  const ordered = useMemo(() => orderPicks(picks, models), [picks, models]);

  const [prompt, setPromptState] = useState('');
  const [ownWords, setOwnWords] = useState<string | null>(null);
  const [assisting, setAssisting] = useState(false);
  const [assistError, setAssistError] = useState<AssistFailure | null>(null);
  const [setters] = useState<AssistSetters>(() => ({ setAssisting, setAssistError, setOwnWords, setPromptState }));

  const setPrompt = useCallback((text: string) => {
    setPromptState(text);
    setAssistError(null);
  }, []);

  const optsRef = useRef(o);
  optsRef.current = o;

  const addPlanes = useCallback((jobs: readonly QuickJob[]) => {
    const now = Date.now();
    optsRef.current.setBoards(prev => withNewPlanes(prev, jobs, now, optsRef));
  }, []);
  const dropPlane = useCallback((boardId: string) => {
    optsRef.current.setBoards(prev => prev.filter(b => b.id !== boardId));
  }, []);
  const resetPlane = useCallback((boardId: string) => {
    optsRef.current.patch(boardId, { status: 'pending', error: null, at: Date.now() });
  }, []);
  const land = useCallback((boardId: string, res: QuickReply | null) => optsRef.current.land(boardId, res), []);

  const batch = useQuickBatch({
    addPlanes, land, dropPlane, resetPlane, newId: newBoardId,
    ...(o.doors ? { doors: o.doors } : {}),
  });

  /**
   * Rewrites the words for drawing, memory OFF (doc 92 §24): only visual craft
   * is added, never a fact. The rewrite takes the field's place, and the typed
   * words stay one click away; nothing is drawn until Generate is pressed on
   * text that is on screen.
   */
  const assist = useCallback(() => (
    improveWords(optsRef, setters, prompt, assisting, ordered)
  ), [prompt, assisting, ordered, setters]);

  const restoreWords = useCallback(() => {
    if (ownWords === null) return;
    setPromptState(ownWords);
    setOwnWords(null);
  }, [ownWords]);

  /** One press: one picture per picked model. The words stay, for the next try. */
  const { start } = batch;
  const generate = useCallback((): number => {
    const n = start(prompt, optsRef.current.aspect, ordered);
    if (n > 0) setOwnWords(null);
    return n;
  }, [start, prompt, ordered]);

  // Read at the moment of a removal: the path lands on the plane between renders.
  const boardsRef = useRef(o.boards);
  boardsRef.current = o.boards;

  /**
   * Pictures kept from the far view, by plane, with the vault they went to.
   *
   * « Keep » hands the bytes to the capture's vault picker, which answers
   * nobody: the person may still cancel there. What it does announce, once
   * the bytes are IN a vault, is `mnemo:capture-pending` with the names it
   * sent; a plane whose file carries one of them is kept, and only then.
   */
  const [kept, setKept] = useState<Record<string, string>>({});
  useEffect(() => listenForKept(boardsRef, setKept), []);
  const keptIn = useCallback((boardId: string): string | null => {
    if (boardId in kept) return kept[boardId] ?? '';
    return boardsRef.current.find(b => b.id === boardId)?.savedTo ? '' : null;
  }, [kept]);

  const { dismiss, jobs } = batch;
  const fileShared = useCallback((boardId: string): boolean => {
    const path = boardsRef.current.find(b => b.id === boardId)?.path;
    return !!path && optsRef.current.pathShared(path, boardId);
  }, []);

  const removePicture = useCallback((jobId: string, how: 'plan' | 'disk'): Promise<string | null> => (
    removeFinishedPicture(optsRef, boardsRef, jobs, dismiss, jobId, how)
  ), [jobs, dismiss]);

  return {
    removePicture, keptIn, fileShared,
    models, picks, setPicks: setStored, ordered,
    prompt, setPrompt, ownWords, restoreWords,
    assist, assisting, assistError,
    generate, batch,
  };
}

// ── Steps of the far view ────────────────────────────────────────────────────

/** The picks remembered on this machine; null when never chosen here or unreadable. */
function readStoredPicks(): string[] | null {
  try {
    const raw = window.localStorage.getItem(QUICK_PICKS_KEY);
    return raw === null ? null : parsePicks(raw);
  } catch (err) {
    console.warn('[STUDIO] quick picks unreadable:', err);
    return null;
  }
}

/** Remembers the picks, once chosen here. */
function saveStoredPicks(stored: string[] | null): void {
  if (stored === null) return;
  try {
    window.localStorage.setItem(QUICK_PICKS_KEY, JSON.stringify(stored));
  } catch (err) {
    // Picks that are not remembered cost one click next time, never a picture.
    console.warn('[STUDIO] quick picks could not be saved:', err);
  }
}

/** `picks`: the remembered picks still offered, else the near view's model. */
function picksNow(stored: string[] | null, models: QuickModel[], route: string, modelId: string): string[] {
  const offered = new Set(models.map(m => m.key));
  if (stored !== null) {
    const kept = stored.filter(k => offered.has(k));
    // Emptied by hand stays empty; emptied because those models left falls back.
    if (kept.length > 0 || stored.length === 0) return kept;
  }
  const fb = modelKey(route, modelId);
  return offered.has(fb) ? [fb] : [];
}

/** `addPlanes`' updater: one plane per job, beside its parent or in a row below all. */
function withNewPlanes(prev: Artboard[], jobs: readonly QuickJob[], now: number, optsRef: MutableRefObject<UseQuickStudioOptions>): Artboard[] {
  // A picture drawn again goes beside the one it came from, the way the
  // near view places a variation; a new batch goes in a row below all.
  // 🚨 A parent removed up close in the meantime is no parent: that job
  // takes the row too, or it would land at the origin, over whatever is there.
  const fresh = jobs.filter(j => !j.parentId || !prev.some(b => b.id === j.parentId));
  const spots = batchRow(prev, fresh.length, optsRef.current.eye());
  const out = [...prev];
  for (const j of jobs) {
    const parent = j.parentId ? out.find(b => b.id === j.parentId) : undefined;
    const spot = parent ? placeChild(parent, out) : spots[fresh.indexOf(j)] ?? { x: 0, y: 0 };
    out.push(makeBoard({
      id: j.boardId, prompt: j.prompt, route: j.model.route, at: now,
      x: spot.x, y: spot.y, aspect: j.aspect, parentId: parent ? parent.id : null,
      // What was asked; `land` writes what actually answered.
      model: j.model.id,
    }));
  }
  return out;
}

/** `assist`: the words rewritten for drawing, memory OFF; the typed words kept one click away. */
async function improveWords(
  optsRef: MutableRefObject<UseQuickStudioOptions>, setters: AssistSetters,
  prompt: string, assisting: boolean, ordered: QuickModel[],
): Promise<void> {
  const { setAssisting, setAssistError, setOwnWords, setPromptState } = setters;
  const words = prompt.trim();
  if (!words || assisting) return;
  setAssisting(true);
  setAssistError(null);
  // The composer keeps only the reply's sentence (ComposeError), so the raw
  // code is caught here, on its way past, for this call only.
  let refusedCode: string | undefined;
  try {
    const door = optsRef.current.infer
      ?? ((req: unknown) => window.mnemo.model.infer(req as Parameters<typeof window.mnemo.model.infer>[0]));
    const infer = async (req: unknown): Promise<unknown> => {
      const reply = await door(req);
      const code = (reply as { errorCode?: unknown } | null | undefined)?.errorCode;
      refusedCode = typeof code === 'string' ? code : undefined;
      return reply;
    };
    const written = await withCeiling(improveImagePrompt({
      words,
      ...(ordered[0] ? { modelLabel: ordered[0].label } : {}),
      infer,
    }), ASSIST_CEILING_MS, 'COMPOSE_TIMEOUT');
    setOwnWords(prev => prev ?? words);
    setPromptState(written.text);
  } catch (err) {
    console.error('[STUDIO] quick: improving the prompt failed:', err);
    const code = err instanceof ComposeError ? err.code : (err instanceof Error ? err.message : String(err));
    setAssistError({
      text: optsRef.current.t('imageStudio.quick.assistFailed', { why: optsRef.current.errorText(code) }),
      credit: creditRefusalOf(refusedCode),
    });
  } finally {
    setAssisting(false);
  }
}

/** The kept-pictures effect: listens for `mnemo:capture-pending`; returns its cleanup. */
function listenForKept(boardsRef: MutableRefObject<readonly Artboard[]>, setKept: Dispatch<SetStateAction<Record<string, string>>>): () => void {
  const onSaved = (e: Event): void => {
    const d = (e as CustomEvent).detail as { names?: unknown; vaultLabel?: unknown } | undefined;
    if (!d || !Array.isArray(d.names) || d.names.length === 0) return;
    const names = new Set(d.names.filter((n): n is string => typeof n === 'string'));
    const label = typeof d.vaultLabel === 'string' ? d.vaultLabel : '';
    const hits = boardsRef.current.filter(b => b.path && names.has(leafOf(b.path)));
    if (hits.length === 0) return;
    setKept(prev => ({ ...prev, ...Object.fromEntries(hits.map(b => [b.id, label])) }));
  };
  window.addEventListener('mnemo:capture-pending', onSaved);
  return () => window.removeEventListener('mnemo:capture-pending', onSaved);
}

/** `removePicture`: a finished picture off the far view and the board, its file kept or deleted. */
async function removeFinishedPicture(
  optsRef: MutableRefObject<UseQuickStudioOptions>, boardsRef: MutableRefObject<readonly Artboard[]>,
  jobs: QuickJob[], dismiss: (jobId: string) => void, jobId: string, how: 'plan' | 'disk',
): Promise<string | null> {
  const job = jobs.find(j => j.jobId === jobId);
  if (!job || (job.stage !== 'done' && job.stage !== 'failed')) return null;
  const path = boardsRef.current.find(b => b.id === job.boardId)?.path ?? null;
  if (how === 'plan' || !path) {
    // The same act as « Remove from board » up close: one undoable step,
    // the file left where it is. A failed picture has no file, same road.
    optsRef.current.removePlanes([job.boardId], true);
    dismiss(jobId);
    return null;
  }
  // 🚨 A duplicate (Ctrl+D) or a pasted copy points at the SAME file:
  // erasing it would leave that plane without its picture. The dialog
  // already greys this answer out; this is the guard behind it.
  if (optsRef.current.pathShared(path, job.boardId)) return 'FILE_SHARED';
  const discard = optsRef.current.discardFile
    ?? ((p: string) => window.mnemo.theia.generationDiscard(p) as Promise<{ success: boolean; error?: string }>);
  try {
    const res = await withCeiling(discard(path), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
    if (!res?.success) return res?.error ?? 'FAILED';
  } catch (err) {
    console.error('[STUDIO] quick: the picture could not be deleted:', path, err);
    return err instanceof Error ? err.message : String(err);
  }
  // The file is gone, so the plane must not come back by ANY Ctrl+Z: off
  // the board without a step, and struck from the steps already taken (a
  // layers step restores every plane it holds, doc 92 §33).
  optsRef.current.setBoards(prev => prev.filter(b => b.id !== job.boardId));
  optsRef.current.purgeHistory(job.boardId);
  dismiss(jobId);
  return null;
}
