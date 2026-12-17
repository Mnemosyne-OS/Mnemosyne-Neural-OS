// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcriptLearn — the orb learns a sound-alike from the person's own repair
 * (doc 158 §23.4). No model, no cost.
 *
 * The static corrector (transcriptFix) knows the names of the windows and
 * apps; it cannot know how THIS person says them, nor the names nobody listed.
 * The person teaches it without doing anything new: the orb answers « Ouvre à
 * classe » as a question, the person says « Ouvre Atlas » right after, and it
 * acts. The two sentences share their start and end; the middles are the
 * garble and the name (`repairOf`). The pair is noted; from the SECOND time
 * the same pair is seen, it is applied (`LEARN_AFTER`).
 *
 * 🚨 What makes it safe, three locks:
 *   1. The two middles must SOUND alike (same key, distance and first sound as
 *      the static corrector): « ouvre la météo » then « ouvre Atlas » is a change of mind,
 *      not a repair, and teaches nothing.
 *   2. A rule seen once is only noted, never applied.
 *   3. An applied rule goes through the same route guard as the static
 *      corrector (`correctTranscript`): kept only when a sentence the orb would
 *      answer as a question becomes one it acts on.
 *
 * Learned rules live apart from the person's own « Corrections d'écoute »
 * (sttCorrections), which apply everywhere with no guard. Visible, counted and
 * removable in Réglages › Voix › Corrections apprises.
 *
 * @module components/shell/voice/transcriptLearn
 */
import { allowed, distance, fixTranscript, fold, phoneticKey, type Entry, type RouteOf, type TranscriptFix } from './transcriptFix';

export const STT_LEARNED_KEY = 'mnemo:stt_learned';
/** Fired on window after every write, so an open settings page shows the change. */
export const STT_LEARNED_EVENT = 'mnemo:stt-learned-changed';
/** A pair applies from this many repairs on. */
export const LEARN_AFTER = 2;
/** A repair follows the miss within this delay. */
export const REPAIR_WINDOW_MS = 90_000;
/** Kept rules; past it the oldest pending one goes first. */
export const LEARNED_MAX = 100;
/** A garble and its name are a few words, never a sentence. */
const REPAIR_MAX_WORDS = 3;
const TEXT_MAX = 80;

export interface LearnedRule {
  /** What Whisper wrote. */
  from: string;
  /** What the person meant, as written in the sentence that acted. */
  to: string;
  /** How many repairs taught it. */
  seen: number;
  /** How many times it corrected a sentence. */
  used: number;
  /** Last time it was seen or used (ms). 0 when unknown. */
  lastAt: number;
}

interface Token { word: string; folded: string; start: number; end: number }

function tokensOf(text: string): Token[] {
  return [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)].map((m) => {
    const start = m.index ?? 0;
    return { word: m[0], folded: fold(m[0]), start, end: start + m[0].length };
  }).filter((t) => t.folded.length > 0);
}

const ruleKey = (from: string, to: string): string => `${fold(from)}→${fold(to)}`;

/** A heard sentence, as routed. */
export interface Heard { text: string; at: number }

/**
 * The garble and the name when `cur` repairs `prev`: same start and end, a
 * different middle of one to three words on each side that sounds alike. Null
 * otherwise. A leading assistant name (« Irina, ouvre Atlas ») is not part of
 * the comparison.
 */
