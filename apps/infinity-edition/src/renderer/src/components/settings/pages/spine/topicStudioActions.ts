// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Topic Studio's acts, read out of TopicStudioPanel so the screen stays a
 * list of hooks and a render (CONVENTIONS §4.3). Each function is the body the
 * component's callback or effect ran, word for word: the component keeps every
 * hook in its place and hands these the state setters and refs they write.
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';
import { readAppNames } from '../../../../lib/appNames';
import {
  undecidedPaths, labelVaults, needsAppNames, OFFER_READ_THIS_SESSION,
  type ModelVerdicts, type VaultRow, type VaultKind,
} from './topicStudioModel';
import { sameName } from './takenName';
import type { CensusState } from './TopicDashboard';

type Setter<S> = Dispatch<SetStateAction<S>>;
type T = (k: string, p?: Record<string, string | number>) => string;
type Say = (code: string | undefined) => string;
type Load = (draftNow: Record<string, string>, quiet: boolean) => Promise<void>;
export type Phase = 'loading' | 'error' | 'ready';
export type LastRun = { runId: string; moved: number };
export type RuleKind = 'tag' | 'folder' | 'property';
export type RuleState = { kind: RuleKind; match: string; topic: string; files: number | null; unreadable: number };
export type AskState = { phase: 'idle' | 'confirm' | 'running'; calls: number; startedAt: number; paths: string[] };
export type StudioDoorName = 'choose' | 'auto' | 'studio' | 'board';

/**
 * The vault is the PERSON's choice, never guessed. The first version opened
 * on an app sandbox ("no notes"), the second on the vault with the most memory
 * — which on one real install is the CODE vault, and "sort for me" there moved
 * 8 417 source files out of SOURCE_CODE in one run (17/10). Nothing is chosen
 * until the person picks; the pick is remembered for next time.
 */
const VAULT_KEY = 'mnemo:topicStudio:vault';

function rememberedVault(): string {
  try {
    return window.localStorage.getItem(VAULT_KEY) ?? '';
  } catch (err) {
    console.warn('[TopicStudio] remembered vault not readable:', err);
    return '';
  }
}

export function rememberVault(id: string): void {
  try {
    window.localStorage.setItem(VAULT_KEY, id);
  } catch (err) {
    console.warn('[TopicStudio] vault choice not saved:', err);
  }
}

export const PAGE = 40;
/** Reading every note of a vault (a rule, the tag census, an undo) outlasts the default ceiling. */
export const TOPIC_LONG_MS = 120_000;
/** A model run: main bounds each call at 90 s; the screen waits for all of them plus a margin. */
const modelCeiling = (calls: number): number => Math.max(1, calls) * 90_000 + 30_000;

/** What a thrown value says, as the refusal sentence reads it. */
export const thrownCode = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export async function readVaults(d: {
  setVaultPhase: Setter<Phase>;
  setAppNames: Setter<Record<string, string>>;
  setVaultNames: Setter<Record<string, { label: string; kind: VaultKind }>>;
  setVaults: Setter<VaultRow[]>;
  setVaultId: Setter<string>;
}): Promise<void> {
  d.setVaultPhase('loading');
  try {
    const res = await withDeadlineCode(window.mnemo.conversation.listVaults(), 'TOPIC_TIMEOUT');
    if (!res?.success) { d.setVaultPhase('error'); return; }
    const all = res.vaults ?? [];
    // Read before the list is shown, so the selector never flashes the raw folder names.
    const names = needsAppNames(all) ? await readAppNames('TopicStudio') : {};
    const list = labelVaults(all.filter(v => v.state === 'ACTIVE'), names).map(l => l.vault);
    d.setAppNames(names);
    d.setVaultNames(Object.fromEntries(labelVaults(all, names).map(l => [l.vault.id, { label: l.label, kind: l.kind }])));
    d.setVaults(list);
    const kept = rememberedVault();
    d.setVaultId(prev => (prev && list.some(v => v.id === prev) ? prev : list.some(v => v.id === kept) ? kept : ''));
    d.setVaultPhase('ready');
  } catch (err) {
    console.warn('[TopicStudio] vault list failed:', err);
    d.setVaultPhase('error');
  }
}

export async function readCensus(fresh: boolean, d: { censusRef: MutableRefObject<number>; setCensus: Setter<CensusState>; say: Say }): Promise<void> {
  const mine = ++d.censusRef.current;
  d.setCensus(c => ({ ...c, phase: 'loading', error: null }));
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.census({ fresh }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
    if (mine !== d.censusRef.current) return;
    if (res?.success && res.data) d.setCensus({ phase: 'ready', data: res.data, error: null });
    else d.setCensus(c => ({ ...c, phase: 'error', error: d.say(res?.error) }));
  } catch (err) {
    if (mine === d.censusRef.current) d.setCensus(c => ({ ...c, phase: 'error', error: d.say(thrownCode(err)) }));
  }
}

