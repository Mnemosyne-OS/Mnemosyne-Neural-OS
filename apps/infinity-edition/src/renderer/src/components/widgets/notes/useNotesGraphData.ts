// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Background graph data for the Notes app — semantic topology from the
 * vault SQLite and the wiki-link backlinks map.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { NoteFile } from './NotesAppTypes';
import { getOutgoingLinks } from './NotesAppUtils';

/* eslint-disable @typescript-eslint/no-explicit-any -- topology nodes/links come from IPC untyped */
export interface SemanticTopology {
  nodes: any[];
  links: any[];
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Loading is NOT emptiness: at boot the vaults mount lazily, so the first
 * topology queries legitimately find nothing. The panel must say "still
 * loading" while retries run, and only claim "nothing vectorised" once they
 * are exhausted.
 */
export type SemanticMapState = 'loading' | 'ready' | 'empty';

/** Boot stagger mounts vaults over ~40s; 10 × 8s covers it with margin. */
const MAX_TOPOLOGY_RETRIES = 10;
export const TOPOLOGY_RETRY_MS = 8_000;
/**
 * Backlink reads in flight at once. `Promise.all` over the whole corpus fired
 * every read at the IPC channel in one go — fifteen hundred at once on a
 * large tree, after every autosave.
 */
const BACKLINK_CONCURRENCY = 8;
/** How often the hook asks the OS whether the machine is untouched. */
export const IDLE_POLL_MS = 60_000;
/** Untouched for this long = nobody is here; one fresh rebuild per such absence. */
export const IDLE_REFRESH_SECONDS = 120;
/** One name per mounted notes surface (the widget, a detached note): `notes#1`, `notes#2`… */
let notesSurfaceSeq = 0;

/**
 * The setters and refs the topology steps write through. All of them keep
 * their identity for the life of the hook, so the kit is made once and the
 * callbacks built on it keep theirs.
 */
interface GraphKit {
  setBacklinksMap: Dispatch<SetStateAction<Record<string, string[]>>>;
  setSemanticTopology: Dispatch<SetStateAction<SemanticTopology>>;
  setSemanticMapState: Dispatch<SetStateAction<SemanticMapState>>;
  requesterRef: { current: string };
  retryCount: { current: number };
  retryTimer: { current: ReturnType<typeof setTimeout> | null };
  loadRef: { current: ((opts?: { fresh?: boolean }) => Promise<void>) | null };
  aliveRef: { current: boolean };
}

/** What one topology load reads from the render it was made in. */
interface TopologyAsk {
  rootsKey: string;
  rootsKeyRef: { current: string };
  scheduleRetry: () => void;
}

/**
 * Owns the semantic topology and backlinks state with their loaders.
 *
 * @param notesDir - Root folder of the sovereign notes
 * @param linkedRootPaths - Folders the user linked into the explorer
 * @returns Topology + backlinks map, the map's load state and refresh actions
 */
export function useNotesGraphData(notesDir?: string | null, linkedRootPaths: string[] = []) {
  const [backlinksMap, setBacklinksMap] = useState<Record<string, string[]>>({});
  const [semanticTopology, setSemanticTopology] = useState<SemanticTopology>({ nodes: [], links: [] });
  const [semanticMapState, setSemanticMapState] = useState<SemanticMapState>('loading');

  /** This surface's name on the main process — see the requester note below. */
  const requesterRef = useRef(`notes#${++notesSurfaceSeq}`);
  const retryCount = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadRef = useRef<((opts?: { fresh?: boolean }) => Promise<void>) | null>(null);

  /**
   * Whether this surface is still mounted. A topology call that resolved AFTER
   * the widget closed used to schedule a retry anyway — a fresh 8 s timer the
   * unmount cleanup had already run and could not clear — and each retry did
   * the same, up to ten `getTopologyMap` calls (each ~1.6 s of main-process
   * work, doc 37) for a window that was gone.
   */
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);
  const [kit] = useState<GraphKit>(() => ({
    setBacklinksMap, setSemanticTopology, setSemanticMapState, requesterRef, retryCount, retryTimer, loadRef, aliveRef,
  }));

  const scheduleRetry = useCallback(() => { armRetry(kit); }, [kit]);

  // The scope is DECLARED, never guessed: every chronicle under these roots.
  // An earlier version sniffed the vault ids out of an unscoped sample — and
  // when the sample happened to hold none of the notes (recent re-ingests of
  // other folders crowd the per-vault slots), the scope never engaged and the
  // sky showed a few dozen stars instead of the corpus.
  const rootsKey = [notesDir ?? '', ...linkedRootPaths].join('|');
  // The roots as they are NOW, for an answer that took its time: the notes
  // directory resolves shortly after mount, and the answer to the earlier
  // roots can land after the answer to the current ones.
  const rootsKeyRef = useRef(rootsKey);
  rootsKeyRef.current = rootsKey;

