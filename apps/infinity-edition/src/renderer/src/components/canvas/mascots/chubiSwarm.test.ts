// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { STATE_DOUBT_MS, sanitizeCard } from '../cockpit/cockpitModel';
import { DEFAULT_MASCOT_RIGHTS, type MascotRights } from '../../../lib/mascotRights';
import {
  CELEBRATE_COOLDOWN_MS,
  CELEBRATE_MS,
  GROW_MS,
  PER_CONVERSATION_MAX,
  capBands,
  conversationsOf,
  createChubiSwarm,
  plainStatus,
  type ChubiBand,
  type SwarmSnapshot,
} from './chubiSwarm';

const STATS = { files: 3, transcript: 'C:/t/s.jsonl' };

function snap(cards: Record<string, Record<string, unknown>>): SwarmSnapshot {
  const sources: Record<string, { cards: ReturnType<typeof sanitizeCard>[] }> = {};
  for (const [sourceId, extra] of Object.entries(cards)) {
    const c = sanitizeCard({ id: sourceId.replace(/^agent:/, ''), title: sourceId, tone: 'live', ...extra });
    if (!c) throw new Error('card refused');
    sources[sourceId] = { cards: [c] };
  }
  return { sources } as SwarmSnapshot;
}

const loud = (rights: MascotRights = DEFAULT_MASCOT_RIGHTS) => ({ rights, quiet: false });
const count = (bands: ChubiBand[], key: string) => bands.find((b) => b.key.startsWith(key))?.count ?? 0;

describe('conversationsOf', () => {
  it('keeps only cards an app declared: herdr, Hermes and the night card send nobody', () => {
    const s = snap({
      'agent:claude': { state: 'waiting', declaredBy: 'agent-cockpit', stats: STATS },
      'agent:cursor': { state: 'waiting', declaredBy: 'mnemosyne-mcp' },
      'agent:hermes-run:1': { state: 'waiting', actions: [{ id: 'once' }] },
      'agent:night-translate:p': { state: 'done' },
      '@mnemosyne-plugins/ariadne': { state: 'waiting', declaredBy: 'x' },
    });
    const convs = conversationsOf(s);
    expect(convs.map((c) => c.sourceId).sort()).toEqual(['agent:claude', 'agent:cursor']);
    expect(convs.find((c) => c.sourceId === 'agent:claude')?.absorbed).toBe(true);
    expect(convs.find((c) => c.sourceId === 'agent:cursor')?.absorbed).toBe(false);
  });
});