export function repairOf(prev: Heard, cur: Heard, assistantName?: string | null, lang = 'fr'): { from: string; to: string } | null {
  if (!(cur.at >= prev.at) || cur.at - prev.at > REPAIR_WINDOW_MS) return null;
  const name = assistantName ? fold(assistantName) : '';
  const strip = (ts: Token[]): Token[] => (name && ts[0]?.folded === name ? ts.slice(1) : ts);
  const a = strip(tokensOf(prev.text));
  const b = strip(tokensOf(cur.text));
  let p = 0;
  while (p < a.length && p < b.length && a[p]?.folded === b[p]?.folded) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s]?.folded === b[b.length - 1 - s]?.folded) s++;
  const fromT = a.slice(p, a.length - s);
  const toT = b.slice(p, b.length - s);
  const f0 = fromT[0], f1 = fromT[fromT.length - 1], t0 = toT[0], t1 = toT[toT.length - 1];
  if (!f0 || !f1 || !t0 || !t1 || fromT.length > REPAIR_MAX_WORDS || toT.length > REPAIR_MAX_WORDS) return null;
  const from = prev.text.slice(f0.start, f1.end);
  const to = cur.text.slice(t0.start, t1.end);
  if (fold(from) === fold(to) || from.length > TEXT_MAX || to.length > TEXT_MAX) return null;
  const kf = phoneticKey(from, lang);
  const kt = phoneticKey(to, lang);
  // Same floor as the static vocabulary: a 3-sound garble (« classe ») would fire on ordinary speech.
  if (kf.length < 4) return null;
  const max = allowed(kt.length);
  if (max < 0 || kf[0] !== kt[0] || distance(kf, kt, max) > max) return null;
  return { from, to };
}

const isCount = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min;
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= TEXT_MAX;

/** The rules a stored value carries: unreadable rows dropped, one row per pair, the cap kept. */
export function normalizeLearned(raw: unknown): LearnedRule[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, LearnedRule>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (!isText(o.from) || !isText(o.to) || !isCount(o.seen, 1)) continue;
    const rule: LearnedRule = {
      from: o.from.trim(), to: o.to.trim(), seen: o.seen,
      used: isCount(o.used, 0) ? o.used : 0,
      lastAt: typeof o.lastAt === 'number' && Number.isFinite(o.lastAt) && o.lastAt > 0 ? o.lastAt : 0,
    };
    if (fold(rule.from) === fold(rule.to)) continue;
    const key = ruleKey(rule.from, rule.to);
    const had = byKey.get(key);
    if (!had || rule.seen > had.seen) byKey.set(key, rule);
  }
  return capped([...byKey.values()]);
}

/** At most LEARNED_MAX: pending rules leave before applied ones, the oldest first. */
function capped(rules: LearnedRule[]): LearnedRule[] {
  if (rules.length <= LEARNED_MAX) return rules;
  const order = [...rules].sort((x, y) =>
    Number(x.seen >= LEARN_AFTER) - Number(y.seen >= LEARN_AFTER) || x.lastAt - y.lastAt);
  const drop = new Set(order.slice(0, rules.length - LEARNED_MAX));
  return rules.filter((r) => !drop.has(r));
}

export function readLearned(): LearnedRule[] {
  try { return normalizeLearned(JSON.parse(localStorage.getItem(STT_LEARNED_KEY) || '[]')); }
  catch (e) { console.warn('[stt] learned corrections unreadable, none applied:', e); return []; }
}

/** True when written. An open settings page hears the change. */
export function writeLearned(rules: readonly LearnedRule[]): boolean {
  try {
    localStorage.setItem(STT_LEARNED_KEY, JSON.stringify(normalizeLearned(rules)));
  } catch (e) {
    console.warn('[stt] learned corrections not saved:', e);
    return false;
  }
  try { window.dispatchEvent(new Event(STT_LEARNED_EVENT)); }
  catch (e) { console.warn('[stt] learned corrections change not announced:', e); }
  return true;
}

/** One more repair of this pair: counted, or added. */
export function noteRepair(rules: readonly LearnedRule[], repair: { from: string; to: string }, now: number): { rules: LearnedRule[]; rule: LearnedRule } {
  const key = ruleKey(repair.from, repair.to);
  const had = rules.find((r) => ruleKey(r.from, r.to) === key);
  const rule: LearnedRule = had
    ? { ...had, seen: had.seen + 1, lastAt: now }
    : { from: repair.from, to: repair.to, seen: 1, used: 0, lastAt: now };
  const next = had ? rules.map((r) => (r === had ? rule : r)) : [...rules, rule];
  return { rules: capped(next), rule };
}