  /**
   * Fetches the vector topology the notes surfaces read: every vectorized
   * chronicle whose source file lives under the notes roots.
   *
   * `fresh` bypasses the main-process cache (doc 37): the resync button and
   * the idle refresh want what is on disk now. Ordinary loads take the cache,
   * which is what folds a burst of callers into one build.
   */
  const loadSemanticTopology = useCallback(
    (opts: { fresh?: boolean } = {}) => fetchTopology(kit, { rootsKey, rootsKeyRef, scheduleRetry }, opts),
    [kit, rootsKey, scheduleRetry],
  );

  useEffect(() => { loadRef.current = loadSemanticTopology; }, [loadSemanticTopology]);

  /**
   * The person asked: the map is rebuilt from disk, cache bypassed.
   *
   * Its own flag, NOT `semanticMapState = 'loading'`: that state is read by
   * the resonance panel and the mindmap too, and flipping it would blank a
   * panel nobody touched for the length of the rebuild. The graph keeps its
   * nodes, the button spins, and the state only changes when the answer does.
   */
  const [resyncing, setResyncing] = useState(false);
  const resyncTopology = useCallback(() => {
    setResyncing(true);
    void loadSemanticTopology({ fresh: true }).finally(() => setResyncing(false));
  }, [loadSemanticTopology]);

  /**
   * The refresh that happens while nobody is here.
   *
   * This used to run on every change of the file list, from mount: a rescan
   * that touched the list four times at boot meant four rebuilds of the whole
   * topology (measured 2026-09-02, ~1.6 s of main-process work each), under
   * the cursor, for a view that might not even be open. Now the graph loads
   * once per set of roots, and is rebuilt from disk ONCE PER ABSENCE: every
   * IDLE_POLL_MS the hook asks the OS how long the machine has been untouched,
   * and past IDLE_REFRESH_SECONDS it does one fresh load, then waits for the
   * person to come back and leave again before doing another.
   * 🎭 A probe that fails is an unknown: no refresh, not "idle".
   */
  const refreshedThisAbsence = useRef(false);
  useEffect(() => {
    const timer = setInterval(() => { void refreshIfAway(kit, refreshedThisAbsence); }, IDLE_POLL_MS);
    return () => clearInterval(timer);
  }, [kit]);

  // The retry timer must not outlive the notes app (rule: every listener/timer
  // cleaned up on unmount).
  useEffect(() => () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
  }, []);

  // The invoke above returns nodes with links: [] — the handler computes links
  // in the background and streams them over neural:topology-links-chunk. Each
  // chunk carries the FULL link set built so far, so replacing wholesale is
  // correct. Without this subscription the resonance panel never saw a single
  // link and stayed empty for every note.
  useEffect(() => {
    const unsubscribe = window.mnemo.neural.onLinksProgress(({ links }) => {
      setSemanticTopology(prev => ({ nodes: prev.nodes, links: links ?? [] }));
    });
    return unsubscribe;
  }, []);

  /**
   * Which scan is the latest. Every autosave starts one; two in flight read
   * the same files in a different order, and the OLDER one landing last put a
   * map from before the save on screen.
   */
  const scanGenRef = useRef(0);

  /**
   * Builds the wiki-link backlinks map from every note, and keeps the result
   * only if no newer scan has started since.
   *
   * 🚨 It reads the disk only for what it was not handed. The explorer's crawl
   * has already read every listed note to get its title, into the very map
   * passed here — so this used to be a SECOND full pass over the same files,
   * one IPC round trip each: 237 notes on this machine became 474 reads at
   * every mount, and another 237 every time a folder was expanded. It also
   * made `notesFarWiring` flaky, the second crawl's tail landing in the middle
   * of a test that had cleared the spy after the first.
   *
   * Being driven by the CONTENT (see the caller's deps) rather than by the
   * listing also makes it fresher than it was: the old trigger fired when the
   * file list changed, which is before the crawl has re-read anything.
   *
   * @param allNotes - The explorer's listing, every folder flattened
   * @param known - path → content already in hand; anything missing is read
   */
  const scanAllBacklinks = useCallback(
    (allNotes: NoteFile[], known: Record<string, string> = {}) => scanBacklinks(kit, scanGenRef, allNotes, known),
    [kit],
  );

  return { backlinksMap, semanticTopology, semanticMapState, loadSemanticTopology, resyncTopology, resyncing, scanAllBacklinks };
}

/** Arms the next topology attempt, or gives up and says the map is empty. */
function armRetry(kit: GraphKit): void {
  if (!kit.aliveRef.current) return;
  if (kit.retryCount.current >= MAX_TOPOLOGY_RETRIES) {
    kit.setSemanticMapState('empty');
    return;
  }
  kit.retryCount.current += 1;
  if (kit.retryTimer.current) clearTimeout(kit.retryTimer.current);
  kit.retryTimer.current = setTimeout(() => { void kit.loadRef.current?.(); }, TOPOLOGY_RETRY_MS);
}

