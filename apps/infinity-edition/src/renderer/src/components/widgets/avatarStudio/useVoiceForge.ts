// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVoiceForge — the voice studio's state (doc 181 §10): is a voice designable
 * here (the Qwen3 engine, the design talker), the install of that talker, a
 * run of takes, the one chosen, and the one kept.
 *
 * A run asks the talker for TAKES_PER_FORGE takes one after the other (the
 * server speaks one thing at a time) and shows each as it lands. Closing the
 * studio, or unmounting it, ends the session: the takes not kept are dropped
 * main-side and the design talker leaves the card.
 *
 * @module widgets/avatarStudio/useVoiceForge
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { ForgePlayer, wavPeaks } from './forgeAudio';
import { TAKES_PER_FORGE } from './forgeTraits';

const STATUS_TIMEOUT_MS = 15_000;
/** One take: the first may load the 2 GB talker (up to 180 s main-side) before it speaks. */
const TAKE_TIMEOUT_MS = 300_000;
const INSTALL_ENGINE = 'qwen3-design';
/** Bars of a take's envelope: the stage's ring reads all of them, a card fewer. */
const PEAK_BARS = 180;

/** Where the studio stands: reading the status, missing Qwen3, missing the design talker, installing it, or able to forge. */
export type ForgePhase = 'checking' | 'noEngine' | 'noModel' | 'installing' | 'ready';

/** A take as the studio shows it: what main sent, its envelope, its number in the session. */
export interface ForgeTake extends DesignTake {
  peaks: Float32Array; n: number; lang: string;
  /** The words of its description as the person picked them (« Femme Chaleureux »): the start of its automatic name. */
  hint: string;
}

/** Takes the session shows, at most: main holds the same twelve (models/voiceDesign MAX_TAKES). */
const HISTORY_MAX = 12;

/** The name a take is kept under when the person types none: its words, then its number (« Femme Chaleureux 4 »). */
export function autoNameOf(take: Pick<ForgeTake, 'hint' | 'n'>): string {
  return `${take.hint} ${take.n}`.trim();
}

/** A run of takes in flight or just done. Every field is a fact of the run, never a guess. */
export interface ForgeRun {
  total: number; done: number; startedAt: number; endedAt: number | null; instruct: string | null;
  /** The session number its first take gets: the run's takes are firstN, firstN + 1… */
  firstN: number;
}

/** One forge session as the stage and the panel share it: the facts to draw, and the gestures. */
export interface VoiceForge {
  phase: ForgePhase;
  installPct: number | null;
  takes: ForgeTake[];
  run: ForgeRun | null;
  chosenId: string | null;
  playing: string | null;
  kept: DesignedVoice | null;
  /** The take that became `kept` last: still on the stage, no longer keepable. */
  keptTakeId: string | null;
  /** Every take of the session already kept, marked on its card. */
  keptIds: string[];
  keeping: boolean;
  /** The last refusal, as main's code (the panel words it). */
  error: string | null;
  player: ForgePlayer;
  install: () => void;
  cancelInstall: () => void;
  /** A run of takes; `hint` is the start of their automatic names (the picked words). */
  forge: (req: { traits: string[]; free: string; lang: string }, hint?: string) => void;
  choose: (id: string) => void;
  play: (id: string) => void;
  stop: () => void;
  /** Keep the chosen take under `label`. */
  keep: (label: string) => Promise<DesignedVoice | null>;
  /** Keep a take in one click: `label`, or its automatic name (hint + number), made unique. */
  use: (id: string, label?: string) => Promise<DesignedVoice | null>;
}

const codeOf = (e: unknown): string => {
  const m = e instanceof Error ? e.message : String(e ?? '');
  return /timed out|timeout/i.test(m) ? 'TIMEOUT' : m;
};

/** The stable setters and refs the steps of a forge session share (made once per mount). */
interface ForgeKit {
  alive: MutableRefObject<boolean>;
  counter: MutableRefObject<number>;
  running: MutableRefObject<boolean>;
  takesRef: MutableRefObject<ForgeTake[]>;
  onKeptRef: MutableRefObject<((v: DesignedVoice) => void) | undefined>;
  setKeptIds: Dispatch<SetStateAction<string[]>>;
  setPhase: Dispatch<SetStateAction<ForgePhase>>;
  setInstallPct: Dispatch<SetStateAction<number | null>>;
  setTakes: Dispatch<SetStateAction<ForgeTake[]>>;
  setRun: Dispatch<SetStateAction<ForgeRun | null>>;
  setChosenId: Dispatch<SetStateAction<string | null>>;
  setKept: Dispatch<SetStateAction<DesignedVoice | null>>;
  setKeptTakeId: Dispatch<SetStateAction<string | null>>;
  setKeeping: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
}

/**
 * A forge session for as long as its owner is mounted; unmounting it gives the
 * card back. `onKept` is told of every voice kept, so the avatar wears it at once.
 */