export interface BoardDeps {
  vaultId: string;
  filter: 'unsorted' | 'all';
  offset: number;
  requestRef: MutableRefObject<number>;
  setRefreshing: Setter<boolean>;
  setPhase: Setter<Phase>;
  setActionError: Setter<string | null>;
  setLoadError: Setter<string | null>;
  setData: Setter<SpineTopicPreview | null>;
  setDataFor: Setter<string>;
  setNotice: Setter<string | null>;
  say: Say;
  t: T;
}

export async function readBoard(draftNow: Record<string, string>, quiet: boolean, d: BoardDeps): Promise<void> {
  if (!d.vaultId) return;
  const mine = ++d.requestRef.current;
  if (quiet) d.setRefreshing(true); else d.setPhase('loading');
  // A refresh behind a board already on screen keeps the board: the person's
  // corrections are in it. Only a first load that fails has nothing to show.
  const fail = (why: string) => {
    if (quiet) { d.setActionError(why); return; }
    d.setLoadError(why);
    d.setPhase('error');
  };
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.preview({ vaultId: d.vaultId, filter: d.filter, limit: PAGE, offset: d.offset, draft: draftNow }), 'TOPIC_TIMEOUT');
    if (mine !== d.requestRef.current) return;
    if (res?.success && res.data) {
      d.setData(res.data); d.setDataFor(d.vaultId); d.setPhase('ready'); d.setLoadError(null);
      // Pruning happens on this read and only once: said here, or never.
      const pruned = res.data.agent?.pruned;
      const gone = (pruned?.missingFile ?? 0) + (pruned?.unknownTopic ?? 0);
      if (gone > 0) d.setNotice(d.t('spineTopics.agent.pruned', { n: gone }));
    }
    else fail(d.say(res?.error));
  } catch (err) {
    if (mine !== d.requestRef.current) return;
    fail(d.say(thrownCode(err)));
  } finally {
    if (mine === d.requestRef.current) d.setRefreshing(false);
  }
}

/** The studio's reminder of the property offer (doc 213 §5 and §8.2), read once per vault and session. */
export function watchOffer(view: string, vaultId: string, setPendingOffer: Setter<{ vaultId: string; names: string[] } | null>): (() => void) | undefined {
  if (view !== 'dashboard' || !vaultId || OFFER_READ_THIS_SESSION.has(vaultId)) return;
  const live = { alive: true };
  void (async () => {
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'offer' }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
      if (!live.alive) return;
      if (!res?.success) { console.warn('[TopicStudio] property offer unavailable:', res?.error); return; }
      OFFER_READ_THIS_SESSION.add(vaultId);
      const names = (res.data?.properties ?? []).map(p => p.label);
      setPendingOffer(names.length > 0 ? { vaultId, names } : null);
    } catch (err) {
      // A reminder is a convenience: the doors work without it.
      console.warn('[TopicStudio] property offer failed:', err);
    }
  })();
  return () => { live.alive = false; };
}

/** The offer card's « choose », served once per click once the vault list is known. */
export function serveOpenAuto(d: {
  openAuto: { vaultId: string; at: number } | null;
  servedAuto: MutableRefObject<number>;
  vaultPhase: Phase;
  vaults: VaultRow[];
  pickVault: (id: string) => void;
  setStudioDoor: Setter<StudioDoorName>;
}): void {
  const { openAuto } = d;
  if (!openAuto || d.servedAuto.current === openAuto.at || d.vaultPhase !== 'ready') return;
  d.servedAuto.current = openAuto.at;
  if (!d.vaults.some(v => v.id === openAuto.vaultId)) {
    console.warn('[TopicStudio] the offered vault is not mounted:', openAuto.vaultId);
    return;
  }
  d.pickVault(openAuto.vaultId);
  d.setStudioDoor('auto');
}

export async function dismissAgentProposals(ids: number[], d: {
  vaultId: string; setActionError: Setter<string | null>; say: Say; load: Load; draftRef: MutableRefObject<Record<string, string>>;
}): Promise<void> {
  if (ids.length === 0) return;
  d.setActionError(null);
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.proposals({ vaultId: d.vaultId, op: 'dismiss', ids }), 'TOPIC_TIMEOUT');
    if (!res?.success) { d.setActionError(d.say(res?.error)); return; }
    await d.load(d.draftRef.current, true);
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
  }
}

