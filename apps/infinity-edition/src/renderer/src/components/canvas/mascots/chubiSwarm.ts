// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chubiSwarm — how many chubi each agent conversation has on the board (doc 265 §6).
 *
 * Pure: no React, no window. The layer feeds it the Cockpit snapshot and the
 * clock; it answers with one band per conversation (a mood and a head count).
 * One conversation = one look: every chubi of a band is the same creature.
 *
 * The rules, each pinned by `chubiSwarm.test.ts`:
 * - Only CONVERSATIONS: cards of the agent door that an app declared
 *   (`declaredBy`). herdr, Hermes, the night translation and data proposals
 *   publish through the same door with no app behind them: they send nobody.
 * - The first snapshot is a reference. A session already `done` sends nobody;
 *   one already waiting gets one chubi, and its band starts growing from now,
 *   never from a backlog.
 * - A waiting band grows by one every `GROW_MS` of LOUD time: the clock stops
 *   while the orb is talking, during a meeting or in full screen.
 * - A click is the person's answer: the band leaves and does not come back
 *   until the conversation changes state.
 * - Claude Code's hook says `done` at the end of EVERY turn: only
 *   `working → done` celebrates, once per session per `CELEBRATE_COOLDOWN_MS`.
 * - Asking = `waiting`/`blocked` OR `attention` (what the pill counted, and
 *   what makes the taskbar flash).
 * - Stale cards: a `working` card silent for `STATE_DOUBT_MS` sends nobody; a
 *   waiting card restored from the last run gets one chubi, never a band.
 *
 * @module components/canvas/mascots/chubiSwarm
 */
import type { CockpitCard } from '../cockpit/cockpitModel';
import { AGENT_SOURCE_PREFIX, ASK_STATES, stateIsDoubtful } from '../cockpit/cockpitModel';
import { absorbedByChantier } from '../cockpit/chantierAbsorb';
import type { MascotRights } from '../../../lib/mascotRights';

/** One more chubi per this much unanswered, loud waiting. */
export const GROW_MS = 3 * 60_000;
/** Most chubi one conversation may bring. */
export const PER_CONVERSATION_MAX = 8;
/** Most chubi on the board at once, every conversation together. */
export const TOTAL_MAX = 20;
/** How long a finished agent's chubi celebrates before leaving. */
export const CELEBRATE_MS = 8_000;
/** One celebration per session per this long (the hook says `done` every turn). */
export const CELEBRATE_COOLDOWN_MS = 10 * 60_000;

export type ChubiMood = 'working' | 'waiting' | 'done';

/** An agent conversation as the chubi read it. */
export interface Conversation {
  /** `sourceId` + card id: stable for the conversation's whole life. */
  key: string;
  sourceId: string;
  cardId: string;
  title: string;
  status: string;
  state: string;
  /** It asks for the person: `waiting`/`blocked`, or a card that raised `attention` (the taskbar flashes for it). */
  asking: boolean;
  /** When its source last published, epoch ms; 0 when unknown. */
  publishedAt: number;
  /** A Claude Code session the Chantier carries (no card on the board). */
  absorbed: boolean;
}

export interface ChubiBand {
  key: string;
  conversation: Conversation;
  mood: ChubiMood;
  count: number;
}

/** The part of the Cockpit state this module reads. */
export interface SwarmSnapshot {
  sources: Readonly<Record<string, { cards: readonly CockpitCard[]; publishedAt?: number }>>;
}

/** Every agent conversation on the snapshot. */
export function conversationsOf(snapshot: SwarmSnapshot): Conversation[] {
  const out: Conversation[] = [];
  for (const [sourceId, entry] of Object.entries(snapshot.sources)) {
    if (!sourceId.startsWith(AGENT_SOURCE_PREFIX)) continue;
    for (const card of entry.cards) {
      if (!card.declaredBy) continue;
      const state = card.state ?? '';
      out.push({
        key: `${sourceId}\u0000${card.id}`,
        sourceId,
        cardId: card.id,
        title: card.title,
        status: card.status ?? '',
        state,
        asking: (ASK_STATES as readonly string[]).includes(state) || card.attention === true,
        publishedAt: typeof entry.publishedAt === 'number' && Number.isFinite(entry.publishedAt) ? entry.publishedAt : 0,
        absorbed: absorbedByChantier(sourceId, card),
      });
    }
  }
  return out;
}

interface Track {
  state: string;
  asking: boolean;
  /** Loud waiting time since the conversation started waiting. */
  loudMs: number;
  /** The person clicked: nobody comes until the state changes. */
  answered: boolean;
  celebrateUntil: number;
  lastCelebration: number;
}

export interface SwarmContext {
  rights: MascotRights;
  /** The orb is talking, a meeting is on, or something is in full screen: nobody multiplies. */
  quiet: boolean;
}

