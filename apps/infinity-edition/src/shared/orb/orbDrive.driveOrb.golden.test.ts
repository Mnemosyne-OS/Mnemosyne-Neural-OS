// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * driveOrb, pinned before it is split (CONVENTIONS §4.3).
 *
 * Every dependency is a recorder: the app list, the planner (answers queued,
 * or a throw), the step runner (outcomes queued, each may move the clock),
 * warm, the recipe book (recall / remember / forget) and the wider search.
 * The clock is a counter that moves on every read. What is recorded is the
 * answer, then every call made, in order, with its arguments (whole prompts
 * included) and every console line. Each case is played twice.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { driveOrb, DRIVE_TOTAL_MS, type DriveApp, type DriveDeps, type DriveRequest, type DriveStep } from './orbDrive';
import { capabilityVocabulary } from './orbCapabilities';

const ATLAS: DriveApp = {
  cartridgeId: '@mnemosyne-plugins/mnemo-atlas', name: 'Atlas', open: false,
  guide: 'focus first, rotate LAST.',
  actions: [
    { id: 'focus', summary: 'Show one structure.', effect: 'write', params: { structure: { type: 'string', description: 'A name (heart).' } }, required: ['structure'] },
    { id: 'rotate', summary: 'Turn the camera.', effect: 'write', params: { speed: { type: 'string', description: 'How fast.', enum: ['slow', 'normal', 'fast'] } }, required: [] },
    { id: 'render', summary: 'Draw a picture.', effect: 'spend', params: {}, required: [] },
  ],
};
const STUDIO: DriveApp = {
  cartridgeId: '@mnemosyne-plugins/artisan-studio', name: 'Vitrine Studio', open: true,
  actions: [{ id: 'scenes', summary: 'The scenes.', effect: 'read', params: {}, required: [] }],
};
const BOARD: DriveApp = {
  cartridgeId: '@mnemosyne/board', name: 'Mnemosyne board', open: true,
  actions: [{ id: 'windows', summary: 'The windows.', effect: 'read', params: {}, required: [] }],
};
const PLAIN: DriveApp = { cartridgeId: '@x/plain', name: 'Plain', open: false, actions: [] };
const AGENDA: DriveApp = {
  cartridgeId: '@mnemosyne/agenda', name: 'Agenda', open: true,
  actions: [
    { id: 'add', summary: 'Put an appointment.', effect: 'write', params: { title: { type: 'string', description: 'What.' }, day: { type: 'string', description: 'When.' } }, required: ['title'] },
    { id: 'move', summary: 'Move one.', effect: 'write', params: { event: { type: 'string', description: 'Which.' }, day: { type: 'string', description: 'When.' } }, required: ['event'] },
  ],
};
const PLAYER_MANIFEST = {
  name: '@x/player', displayName: 'Player', keywords: ['youtube', 'playlist'],
  voiceCommands: { fr: ['joue ma musique', 'mets ma playlist Jazz du dimanche'] },
  agentActions: [{ id: 'playMusic', summary: 'Play the person\'s folder.' }],
};
const PLAYER: DriveApp = {
  cartridgeId: '@x/player', name: 'Player', open: false,
  actions: [{ id: 'playMusic', summary: 'Play the person\'s folder.', effect: 'write', params: {}, required: [] }],
  vocabulary: capabilityVocabulary(PLAYER_MANIFEST as unknown as Record<string, unknown>),
};
const CORRECTS = { cartridgeId: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste' }, wrote: { title: 'dentiste', start: '2026-10-29T09:00:00.000Z' }, by: ['move'] };

type RunOutcome = { ok: true; result?: unknown; advance?: number } | { ok: false; error: string; detail?: string; advance?: number };
interface Case {
  req: DriveRequest;
  apps?: DriveApp[];
  listFails?: boolean;
  /** Planner answers in order; a value starting with THROW: throws its rest. */
  plans?: string[];
  runs?: RunOutcome[];
  /** Which optional deps exist. */
  warm?: 'ok' | 'rejects';
  recall?: { steps: DriveStep[]; say: string } | 'none';
  book?: boolean;
  elsewhere?: 'ok' | 'throws';
}

const plan = (steps: unknown[], say = 'Fait.', ask?: string): string => JSON.stringify({ steps, say, ...(ask ? { ask } : {}) });
const focus = { app: 'Atlas', action: 'focus', args: { structure: 'heart' } };
const rotate = { app: 'Atlas', action: 'rotate', args: { speed: 'fast' } };
const refused = (detail?: string): RunOutcome => ({ ok: false, error: 'AMBIGUOUS', ...(detail ? { detail } : {}) });
const ALL = [BOARD, ATLAS, STUDIO, PLAIN];

const CASES: Record<string, Case> = {
  'the list fails': { req: { text: 'Atlas, fais tourner le cœur' }, listFails: true },
  'no app, no wider search': { req: { text: 'ouvre mes notes et range-les' }, apps: [BOARD, ATLAS, { ...STUDIO, open: false }, PLAIN] },
  'no app, the wider search answers': { req: { text: 'ouvre mes notes et range-les' }, apps: [BOARD, ATLAS, { ...STUDIO, open: false }, PLAIN], elsewhere: 'ok' },
  'no app, the wider search throws': { req: { text: 'ouvre mes notes et range-les' }, apps: [BOARD, ATLAS, { ...STUDIO, open: false }, PLAIN], elsewhere: 'throws' },
  'plans once, runs in order, remembers': { req: { text: 'ouvre Atlas et fais tourner le cœur', lang: 'fr' }, plans: [plan([focus, rotate], 'Le cœur tourne.')], warm: 'ok', recall: 'none', book: true },
  'warm rejects': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate])], warm: 'rejects' },
  'a recipe replays': {
    req: { text: 'Atlas, fais tourner le cœur' },
    recall: { steps: [{ cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: { speed: 'slow' } }], say: 'Encore.' }, book: true,
  },
  'a stale recipe is forgotten, then planned': {
    req: { text: 'Atlas, fais tourner le cœur' },
    recall: { steps: [{ cartridgeId: ATLAS.cartridgeId, action: 'explode', args: {} }], say: 'Non.' }, book: true, plans: [plan([rotate])],
  },
  'the planner throws': { req: { text: 'Atlas, fais tourner le cœur' }, plans: ['THROW:model offline'] },
  'a bad plan': { req: { text: 'Atlas, fais tourner le cœur' }, plans: ['I would rotate it.'] },
  'a spend step': { req: { text: 'Atlas, dessine le cœur' }, plans: [plan([{ app: 'Atlas', action: 'render' }])] },
  'a detail is asked': { req: { text: 'Atlas, montre un organe' }, plans: [plan([], '', 'Lequel ?')] },
  'no round left to ask': {
    req: { text: 'Atlas, montre un organe', answers: [{ ask: 'a', answer: '1' }, { ask: 'b', answer: '2' }, { ask: 'c', answer: '3' }, { ask: 'd', answer: '4' }] },
    plans: [plan([], '', 'Lequel ?')], book: true, recall: 'none',
  },
  'an answered detail runs and keeps no recipe': {
    req: { text: 'Atlas, montre un organe', answers: [{ ask: 'Lequel ?', answer: 'le cœur' }] }, plans: [plan([focus])], book: true, recall: 'none',
  },
  'no steps, nothing found': { req: { text: 'Atlas, fais un café' }, plans: [plan([])], elsewhere: 'ok' },
  'no steps from a found app, the wider search goes with it': { req: { text: 'joue ma musique' }, apps: [BOARD, PLAYER], plans: [plan([])], elsewhere: 'ok', warm: 'ok' },
  'a found app is never warmed': { req: { text: 'joue ma musique' }, apps: [BOARD, PLAYER], plans: [plan([{ app: 'Player', action: 'playMusic' }])], warm: 'ok' },
  'a correction runs its allowed action only': {
    req: { text: 'non, vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, apps: [BOARD, AGENDA],
    plans: [plan([{ app: AGENDA.cartridgeId, action: 'move', args: { event: 'dentiste', day: 'vendredi' } }])], book: true, recall: 'none',
  },
  'a correction that adds is refused': {
    req: { text: 'non, vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, apps: [BOARD, AGENDA],
    plans: [plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste' } }])],
  },
  'defaults fill a step and keep no recipe': {
    req: { text: 'Atlas, fais tourner le cœur', defaults: [{ cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: { speed: 'slow' } }] },
    plans: [plan([{ app: 'Atlas', action: 'rotate' }])], book: true, recall: 'none',
  },
  'a refusal is repaired': {
    req: { text: 'Atlas, affiche les poumons' }, plans: [plan([{ app: 'Atlas', action: 'focus', args: { structure: 'lung' } }]), plan([{ app: 'Atlas', action: 'focus', args: { structure: 'left lung' } }], 'Le poumon gauche.')],
    runs: [refused('left lung, right lung'), { ok: true }], book: true, recall: 'none',
  },
  'a repair with no new say keeps the first': {
    req: { text: 'Atlas, affiche les poumons' }, plans: [plan([focus, rotate], 'Premier.'), JSON.stringify({ steps: [rotate] })],
    runs: [{ ok: true }, refused(), { ok: true }],
  },
  'a refused recipe is forgotten, then repaired': {
    req: { text: 'Atlas, fais tourner le cœur' },
    recall: { steps: [{ cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: { speed: 'slow' } }], say: 'Encore.' }, book: true,
    plans: [plan([rotate])], runs: [refused(), { ok: true }],
  },
  'a refusal told to the person is not repaired': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate])], runs: [refused('TO_PERSON: Ouvre d\'abord un modèle.')] },
  'the repair planner throws': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate]), 'THROW:busy'], runs: [refused('no')] },
  'the repair plan is bad': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate]), 'nope'], runs: [refused('no')] },
  'the repair plan is empty': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate]), plan([])], runs: [refused('no')] },
  'the repair fails again': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate]), plan([focus])], runs: [refused('no'), refused('still no')] },
  'no time left to repair': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate])], runs: [{ ok: false, error: 'AMBIGUOUS', advance: DRIVE_TOTAL_MS - 5_000 }] },
  'a repaired correction held to its actions': {
    req: { text: 'non, vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, apps: [BOARD, AGENDA],
    plans: [plan([{ app: AGENDA.cartridgeId, action: 'move', args: { event: 'dentiste' } }]), plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'x' } }])],
    runs: [refused('which day')],
  },
  'a repaired correction allowed': {
    req: { text: 'non, vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, apps: [BOARD, AGENDA],
    plans: [plan([{ app: AGENDA.cartridgeId, action: 'move', args: { event: 'dentiste' } }]), plan([{ app: AGENDA.cartridgeId, action: 'move', args: { event: 'dentiste', day: 'vendredi' } }])],
    runs: [refused('which day'), { ok: true }],
  },
  'a repair that takes a default keeps no recipe': {
    req: { text: 'Atlas, fais tourner le cœur', defaults: [{ cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: { speed: 'slow' } }] },
    plans: [plan([focus]), plan([{ app: 'Atlas', action: 'rotate' }])], runs: [refused('no'), { ok: true }], book: true, recall: 'none',
  },
  'time runs out between steps': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([focus, rotate])], runs: [{ ok: true, advance: DRIVE_TOTAL_MS }] },
  'what a step says, holds and writes travels back': {
    req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([focus, rotate])],
    runs: [{ ok: true, result: { say: '  Le cœur.  ', voice: 'hold', id: 'h1', n: 3, deep: { x: 1 } } }, { ok: true, result: { voice: 'release', say: '   ' } }],
  },
  'a result that is not an object': { req: { text: 'Atlas, fais tourner le cœur' }, plans: [plan([rotate])], runs: [{ ok: true, result: 'done' }] },
  'open apps when none is named': { req: { text: 'fais tourner le cœur' }, apps: [BOARD, { ...ATLAS, open: true }, STUDIO, PLAIN], plans: [plan([rotate])], warm: 'ok' },
};