describe('createChubiSwarm', () => {
  const waiting = snap({ 'agent:a': { state: 'waiting', declaredBy: 'mnemosyne-mcp' } });
  const working = snap({ 'agent:a': { state: 'working', declaredBy: 'mnemosyne-mcp' } });
  const done = snap({ 'agent:a': { state: 'done', declaredBy: 'mnemosyne-mcp' } });

  it('a session already done at start sends nobody; one already waiting gets one chubi, no backlog', () => {
    expect(createChubiSwarm().step(conversationsOf(done), 0, loud())).toEqual([]);
    const swarm = createChubiSwarm();
    expect(count(swarm.step(conversationsOf(waiting), 0, loud()), 'agent:a')).toBe(1);
  });

  it('a waiting band grows by one every GROW_MS, up to the cap', () => {
    const swarm = createChubiSwarm();
    swarm.step(conversationsOf(waiting), 0, loud());
    expect(count(swarm.step(conversationsOf(waiting), GROW_MS - 1, loud()), 'agent:a')).toBe(1);
    expect(count(swarm.step(conversationsOf(waiting), GROW_MS, loud()), 'agent:a')).toBe(2);
    expect(count(swarm.step(conversationsOf(waiting), GROW_MS * 50, loud()), 'agent:a')).toBe(PER_CONVERSATION_MAX);
  });

  it('nobody multiplies while it is quiet: the clock only runs when loud', () => {
    const swarm = createChubiSwarm();
    swarm.step(conversationsOf(waiting), 0, loud());
    swarm.step(conversationsOf(waiting), GROW_MS * 3, { rights: DEFAULT_MASCOT_RIGHTS, quiet: true });
    expect(count(swarm.step(conversationsOf(waiting), GROW_MS * 3 + 1, loud()), 'agent:a')).toBe(1);
  });

  it('a click sends the band away until the conversation changes state', () => {
    const swarm = createChubiSwarm();
    swarm.step(conversationsOf(waiting), 0, loud());
    const key = conversationsOf(waiting)[0]?.key ?? '';
    swarm.answer(key);
    expect(swarm.step(conversationsOf(waiting), GROW_MS * 4, loud())).toEqual([]);
    swarm.step(conversationsOf(working), GROW_MS * 5, loud());
    // Waiting again is a new episode: one chubi, the old growth forgotten.
    expect(count(swarm.step(conversationsOf(waiting), GROW_MS * 6, loud()), 'agent:a')).toBe(1);
  });

  it('single never multiplies, off sends nobody', () => {
    const single = createChubiSwarm();
    const rights = { ...DEFAULT_MASCOT_RIGHTS, 'agent-waiting': 'single' as const };
    single.step(conversationsOf(waiting), 0, loud(rights));
    expect(count(single.step(conversationsOf(waiting), GROW_MS * 5, loud(rights)), 'agent:a')).toBe(1);
    const off = createChubiSwarm();
    expect(off.step(conversationsOf(waiting), 0, loud({ ...DEFAULT_MASCOT_RIGHTS, 'agent-waiting': 'off' }))).toEqual([]);
  });

  it('working → done celebrates for CELEBRATE_MS, once per cooldown; done after anything else does not', () => {
    const swarm = createChubiSwarm();
    swarm.step(conversationsOf(working), 0, loud());
    const party = swarm.step(conversationsOf(done), 1_000, loud());
    expect(party.map((b) => b.mood)).toEqual(['done']);
    expect(swarm.step(conversationsOf(done), 1_000 + CELEBRATE_MS, loud())).toEqual([]);
    // The hook says done at the end of every turn: the next turn within the cooldown does not celebrate.
    swarm.step(conversationsOf(working), 2 * CELEBRATE_MS, loud());
    expect(swarm.step(conversationsOf(done), 3 * CELEBRATE_MS, loud())).toEqual([]);
    swarm.step(conversationsOf(working), CELEBRATE_COOLDOWN_MS + 2_000, loud());
    expect(swarm.step(conversationsOf(done), CELEBRATE_COOLDOWN_MS + 3_000, loud()).map((b) => b.mood)).toEqual(['done']);
    const fromWaiting = createChubiSwarm();
    fromWaiting.step(conversationsOf(waiting), 0, loud());
    expect(fromWaiting.step(conversationsOf(done), 1_000, loud())).toEqual([]);
  });

  it('a card that raised attention asks, even while it says working', () => {
    const attention = snap({ 'agent:a': { state: 'working', attention: true, declaredBy: 'mnemosyne-mcp' } });
    const swarm = createChubiSwarm();
    expect(swarm.step(conversationsOf(attention), 0, loud()).map((b) => b.mood)).toEqual(['waiting']);
    expect(count(swarm.step(conversationsOf(attention), GROW_MS, loud()), 'agent:a')).toBe(2);
  });

  it('stale cards: a silent working session sends nobody, a restored waiting one never multiplies', () => {
    const published = 1_000_000;
    const withStamp = (s: SwarmSnapshot): SwarmSnapshot => ({
      sources: Object.fromEntries(Object.entries(s.sources).map(([k, v]) => [k, { ...v, publishedAt: published }])),
    });
    const silent = createChubiSwarm();
    expect(silent.step(conversationsOf(withStamp(working)), published + STATE_DOUBT_MS, loud())).toEqual([]);
    expect(count(createChubiSwarm().step(conversationsOf(withStamp(working)), published + 60_000, loud()), 'agent:a')).toBe(1);
    // The app started after the card was published: it was restored, not heard live.
    const restored = createChubiSwarm(published + 1);
    restored.step(conversationsOf(withStamp(waiting)), published + 1, loud());
    expect(count(restored.step(conversationsOf(withStamp(waiting)), published + 1 + GROW_MS * 5, loud()), 'agent:a')).toBe(1);
  });

  it('a working agent sends one chubi unless switched off', () => {
    expect(count(createChubiSwarm().step(conversationsOf(working), 0, loud()), 'agent:a')).toBe(1);
    const off = { ...DEFAULT_MASCOT_RIGHTS, 'agent-working': 'off' as const };
    expect(createChubiSwarm().step(conversationsOf(working), 0, loud(off))).toEqual([]);
  });
});

describe('capBands', () => {
  const band = (key: string, count: number, mood: ChubiBand['mood'] = 'waiting'): ChubiBand => ({
    key, count, mood, conversation: { key, sourceId: key, cardId: key, title: key, status: '', state: '', asking: false, publishedAt: 0, absorbed: false },
  });

  it('gives every band one before any band gets a second', () => {
    const out = capBands([band('a', 8), band('b', 1), band('c', 3)], 5);
    expect(Object.fromEntries(out.map((b) => [b.key, b.count]))).toEqual({ a: 2, b: 1, c: 2 });
  });

  it('serves waiting bands first when there is not even one each', () => {
    const out = capBands([band('w', 1, 'working'), band('a', 2)], 1);
    expect(out.map((b) => b.key)).toEqual(['a']);
  });
});

describe('plainStatus', () => {
  it('strips Markdown and cuts long text', () => {
    expect(plainStatus('**PR** `94` ouverte\n- CI verte')).toBe('PR 94 ouverte CI verte');
    expect(plainStatus('x'.repeat(300)).length).toBeLessThanOrEqual(140);
  });
});
