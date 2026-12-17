// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The real orb turns, replayed with learned words (doc 207 §14.7).
 *
 * 🚨 The turns are the person's private speech. They live OUTSIDE the repo
 * (`MNEMO_TURNS_TSV`), and so does the confirmation oracle (`MNEMO_ORACLE`):
 * which window and which word a person would have confirmed for each flag.
 * Nothing here prints a sentence; the detail goes to `MNEMO_TURNS_OUT`, a
 * file the caller keeps outside the repo too. Skipped without the turns.
 *
 * The replay is in day order: a word is learned at its flag and only the
 * turns AFTER it count, so no turn is scored on the word it taught.
 */
import { describe, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { interpretVoice, type VoiceActionItem } from './voiceCommands';
import { builtinEntries, cartridgeLabel, withLearnedWords, type LearnedWord } from '../../../lib/intentCatalogue';
import { buildEntry, type IntentEntry } from '../../../lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary, labelVocabulary } from '../../../lib/intentDescription';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { candidateWords, checkLearnedWord } from '../../../lib/learnedVocabulary';
import { correctTranscript } from './transcriptLearn';
import { PRODUCT_NAMES, vocabularyOf } from './transcriptFix';
import { driveCandidate } from './orbDriveRoute';

const TURNS = process.env.MNEMO_TURNS_TSV ?? '';
const D1 = process.env.MNEMO_D1_RESULTS ?? '';
const ORACLE = process.env.MNEMO_ORACLE ?? '';
const PLANNER_OK = process.env.MNEMO_PLANNER_OK ?? '';
const OUT = process.env.MNEMO_TURNS_OUT ?? '';
const THRESHOLD = 0.8;
const APPS_DIR = path.resolve(__dirname, '../../../../../../..');
const DOCK: VoiceActionItem[] = ALL_BUILTIN_ITEMS.map((a) => ({ id: a.id, label: a.label }));

/** Every cartridge of the repo, as installed: Tony's own shelf is not known here. */
function shelf(): IntentEntry[] {
  const out = builtinEntries('fr');
  for (const dir of fs.readdirSync(APPS_DIR).sort()) {
    const file = path.join(APPS_DIR, dir, 'mnemo-plugin.json');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    out.push(buildEntry({
      id: `cartridge:${dir}`, label: cartridgeLabel(manifest, dir), icon: '🧩', kind: 'installed', appId: dir,
      labelVocabulary: labelVocabulary(cartridgeLabel(manifest, dir)),
      vocabulary: keywordVocabulary(manifest), description: descriptionVocabulary(manifest, 'fr'),
    }));
  }
  return out;
}

/**
 * What the orb does with a heard sentence: the static sound-alike corrector
 * first (doc 158 §23.3, as VoiceAssistant runs it, same vocabulary), then the
 * router. The person's learned repairs (§23.4) cannot be replayed: the turns
 * carry no time, and a repair is two sentences within 90 s.
 */
const route = (text: string, cat: readonly IntentEntry[]) => {
  const routeOf = (s: string) => interpretVoice(s, DOCK, undefined, cat, undefined, 'Irina') as { kind: string; id?: string; op?: string };
  const vocab = vocabularyOf([...DOCK.map((w) => w.label), ...cat.map((e) => e.label), 'Irina', ...PRODUCT_NAMES], 'fr');
  const fixed = correctTranscript(text, vocab, [], (s) => {
    const r = routeOf(s);
    return { kind: r.kind, acts: driveCandidate(s, r as Parameters<typeof driveCandidate>[1], 'Irina') !== null };
  });
  const v = routeOf(fixed ? fixed.text : text);
  return { kind: v.kind, id: v.id ?? v.op ?? '', fixed: fixed !== null };
};

describe.skipIf(!TURNS || !fs.existsSync(TURNS))('real turns, learned words', () => {
  it('replays the turns in day order', () => {
    const base = shelf();
    const rows = fs.readFileSync(TURNS, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => {
      const [day, router, who, quoted] = l.split('\t');
      return { day: day ?? '', router: router ?? '', who: who ?? '', text: (quoted ?? '').replace(/^«|»$/g, '') };
    });
    const d1 = D1 && fs.existsSync(D1) ? JSON.parse(fs.readFileSync(D1, 'utf8')) as Array<{ d1: string; conf: number; router: string }> : [];
    const oracle = ORACLE && fs.existsSync(ORACLE) ? JSON.parse(fs.readFileSync(ORACLE, 'utf8')) as Record<string, { target: string; word: string } | null> : {};
    const plannerOk = new Set(PLANNER_OK && fs.existsSync(PLANNER_OK) ? JSON.parse(fs.readFileSync(PLANNER_OK, 'utf8')) as string[] : []);

    const baseline = rows.map((r) => route(r.text, base));
    const isFlag = (i: number) => baseline[i]?.kind === 'ask' && d1[i] !== undefined && d1[i]!.d1 !== 'chat' && d1[i]!.conf >= THRESHOLD;

    const learned: LearnedWord[] = [];
    const decisions: Array<{ i: number; word: string; target: string; result: string; by?: string }> = [];
    const after: Array<{ kind: string; id: string }> = [];
    rows.forEach((r, i) => {
      const cat = withLearnedWords(base, learned, 'fr').entries;
      after.push(route(r.text, cat));
      const o = oracle[String(i)];
      if (!isFlag(i) || !o) return;
      const check = checkLearnedWord({ word: o.word, lang: 'fr', target: o.target, base, learned, widgets: DOCK, noSentences: [] });
      decisions.push({ i, word: o.word, target: o.target, result: check.ok ? 'ok' : check.why, ...(!check.ok && check.by ? { by: check.by } : {}) });
      if (check.ok) learned.push({ id: `w${i}`, word: o.word, term: check.term, lang: 'fr', target: o.target, targetLabel: '', entryId: String(i), sentence: r.text, at: i });
    });

    const changed = rows.map((r, i) => ({ i, text: r.text, before: baseline[i]!, now: after[i]!, planner: plannerOk.has(r.text.trim()), flag: isFlag(i) }))
      .filter((x) => x.before.kind !== x.now.kind || x.before.id !== x.now.id);
    // The ceiling: the same words known from the first day (not a result, an upper bound).
    const all = withLearnedWords(base, learned, 'fr').entries;
    const ceiling = rows.filter((r, i) => { const n = route(r.text, all); return n.kind !== baseline[i]!.kind || n.id !== baseline[i]!.id; }).length;
    const candidates = rows.map((r, i) => (isFlag(i) ? { i, text: r.text, words: candidateWords(r.text, 'fr', base).map((w) => w.word) } : null)).filter(Boolean);
    if (OUT) fs.writeFileSync(OUT, JSON.stringify({ decisions, changed, candidates }, null, 1));
    const count = (k: string) => baseline.filter((b) => b.kind === k).length;
    console.log(`fixedByCorrector=${baseline.filter((b) => b.fixed).length}`);
    console.log(`turns=${rows.length} baselineAsk=${count('ask')} flags=${rows.filter((_, i) => isFlag(i)).length} oracle=${Object.values(oracle).filter(Boolean).length} learned=${learned.length} refused=${decisions.filter((d) => d.result !== 'ok').length} changed=${changed.length} changedPlannerOk=${changed.filter((c) => c.planner).length} ceiling=${ceiling}`);
  });
});