const journal: unknown[] = [];

function makeDeps(c: Case): DriveDeps {
  let clock = 1_000;
  const plans = [...(c.plans ?? [])];
  const runs = [...(c.runs ?? [])];
  const deps: DriveDeps = {
    list: () => {
      journal.push(['list']);
      return c.listFails ? { success: false, error: 'host down' } : { success: true, cartridges: c.apps ?? ALL };
    },
    plan: async (system, prompt) => {
      journal.push(['plan', system, prompt]);
      const next = plans.shift();
      if (next === undefined) throw new Error('no plan queued');
      if (next.startsWith('THROW:')) throw new Error(next.slice('THROW:'.length));
      return next;
    },
    run: async (step, msLeft) => {
      journal.push(['run', step, msLeft]);
      const next = runs.shift() ?? { ok: true };
      if (next.advance) clock += next.advance;
      if (next.ok) return { ok: true, result: next.result ?? {} };
      return { ok: false, error: next.error, ...(next.detail ? { detail: next.detail } : {}) };
    },
    now: () => { clock += 7; return clock; },
  };
  if (c.warm) deps.warm = async (id) => { journal.push(['warm', id]); if (c.warm === 'rejects') throw new Error('no window'); return true; };
  if (c.recall) deps.recall = (key) => { journal.push(['recall', key]); return c.recall === 'none' ? null : c.recall ?? null; };
  if (c.book) {
    deps.remember = (key, steps, say) => { journal.push(['remember', key, steps, say]); };
    deps.forget = (key) => { journal.push(['forget', key]); };
  }
  if (c.elsewhere) {
    deps.elsewhere = (text, apps) => {
      journal.push(['elsewhere', text, apps]);
      if (c.elsewhere === 'throws') throw new Error('sources unread');
      return { apps, programs: 2, hub: null, music: 0, tracks: [] };
    };
  }
  return deps;
}