/** The pair removed (the person's « forget it »). */
export function removeLearned(rules: readonly LearnedRule[], from: string, to: string): LearnedRule[] {
  const key = ruleKey(from, to);
  return rules.filter((r) => ruleKey(r.from, r.to) !== key);
}

/**
 * Every applicable rule (seen LEARN_AFTER times) replaced in the text, word
 * for word, accents and case ignored; longest garble first. Two rules taking
 * the same garble to different names correct nothing: a tie is not a choice.
 */
export function applyLearned(text: string, rules: readonly LearnedRule[]): { text: string; fixes: TranscriptFix[] } {
  const ready = rules.filter((r) => r.seen >= LEARN_AFTER);
  if (!ready.length) return { text, fixes: [] };
  const targets = new Map<string, Set<string>>();
  for (const r of ready) {
    const k = fold(r.from);
    const set = targets.get(k) ?? new Set<string>();
    set.add(r.to);
    targets.set(k, set);
  }
  const usable = ready
    .filter((r) => targets.get(fold(r.from))?.size === 1)
    .map((r) => ({ rule: r, words: tokensOf(r.from).map((t) => t.folded) }))
    .filter((x) => x.words.length > 0)
    .sort((x, y) => y.words.length - x.words.length);
  const tokens = tokensOf(text);
  const edits: Array<{ start: number; end: number; to: string; from: string }> = [];
  const taken = new Set<number>();
  for (const { rule, words } of usable) {
    for (let i = 0; i + words.length <= tokens.length; i++) {
      if (words.some((w, j) => taken.has(i + j) || tokens[i + j]?.folded !== w)) continue;
      const first = tokens[i];
      const last = tokens[i + words.length - 1];
      if (!first || !last) continue;
      for (let j = 0; j < words.length; j++) taken.add(i + j);
      edits.push({ start: first.start, end: last.end, to: rule.to, from: text.slice(first.start, last.end) });
    }
  }
  if (!edits.length) return { text, fixes: [] };
  edits.sort((x, y) => x.start - y.start);
  let out = text;
  for (const e of [...edits].reverse()) out = out.slice(0, e.start) + e.to + out.slice(e.end);
  return { text: out, fixes: edits.map((e) => ({ from: e.from, to: e.to })) };
}

/** The rules a kept correction used, counted once more. */
export function markUsed(rules: readonly LearnedRule[], fixes: readonly TranscriptFix[], now: number): LearnedRule[] {
  const keys = new Set(fixes.map((f) => ruleKey(f.from, f.to)));
  return rules.map((r) => (keys.has(ruleKey(r.from, r.to)) ? { ...r, used: r.used + 1, lastAt: now } : r));
}

/**
 * The learned rules, then the names of the vocabulary, applied to a sentence,
 * kept only when that changes what the orb does (the guard of
 * `correctForRouting`). `learned` lists what came from the learned rules, to
 * count them and say so in the journal. Null: keep what Whisper wrote.
 */
export function correctTranscript(
  text: string, vocab: readonly Entry[], rules: readonly LearnedRule[], routeOf: (s: string) => RouteOf,
): { text: string; fixes: TranscriptFix[]; learned: TranscriptFix[] } | null {
  const learned = applyLearned(text, rules);
  const both = fixTranscript(learned.text, vocab);
  if (!learned.fixes.length && !both.fixes.length) return null;
  const before = routeOf(text);
  if (before.kind !== 'ask' || before.acts) return null;
  const acts = (s: string): boolean => { const r = routeOf(s); return r.kind !== 'ask' || r.acts; };
  if (acts(both.text)) return { text: both.text, fixes: both.fixes, learned: learned.fixes };
  if (!learned.fixes.length) return null;
  // The learned rule alone, then the names alone: one of the two may be what broke the other.
  if (both.fixes.length && acts(learned.text)) return { text: learned.text, fixes: [], learned: learned.fixes };
  const names = fixTranscript(text, vocab);
  return names.fixes.length && acts(names.text) ? { text: names.text, fixes: names.fixes, learned: [] } : null;
}