/** One topology load for the roots of `ask`; a failure arms a retry. */
async function fetchTopology(kit: GraphKit, ask: TopologyAsk, opts: { fresh?: boolean }): Promise<void> {
  const { rootsKey, rootsKeyRef, scheduleRetry } = ask;
  try {
    const roots = rootsKey.split('|').filter(Boolean);
    // No roots yet (the notes directory is still being resolved at mount):
    // there is nothing to ask. Without this the first call went out with NO
    // pathRoots, which the handler answers with a sample of EVERY vault —
    // 632 nodes and 1.7 s of main-process work for a map nobody wanted,
    // twice per boot (two notes surfaces), read in the 2026-09-02 log.
    // The real call follows as soon as the directory is known.
    if (roots.length === 0) return;
    const askedFor = rootsKey;
    const topo = await window.mnemo.neural.getTopologyMap({
      limit: 1000,
      threshold: 0.65,
      pathRoots: roots,
      // One requester PER SURFACE: the notes widget and a detached note both
      // read this hook, and under one shared name each superseded the
      // other's link phase (main: topologyShared). Same key = a cache hit
      // anyway; different keys must both finish.
      requester: kit.requesterRef.current,
      ...(opts.fresh ? { fresh: true } : {}),
    });

    // An answer for a surface that is gone, or for the roots of a moment
    // ago, is dropped: it must neither overwrite the current map nor arm a
    // retry on its own account.
    if (!kit.aliveRef.current || askedFor !== rootsKeyRef.current) return;

    if (!topo?.success || (topo.nodes?.length ?? 0) === 0) {
      // Not "no resonance": no MAP yet — vaults mount lazily at boot.
      console.warn('[NotesApp] Semantic topology not available yet:', topo?.error);
      scheduleRetry();
      return;
    }

    kit.setSemanticTopology({ nodes: topo.nodes || [], links: topo.links || [] });
    kit.setSemanticMapState('ready');
    kit.retryCount.current = 0;
  } catch (err) {
    console.warn('[NotesApp] Failed to fetch semantic topology:', err);
    scheduleRetry();
  }
}

/** One idle poll: a fresh load once per absence. A probe that fails is an unknown. */
async function refreshIfAway(kit: GraphKit, refreshedThisAbsence: { current: boolean }): Promise<void> {
  let idle: number | null = null;
  try {
    const res = await window.mnemo.system.idleSeconds();
    if (res?.success && typeof res.seconds === 'number' && Number.isFinite(res.seconds)) idle = res.seconds;
  } catch (err) {
    console.warn('[NotesApp] idle probe failed:', err);
  }
  if (idle === null) return;
  if (idle < IDLE_REFRESH_SECONDS) {
    refreshedThisAbsence.current = false;
    return;
  }
  if (refreshedThisAbsence.current) return;
  refreshedThisAbsence.current = true;
  void kit.loadRef.current?.({ fresh: true });
}

/** Builds the backlinks map; kept only if no newer scan started since (see `scanAllBacklinks`). */
async function scanBacklinks(
  kit: GraphKit,
  scanGenRef: { current: number },
  allNotes: NoteFile[],
  known: Record<string, string>,
): Promise<void> {
  const gen = ++scanGenRef.current;
  const mdFiles = allNotes.filter(f => !f.isDirectory && f.name.endsWith('.md'));
  const linkMap: Record<string, string[]> = {};

  const collect = (file: NoteFile, content: string) => {
    for (const target of getOutgoingLinks(content)) {
      const cleanTarget = target.trim().toLowerCase();
      if (!linkMap[cleanTarget]) linkMap[cleanTarget] = [];
      if (!linkMap[cleanTarget].includes(file.path)) {
        linkMap[cleanTarget].push(file.path);
      }
    }
  };

  const readOne = async (file: NoteFile) => {
    try {
      const res = await window.mnemo.dialog.readFile(file.path);
      if (res.success && res.content) collect(file, res.content);
    } catch (err) {
      console.error('Error reading file for backlinks scan:', file.path, err);
    }
  };

  const toRead: NoteFile[] = [];
  for (const file of mdFiles) {
    const content = known[file.path];
    if (content !== undefined) collect(file, content);
    else toRead.push(file);
  }

  for (let i = 0; i < toRead.length; i += BACKLINK_CONCURRENCY) {
    await Promise.all(toRead.slice(i, i + BACKLINK_CONCURRENCY).map(readOne));
    // Superseded or unmounted: the rest of the reads are not owed to anyone.
    if (gen !== scanGenRef.current || !kit.aliveRef.current) return;
  }

  if (gen !== scanGenRef.current || !kit.aliveRef.current) return;
  kit.setBacklinksMap(linkMap);
}