export interface ApplyDeps {
  draftCount: number;
  applying: MutableRefObject<Promise<boolean> | null>;
  busy: boolean;
  vaultId: string;
  draft: Record<string, string>;
  setBusy: Setter<boolean>;
  setActionError: Setter<string | null>;
  setNotice: Setter<string | null>;
  setLastRun: Setter<LastRun | null>;
  setDraft: Setter<Record<string, string>>;
  setVerdicts: Setter<ModelVerdicts>;
  load: Load;
  say: Say;
  t: T;
}

async function runApply(d: ApplyDeps): Promise<boolean> {
  d.setBusy(true); d.setActionError(null); d.setNotice(null);
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.apply({
      vaultId: d.vaultId, assignments: Object.entries(d.draft).map(([filePath, topic]) => ({ filePath, topic })),
    }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
    if (!res?.success || !res.data) { d.setActionError(d.say(res?.error)); return false; }
    d.setLastRun({ runId: res.data.runId, moved: res.data.moved });
    d.setNotice(d.t('spineTopics.done.applied', { moved: res.data.files }));
    d.setDraft({}); d.setVerdicts({});
    await d.load({}, true);
    return true;
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
    return false;
  } finally {
    d.setBusy(false);
  }
}

/** Applies the corrections as one run. `true` once applied (or nothing to apply), `false` when refused. */
export function applyDraft(d: ApplyDeps): Promise<boolean> {
  if (d.draftCount === 0) return Promise.resolve(true);
  if (d.applying.current) return d.applying.current;
  if (d.busy) return Promise.resolve(false);
  const run = runApply(d);
  d.applying.current = run;
  const done = () => { if (d.applying.current === run) d.applying.current = null; };
  void run.then(done, done);
  return run;
}

export async function undoLastRun(d: {
  lastRun: LastRun | null; busy: boolean; vaultId: string; draft: Record<string, string>;
  setBusy: Setter<boolean>; setActionError: Setter<string | null>; setNotice: Setter<string | null>; setLastRun: Setter<LastRun | null>;
  load: Load; say: Say; t: T;
}): Promise<void> {
  if (!d.lastRun || d.busy) return;
  d.setBusy(true); d.setActionError(null);
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.undo({ vaultId: d.vaultId, runId: d.lastRun.runId }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
    if (!res?.success || !res.data) { d.setActionError(d.say(res?.error)); return; }
    d.setNotice(d.t('spineTopics.done.undone'));
    d.setLastRun(null);
    await d.load(d.draft, true);
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
  } finally {
    d.setBusy(false);
  }
}

export async function createStudioTopic(label: string, d: {
  topics: SpineTopicDTO[]; draft: Record<string, string>;
  setActionError: Setter<string | null>; setNotice: Setter<string | null>; setNamedBuiltins: Setter<ReadonlySet<string>>;
  onTopicsChanged?: () => void; load: Load; say: Say; t: T;
}): Promise<SpineTopicDTO | null> {
  d.setActionError(null);
  // A name already on screen IS that target (field 2026-10-21): « Pensée »
  // typed in French is the built-in THOUGHT shown « Pensée », never a second
  // « Pensée » made from the folded name.
  const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const same = d.topics.find(tp => fold(tp.label) === fold(label));
  if (same) {
    if (same.origin === 'system') d.setNamedBuiltins(prev => new Set(prev).add(same.id));
    return same;
  }
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.create({ label }), 'TOPIC_TIMEOUT');
    if (!res?.success || !res.data) { d.setActionError(d.say(res?.error)); return null; }
    const created = res.data;
    // Review F3: a name that folds onto a topic renamed since gives that topic
    // back (`existed`) under its other name. Said: nothing named « label » appears.
    if (created.existed && !sameName(created.label, label)) d.setNotice(d.t('spineStudio.nameTaken', { name: label, other: created.label }));
    if (created.origin === 'system') d.setNamedBuiltins(prev => new Set(prev).add(created.id));
    d.onTopicsChanged?.();
    await d.load(d.draft, true);
    return res.data;
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
    return null;
  }
}

export async function countRule(kind: RuleKind, match: string, topic: string, d: {
  vaultId: string; setRule: Setter<RuleState | null>; setActionError: Setter<string | null>; say: Say;
}): Promise<void> {
  d.setRule({ kind, match, topic, files: null, unreadable: 0 });
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId: d.vaultId, op: 'count', kind, match }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
    const files = res?.success ? res.data?.files : undefined;
    const unreadable = res?.data?.unreadable ?? 0;
    if (typeof files === 'number') d.setRule(r => (r && r.match === match ? { ...r, files, unreadable } : r));
    else d.setActionError(d.say(res?.error));
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
  }
}