export interface ChubiSwarm {
  /** Reads one snapshot at `now`; returns the bands the board should show. */
  step(conversations: readonly Conversation[], now: number, ctx: SwarmContext): ChubiBand[];
  /** The person clicked one of this conversation's chubi. */
  answer(key: string): void;
}

/**
 * @param startedAt When this board started listening. A card published before
 *   it was restored from the last run, not heard live: if it still waits, it
 *   gets one chubi that never multiplies (the session may have died with the
 *   app; a live one republishes and grows normally).
 */
export function createChubiSwarm(startedAt = 0): ChubiSwarm {
  let seeded = false;
  let lastNow: number | null = null;
  const tracks = new Map<string, Track>();

  const countFor = (c: Conversation, t: Track, now: number, rights: MascotRights): { mood: ChubiMood; count: number } | null => {
    if (t.answered) return null;
    if (c.asking) {
      const level = rights['agent-waiting'];
      if (level === 'off') return null;
      const restored = c.publishedAt > 0 && c.publishedAt < startedAt;
      if (level === 'single' || restored) return { mood: 'waiting', count: 1 };
      return { mood: 'waiting', count: Math.min(PER_CONVERSATION_MAX, 1 + Math.floor(t.loudMs / GROW_MS)) };
    }
    if (c.state === 'working') {
      // A session that said « working » and then nothing for STATE_DOUBT_MS is
      // probably gone: the Cockpit greys its state, and no chubi walks for it.
      if (rights['agent-working'] === 'off' || stateIsDoubtful('working', c.publishedAt, now)) return null;
      return { mood: 'working', count: 1 };
    }
    if (c.state === 'done' && now < t.celebrateUntil) return rights['agent-done'] === 'off' ? null : { mood: 'done', count: 1 };
    return null;
  };

  return {
    step(conversations, now, ctx) {
      const dt = lastNow === null ? 0 : Math.max(0, now - lastNow);
      lastNow = now;
      const seen = new Set<string>();
      for (const c of conversations) {
        seen.add(c.key);
        const t = tracks.get(c.key);
        if (!t) {
          tracks.set(c.key, { state: c.state, asking: c.asking, loudMs: 0, answered: false, celebrateUntil: 0, lastCelebration: -Infinity });
          continue;
        }
        if (t.state !== c.state || t.asking !== c.asking) {
          if (t.state === 'working' && c.state === 'done' && seeded && now - t.lastCelebration >= CELEBRATE_COOLDOWN_MS) {
            t.celebrateUntil = now + CELEBRATE_MS;
            t.lastCelebration = now;
          }
          // Leaving or entering a question is a new episode: the band starts again from one.
          if (c.asking !== t.asking) t.loudMs = 0;
          t.state = c.state;
          t.asking = c.asking;
          t.answered = false;
        } else if (c.asking && !t.answered && !ctx.quiet) {
          t.loudMs += dt;
        }
      }
      // A conversation that left is forgotten: if it comes back, it starts afresh.
      for (const key of [...tracks.keys()]) if (!seen.has(key)) tracks.delete(key);
      seeded = true;

      const bands: ChubiBand[] = [];
      for (const c of conversations) {
        const t = tracks.get(c.key);
        const got = t ? countFor(c, t, now, ctx.rights) : null;
        if (got) bands.push({ key: c.key, conversation: c, mood: got.mood, count: got.count });
      }
      return capBands(bands, TOTAL_MAX);
    },
    answer(key) {
      const t = tracks.get(key);
      if (t) t.answered = true;
    },
  };
}

/**
 * Keeps the board under `max` chubi: every band keeps one first (waiting ones
 * before the others), then the extra heads are handed out one at a time, so a
 * big band never hides a small one.
 */
export function capBands(bands: readonly ChubiBand[], max: number): ChubiBand[] {
  const order = [...bands].sort((a, b) => Number(b.mood === 'waiting') - Number(a.mood === 'waiting'));
  const given = new Map<string, number>();
  let left = max;
  for (const b of order) {
    if (left <= 0) break;
    given.set(b.key, 1);
    left -= 1;
  }
  let gave = true;
  while (left > 0 && gave) {
    gave = false;
    for (const b of order) {
      const g = given.get(b.key);
      if (g === undefined || g >= b.count || left <= 0) continue;
      given.set(b.key, g + 1);
      left -= 1;
      gave = true;
    }
  }
  return bands.filter((b) => given.has(b.key)).map((b) => ({ ...b, count: given.get(b.key) ?? 1 }));
}

/** Longest status a chubi's tooltip carries; the Chantier keeps the whole text. */
export const STATUS_MAX = 140;

/**
 * An agent's status as plain text: agents write Markdown (backticks, bold,
 * list dashes, headings), which reads as noise in a tooltip.
 */
export function plainStatus(raw: string): string {
  const plain = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|[-*•]|\d+\.)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > STATUS_MAX ? `${plain.slice(0, STATUS_MAX - 1).trimEnd()}…` : plain;
}
