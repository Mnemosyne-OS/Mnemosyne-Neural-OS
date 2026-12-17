// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { starterChips, completeStarter, isOwnSentence, withPendingStarter } from './starterChips';
import { interpretVoice } from '../components/shell/voice/voiceCommands';
import fr from '../i18n/locales/fr.json';

/** The real French strings, so the test proves the chips' sentences take their routes. */
function tFr(key: string, vars?: Record<string, string | number>): string {
  let v: unknown = fr;
  for (const part of key.split('.')) v = (v as Record<string, unknown> | undefined)?.[part];
  let s = typeof v === 'string' ? v : key;
  for (const [k, val] of Object.entries(vars ?? {})) s = s.replace(`{{${k}}}`, String(val));
  return s;
}

const ids = (c: ReturnType<typeof starterChips>) => c.map(x => x.id);

describe('starterChips', () => {
  it('offers the image chip only when the task engine is known to be installed', () => {
    expect(ids(starterChips({ t: tFr, assistantName: 'Irina', tasksReady: true, locale: 'fr' }))).toEqual(['weather', 'day', 'memory', 'task', 'image']);
    expect(ids(starterChips({ t: tFr, assistantName: 'Irina', tasksReady: false, locale: 'fr' }))).not.toContain('image');
    expect(ids(starterChips({ t: tFr, assistantName: 'Irina', tasksReady: null, locale: 'fr' }))).not.toContain('image');
  });

  it('outside the languages the routes read, only the chips that still work are offered', () => {
    expect(ids(starterChips({ t: tFr, assistantName: 'Irina', tasksReady: true, locale: 'de' }))).toEqual(['memory', 'image']);
  });

  it('each chip, finished, takes the route it promises (fr)', () => {
    const chips = starterChips({ t: tFr, assistantName: 'Irina', tasksReady: true, locale: 'fr' });
    const byId = Object.fromEntries(chips.map(c => [c.id, c]));
    const route = (s: string) => interpretVoice(s, [], undefined, undefined, undefined, 'Irina');
    const w = byId.weather!; const task = byId.task!; const img = byId.image!; const day = byId.day!;
    expect(w.kind === 'complete' && route(completeStarter(w.prefix, 'Lyon'))).toEqual({ kind: 'weather', place: 'Lyon' });
    expect(task.kind === 'complete' && route(completeStarter(task.prefix, 'acheter du pain')).kind).toBe('task');
    expect(img.kind === 'complete' && route(completeStarter(img.prefix, 'un chat sur la lune')).kind).toBe('hermes');
    expect(day.kind === 'send' && route(day.text).kind).toBe('ask');
  });

  it('the written chat offers only what it can route today', () => {
    expect(ids(starterChips({ t: tFr, assistantName: 'Irina', tasksReady: true, locale: 'fr', surface: 'chat' }))).toEqual(['day', 'memory', 'image']);
  });

  it('the label never names an engine', () => {
    for (const c of starterChips({ t: tFr, assistantName: 'Irina', tasksReady: true, locale: 'fr' })) expect(c.label).not.toMatch(/hermes/i);
  });
});

describe('withPendingStarter — what a chip waiting for its ending sends', () => {
  const MEMORY = 'Que dit ma mémoire sur';
  it('a question of its own is sent as is; a subject, a place or a task finishes the chip', () => {
    expect(withPendingStarter(MEMORY, 'Est-ce que tu peux m’aider ?')).toBe('Est-ce que tu peux m’aider ?');
    expect(withPendingStarter(MEMORY, 'tout')).toBe(`${MEMORY} tout`);
    expect(withPendingStarter('Ajoute une tâche :', 'rappeler Léa demain à 10 h pour le devis')).toBe('Ajoute une tâche : rappeler Léa demain à 10 h pour le devis');
  });
  it('🚨 a short ending said rising (« ? » from Whisper) is still the ending', () => {
    expect(withPendingStarter(MEMORY, 'le projet Atlas ?')).toBe(`${MEMORY} le projet Atlas ?`);
  });
  it('🚨 the chip said whole is not given its start twice (log 15/10: « La météo à La météo à Caracas »)', () => {
    expect(withPendingStarter('La météo à', 'La météo à Caracas')).toBe('La météo à Caracas');
  });
  it('nothing waiting: the words as heard', () => {
    expect(withPendingStarter(null, 'Ouvre Atlas')).toBe('Ouvre Atlas');
  });
});

describe('isOwnSentence — what is never glued to a chip', () => {
  it('a question of its own is sent as is; a subject, a place or a task is the ending', () => {
    expect(isOwnSentence('Est-ce que tu peux m’aider ?')).toBe(true);
    expect(isOwnSentence('Lyon ?')).toBe(false);
    expect(isOwnSentence('tout')).toBe(false);
    expect(isOwnSentence('Lyon')).toBe(false);
    expect(isOwnSentence('rappeler Léa demain à 10 h pour le devis')).toBe(false);
  });
});