export async function applyComposedRule(d: {
  rule: RuleState | null; busy: boolean; vaultId: string; draft: Record<string, string>;
  setBusy: Setter<boolean>; setActionError: Setter<string | null>; setNotice: Setter<string | null>;
  setLastRun: Setter<LastRun | null>; setRule: Setter<RuleState | null>; load: Load; say: Say; t: T;
}): Promise<void> {
  const { rule } = d;
  if (!rule || d.busy || !rule.topic) return;
  d.setBusy(true); d.setActionError(null); d.setNotice(null);
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.apply({ vaultId: d.vaultId, rules: [{ kind: rule.kind, match: rule.match, topic: rule.topic }] }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
    if (!res?.success || !res.data) { d.setActionError(d.say(res?.error)); return; }
    d.setLastRun({ runId: res.data.runId, moved: res.data.moved });
    d.setNotice(d.t('spineTopics.done.applied', { moved: res.data.files }));
    d.setRule(null);
    await d.load(d.draft, true);
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
  } finally {
    d.setBusy(false);
  }
}

/** A run left behind keeps calling — and billing — the model: closing the panel sends `stop`. */
export function stopLeftRun(askRunning: MutableRefObject<{ vaultId: string } | null>): void {
  const running = askRunning.current;
  if (!running) return;
  window.mnemo.spineTopics.askModel({ vaultId: running.vaultId, op: 'stop' })
    .catch((err: unknown) => console.warn('[TopicStudio] could not stop the model on close:', err));
}

export async function estimateAsk(d: {
  cards: SpineTopicCard[]; vaultId: string; setActionError: Setter<string | null>; setAsk: Setter<AskState>; say: Say;
}): Promise<void> {
  const paths = undecidedPaths(d.cards);
  if (paths.length === 0) return;
  d.setActionError(null);
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.askModel({ vaultId: d.vaultId, op: 'estimate', filePaths: paths }), 'TOPIC_TIMEOUT');
    if (!res?.success) { d.setActionError(d.say(res?.error)); return; }
    d.setAsk({ phase: 'confirm', calls: res.data?.calls ?? 0, startedAt: 0, paths });
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
  }
}

/** The notice a model run leaves: what it answered, and the calls that failed. */
function askNotice(data: { verdicts?: ModelVerdicts; unanswered?: number; failedCalls?: number; lastError?: string | null }, answered: number, t: T): string {
  const failed = data.failedCalls ?? 0;
  return t('spineTopics.model.result', { answered, unanswered: data.unanswered ?? 0 })
    + (failed > 0
      ? ` · ${data.lastError
        ? t('spineTopics.model.failedWhy', { n: failed, reason: data.lastError })
        : t('spineTopics.model.failed', { n: failed })}`
      : '');
}

export async function runModelAsk(d: {
  ask: AskState; vaultId: string; askRunning: MutableRefObject<{ vaultId: string } | null>;
  setAsk: Setter<AskState>; setNow: Setter<number>; setActionError: Setter<string | null>; setNotice: Setter<string | null>;
  setVerdicts: Setter<ModelVerdicts>; say: Say; t: T;
}): Promise<void> {
  const paths = d.ask.paths;
  d.setAsk(a => ({ ...a, phase: 'running', startedAt: Date.now() }));
  d.askRunning.current = { vaultId: d.vaultId };
  d.setNow(Date.now());
  d.setActionError(null); d.setNotice(null);
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.askModel({ vaultId: d.vaultId, op: 'run', filePaths: paths }), 'TOPIC_TIMEOUT', modelCeiling(d.ask.calls));
    // The run answered: main has already let go of it, nothing to stop.
    d.askRunning.current = null;
    if (!res?.success || !res.data) { d.setActionError(d.say(res?.error)); return; }
    const got = res.data.verdicts ?? {};
    d.setVerdicts(v => ({ ...v, ...got }));
    const answered = Object.keys(got).length;
    d.setNotice(askNotice(res.data, answered, d.t));
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
  } finally {
    // Whatever ended the wait (an answer, a refusal, the screen's deadline),
    // nothing must keep calling behind it.
    if (d.askRunning.current) {
      window.mnemo.spineTopics.askModel({ vaultId: d.vaultId, op: 'stop' })
        .catch((err: unknown) => console.warn('[TopicStudio] could not stop the model:', err));
    }
    d.askRunning.current = null;
    d.setAsk({ phase: 'idle', calls: 0, startedAt: 0, paths: [] });
  }
}

export async function stopModelAsk(d: { vaultId: string; setActionError: Setter<string | null>; say: Say }): Promise<void> {
  try {
    await withDeadlineCode(window.mnemo.spineTopics.askModel({ vaultId: d.vaultId, op: 'stop' }), 'TOPIC_TIMEOUT');
  } catch (err) {
    d.setActionError(d.say(thrownCode(err)));
  }
}