async function play(c: Case): Promise<unknown> {
  journal.length = 0;
  const answer = await driveOrb(c.req, makeDeps(c));
  return JSON.parse(JSON.stringify({ answer, journal })) as unknown;
}

const GOLDEN = join(__dirname, 'orbDrive.driveOrb.golden.json');

describe('driveOrb, pinned (golden)', () => {
  beforeEach(() => {
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { journal.push([`console.${level}`, ...args]); });
    }
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('every request gives the same answer through the same calls', async () => {
    const record: Record<string, unknown> = {};
    for (const [n, c] of Object.entries(CASES)) {
      const first = await play(c);
      expect(await play(c), `${n} is not deterministic`).toEqual(first);
      record[n] = first;
    }
    expect(Object.keys(record)).toHaveLength(Object.keys(CASES).length);
    if (process.env['MNEMO_WRITE_GOLDEN'] === '1') {
      writeFileSync(GOLDEN, `${JSON.stringify(record, null, 1)}\n`);
      return;
    }
    expect(existsSync(GOLDEN), 'no reference: generate it with MNEMO_WRITE_GOLDEN=1 on the unsplit code').toBe(true);
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(Object.keys(golden).sort());
    for (const n of Object.keys(golden)) expect(record[n], n).toEqual(golden[n]);
  });
});