export function useVoiceForge(opts: { onKept?: (v: DesignedVoice) => void } = {}): VoiceForge {
  const onKeptRef = useRef(opts.onKept);
  onKeptRef.current = opts.onKept;
  const [keptIds, setKeptIds] = useState<string[]>([]);
  const [phase, setPhase] = useState<ForgePhase>('checking');
  const [installPct, setInstallPct] = useState<number | null>(null);
  const [takes, setTakes] = useState<ForgeTake[]>([]);
  const [run, setRun] = useState<ForgeRun | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [kept, setKept] = useState<DesignedVoice | null>(null);
  const [keptTakeId, setKeptTakeId] = useState<string | null>(null);
  const [keeping, setKeeping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const counter = useRef(0);
  const running = useRef(false);
  const [player] = useState(() => new ForgePlayer((id) => { if (alive.current) setPlaying(id); }));
  const takesRef = useRef<ForgeTake[]>([]);
  takesRef.current = takes;
  const [kit] = useState<ForgeKit>(() => ({
    alive, counter, running, takesRef, onKeptRef,
    setKeptIds, setPhase, setInstallPct, setTakes, setRun, setChosenId, setKept, setKeptTakeId, setKeeping, setError,
  }));

  const refresh = useCallback(() => readForgeStatus(kit), [kit]);

  // Mount: read the status, follow an install, and end the session on the way out.
  useEffect(() => openForgeSession(kit, player, refresh), [player, refresh, kit]);

  const install = useCallback(() => startInstall(kit, refresh), [refresh, kit]);

  const cancelInstall = useCallback(() => {
    void window.mnemo.tts.localCancel(INSTALL_ENGINE).catch((err: unknown) => console.warn('[forge] cancel failed:', err));
  }, []);

  const forge = useCallback((req: { traits: string[]; free: string; lang: string }, hint = '') => {
    startForge(kit, player, chosenId, keptIds, req, hint);
  }, [chosenId, keptIds, player, kit]);

  const play = useCallback((id: string) => {
    const take = takesRef.current.find((t) => t.id === id);
    if (!take) return;
    player.play(id, take.wavBase64).catch((err: unknown) => {
      console.warn('[forge] playback failed:', err);
      if (alive.current) setError('PLAYBACK_FAILED');
    });
  }, [player]);

  const choose = useCallback((id: string) => {
    if (keptIds.includes(id)) return;
    setChosenId(id); setError(null);
  }, [keptIds]);
  const stop = useCallback(() => player.stop(), [player]);

  const use = useCallback((id: string, label?: string): Promise<DesignedVoice | null> => keepTake(kit, keptIds, id, label), [keptIds, kit]);

  const keep = useCallback((label: string) => (chosenId ? use(chosenId, label) : Promise.resolve(null)), [chosenId, use]);

  return { phase, installPct, takes, run, chosenId, playing, kept, keptTakeId, keptIds, keeping, error, player, install, cancelInstall, forge, choose, play, stop, keep, use };
}

// ── Steps of the session ─────────────────────────────────────────────────────

/** `refresh`: read whether a voice is designable here, or follow the install running. */
async function readForgeStatus(kit: ForgeKit): Promise<void> {
  const { alive, setPhase, setInstallPct, setError } = kit;
  try {
    const [st, jobs] = await Promise.all([
      withIpcTimeout(window.mnemo.tts.designStatus(), 'tts:designStatus', STATUS_TIMEOUT_MS),
      withIpcTimeout(window.mnemo.tts.localJobs(), 'tts:localJobs', STATUS_TIMEOUT_MS),
    ]);
    if (!alive.current) return;
    const job = jobs.data?.jobs.find((j) => j.key === INSTALL_ENGINE);
    if (job) { setPhase('installing'); setInstallPct(job.pct); return; }
    if (!st.success || !st.data) { setError(st.error ?? 'STATUS_FAILED'); setPhase('noEngine'); return; }
    setPhase(!st.data.engine ? 'noEngine' : !st.data.model ? 'noModel' : 'ready');
  } catch (err) {
    console.warn('[forge] status unreadable:', err);
    if (alive.current) { setError(codeOf(err)); setPhase('noEngine'); }
  }
}

/** The mount effect: read the status, follow an install; returns the session's end. */
function openForgeSession(kit: ForgeKit, player: ForgePlayer, refresh: () => Promise<void>): () => void {
  const { alive, setPhase, setInstallPct } = kit;
  alive.current = true;
  player.revive();
  void refresh();
  const off = window.mnemo.tts.onLocalProgress(({ engine, data }) => {
    if (engine !== INSTALL_ENGINE || !alive.current) return;
    const pct = (data as { progress?: number } | null)?.progress;
    if (typeof pct === 'number') { setPhase('installing'); setInstallPct(pct); }
  });
  return () => {
    alive.current = false;
    off();
    player.dispose();
    void window.mnemo.tts.designRelease().catch((err: unknown) => console.warn('[forge] release failed:', err));
  };
}

/** `install`: download the design talker, then read the status again. */
function startInstall(kit: ForgeKit, refresh: () => Promise<void>): void {
  const { alive, setPhase, setInstallPct, setError } = kit;
  setError(null); setPhase('installing'); setInstallPct(0);
  window.mnemo.tts.localDownload(INSTALL_ENGINE).then((r) => {
    if (!alive.current) return;
    if (!r.success) setError(r.error ?? 'INSTALL_FAILED');
    setInstallPct(null);
    void refresh();
  }).catch((err: unknown) => {
    console.warn('[forge] install failed:', err);
    if (alive.current) { setError(codeOf(err)); setInstallPct(null); void refresh(); }
  });
}

/** `forge`: open a run of takes, unless one is running. */
function startForge(
  kit: ForgeKit, player: ForgePlayer, chosenId: string | null, keptIds: string[],
  req: { traits: string[]; free: string; lang: string }, hint: string,
): void {
  const { counter, running, setRun, setError } = kit;
  if (running.current) return;
  running.current = true;
  player.stop();
  setError(null);
  // The session's history stays: a new run adds to it. The take chosen and not
  // kept is pinned main-side, so twelve new takes never push it out of main's session.
  const pin = chosenId && !keptIds.includes(chosenId) ? chosenId : null;
  const startedAt = Date.now();
  setRun({ total: TAKES_PER_FORGE, done: 0, startedAt, endedAt: null, instruct: null, firstN: counter.current + 1 });
  void runTakes(kit, req, hint, pin);
}

/** The run itself: TAKES_PER_FORGE takes one after the other, each shown as it lands. */
async function runTakes(kit: ForgeKit, req: { traits: string[]; free: string; lang: string }, hint: string, pin: string | null): Promise<void> {
  const { alive, counter, running, setTakes, setRun, setError } = kit;
  try {
    for (let i = 0; i < TAKES_PER_FORGE; i++) {
      const r = await withIpcTimeout(window.mnemo.tts.designTake(pin ? { ...req, pin } : req), 'tts:designTake', TAKE_TIMEOUT_MS);
      if (!alive.current) return;
      if (!r.success || !r.data) { setError(r.error ?? 'TAKE_FAILED'); break; }
      const take: ForgeTake = { ...r.data, peaks: wavPeaks(r.data.wavBase64, PEAK_BARS), n: ++counter.current, lang: req.lang, hint };
      // The oldest go first past the cap, never the one pinned: main holds the same ones.
      setTakes((prev) => withTake(prev, take, pin));
      setRun((prev) => (prev ? { ...prev, done: i + 1, instruct: take.instruct } : prev));
    }
  } catch (err) {
    console.warn('[forge] take failed:', err);
    if (alive.current) setError(codeOf(err));
  } finally {
    running.current = false;
    if (alive.current) setRun((prev) => (prev ? { ...prev, endedAt: Date.now() } : prev));
  }
}

/** A take added to the history, the oldest past the cap dropped first (never the pinned one). */
function withTake(prev: ForgeTake[], take: ForgeTake, pin: string | null): ForgeTake[] {
  const next = [...prev, take];
  while (next.length > HISTORY_MAX) {
    const drop = next.findIndex((t) => t.id !== pin);
    next.splice(drop < 0 ? 0 : drop, 1);
  }
  return next;
}

/** `use`: keep a take under the typed name, or its automatic one made unique. */
async function keepTake(kit: ForgeKit, keptIds: string[], id: string, label?: string): Promise<DesignedVoice | null> {
  const { alive, takesRef, onKeptRef, setKeptIds, setChosenId, setKept, setKeptTakeId, setKeeping, setError } = kit;
  const take = takesRef.current.find((t) => t.id === id);
  if (!take || keptIds.includes(id)) return null;
  const typed = (label ?? '').trim();
  const base = typed || autoNameOf(take);
  setKeeping(true); setError(null); setChosenId(id);
  try {
    // An automatic name already used is given a number; a name the person typed is theirs to change.
    let refused = 'NAME_TAKEN';
    for (let i = 0; i < (typed ? 1 : 5); i++) {
      const r = await withIpcTimeout(window.mnemo.tts.designKeep(id, i === 0 ? base : `${base} ${i + 1}`), 'tts:designKeep', STATUS_TIMEOUT_MS);
      if (!alive.current) return null;
      if (r.success && r.data) {
        // Kept main-side: the take left the session for the library. It stays on
        // the stage, marked, so the person sees which one became the voice.
        setKept(r.data);
        setKeptTakeId(id);
        setKeptIds((prev) => [...prev, id]);
        onKeptRef.current?.(r.data);
        return r.data;
      }
      refused = r.error ?? 'KEEP_FAILED';
      if (!refused.startsWith('NAME_TAKEN')) break;
    }
    setError(refused);
    return null;
  } catch (err) {
    console.warn('[forge] keep failed:', err);
    if (alive.current) setError(codeOf(err));
    return null;
  } finally {
    if (alive.current) setKeeping(false);
  }
}
