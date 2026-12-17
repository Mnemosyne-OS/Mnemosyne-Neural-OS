// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeScores — the end of an arcade round, like an arcade cabinet: the
 * bonus tally that drops in line by line, the three initials, and the table of
 * the ten best scores.
 *
 * The table lives on this machine (`mnemo:arcade_scores`), next to the per-ship
 * records. A stored row that cannot be read is DROPPED, never repaired into
 * something that looks like a real score.
 */
import type { ShipId } from './arcadeGame';
import { isDifficulty, type DifficultyId } from './arcadeDifficulty';

/** The ships a stored row may name (kept here: arcadeGame imports this module). */
const SHIP_NAMES: ReadonlyArray<ShipId> = ['dart', 'saucer', 'hornet'];

/** One row of the table of the ten best scores: three initials, the score, the ship, when. */
export interface ScoreEntry {
  name: string; score: number; ship: ShipId; at: number;
  /** The difficulty it was played at; absent on rows written before the levels existed. */
  level?: DifficultyId;
}
export const TABLE_SIZE = 10;
export const SCORES_STORAGE_KEY = 'mnemo:arcade_scores';

/** One line of the end-of-round tally. */
export interface TallyLine { key: 'lives' | 'accuracy' | 'chain' | 'level'; detail: string; points: number }

/** The bonus per life left, per point of accuracy (%), per kill of the best chain. */
export const LIFE_BONUS = 500;
export const ACCURACY_BONUS = 20;
export const CHAIN_BONUS = 100;
/** A tally line drops in every this long; the entry (or the table) comes after the last. */
export const TALLY_STEP_MS = 550;

/** The bonuses a round earned, in the order they are shown. */
export function computeTally(r: { lives: number; shots: number; hits: number; bestChain: number }): TallyLine[] {
  const accuracy = r.shots > 0 ? Math.round((Math.min(r.hits, r.shots) / r.shots) * 100) : 0;
  return [
    { key: 'lives', detail: `${r.lives} × ${LIFE_BONUS}`, points: r.lives * LIFE_BONUS },
    { key: 'accuracy', detail: `${accuracy} %`, points: accuracy * ACCURACY_BONUS },
    { key: 'chain', detail: `×${r.bestChain}`, points: r.bestChain * CHAIN_BONUS },
  ];
}

/**
 * The level's line, after the others: the score so far (bonuses included)
 * times the level's factor. Null at ×1, where it would add a line worth 0.
 */
export function levelTallyLine(scoreSoFar: number, factor: number): TallyLine | null {
  if (!(factor > 1) || scoreSoFar <= 0) return null;
  return { key: 'level', detail: `×${factor}`, points: Math.round(scoreSoFar * (factor - 1)) };
}

/** When the tally has finished dropping in, from the round's end. */
export function tallyDoneAt(overAt: number, lines: number): number {
  return overAt + (lines + 1) * TALLY_STEP_MS;
}

/** Does this score enter the table? A zero never does (nothing was played). */
export function qualifies(table: ReadonlyArray<ScoreEntry>, score: number): boolean {
  if (score <= 0) return false;
  if (table.length < TABLE_SIZE) return true;
  const last = table[table.length - 1];
  return last === undefined || score > last.score;
}

/** The table with `entry` in it (ties go under the older score), and the new row's index. */
export function insertEntry(table: ReadonlyArray<ScoreEntry>, entry: ScoreEntry): { table: ScoreEntry[]; rank: number } {
  const out = [...table];
  let rank = out.findIndex((e) => entry.score > e.score);
  if (rank === -1) rank = out.length;
  out.splice(rank, 0, entry);
  return { table: out.slice(0, TABLE_SIZE), rank: rank < TABLE_SIZE ? rank : -1 };
}

/** Reads the table; a row that is not a real score is dropped. */
export function readTable(): ScoreEntry[] {
  try {
    const raw = localStorage.getItem(SCORES_STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    const ok = list.filter((e): e is ScoreEntry => {
      const r = e as Record<string, unknown>;
      return typeof r?.name === 'string' && /^[A-Z]{3}$/.test(r.name)
        && typeof r.score === 'number' && Number.isInteger(r.score) && r.score > 0
        && typeof r.ship === 'string' && (SHIP_NAMES as readonly string[]).includes(r.ship)
        && typeof r.at === 'number' && Number.isFinite(r.at);
    });
    // A level that is not one is dropped from the row, never the row itself.
    for (const e of ok) if (e.level !== undefined && !isDifficulty(e.level)) delete e.level;
    return ok.sort((a, b) => b.score - a.score).slice(0, TABLE_SIZE);
  } catch (err) {
    console.warn('[arcade] could not read the score table:', err);
    return [];
  }
}

/** Saves the table on this machine; a failed write is said, and the table only lives until reload. */
export function writeTable(table: ReadonlyArray<ScoreEntry>): void {
  try {
    localStorage.setItem(SCORES_STORAGE_KEY, JSON.stringify(table));
  } catch (err) {
    console.warn('[arcade] could not save the score table (it will not survive a reload):', err);
  }
}

// ── The three initials ────────────────────────────────────────────────────────

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The three initials being typed: a letter index per place, and the place the cursor is on. */
export interface EntryState {
  /** Indices into A…Z. */
  letters: [number, number, number];
  cursor: number;
}

/** A fresh entry: AAA, the cursor on the first letter. */
export function createEntry(): EntryState {
  return { letters: [0, 0, 0], cursor: 0 };
}

/** The three letters an entry spells. */
export function nameOf(e: EntryState): string {
  return e.letters.map((i) => LETTERS[i] ?? 'A').join('');
}

/**
 * A key while the initials are asked. Arrows: ↑/↓ change the letter, ←/→ move;
 * a letter key writes it and moves on; Backspace steps back; Enter confirms.
 * Returns 'done' on Enter, 'used' for a key it took, 'ignored' otherwise.
 */
export function entryKey(e: EntryState, code: string): 'done' | 'used' | 'ignored' {
  const i = e.cursor;
  if (code === 'Enter' || code === 'NumpadEnter') return 'done';
  if (code === 'ArrowUp') { e.letters[i] = ((e.letters[i] ?? 0) + 1) % 26; return 'used'; }
  if (code === 'ArrowDown') { e.letters[i] = ((e.letters[i] ?? 0) + 25) % 26; return 'used'; }
  if (code === 'ArrowRight') { e.cursor = Math.min(2, i + 1); return 'used'; }
  if (code === 'ArrowLeft' || code === 'Backspace') { e.cursor = Math.max(0, i - 1); return 'used'; }
  const m = /^Key([A-Z])$/.exec(code);
  if (m?.[1]) {
    e.letters[i] = LETTERS.indexOf(m[1]);
    e.cursor = Math.min(2, i + 1);
    return 'used';
  }
  return 'ignored';
}

// ── The end screen ────────────────────────────────────────────────────────────

export interface EndLabels {
  over: string;
  down: string;
  newBest: string;
  again: string;
  tally: Record<TallyLine['key'], string>;
  total: string;
  enterName: string;
  entryHint: string;
  table: string;
  ship: Record<ShipId, string>;
}

/** The end of a round on screen: its tally, the initials while asked, then the row filed (if any). */
export interface EndState {
  tally: TallyLine[];
  entry: EntryState | null;
  /** The row the player's name went into, once written. */
  rank: number | null;
}

/**
 * The end of a round: the title (shot down or time up), the tally dropping in
 * line by line, the total, then the initials while they are asked, or the
 * table (the new row lit) once they are written, and finally how to play again.
 */
export function drawEndScreen(
  ctx: CanvasRenderingContext2D, end: EndState, table: ReadonlyArray<ScoreEntry>, labels: EndLabels,
  r: { score: number; down: boolean; newBest: boolean; overAt: number; canRestart: boolean; report?: string },
  width: number, height: number, now: number, color: string, rim: string,
): void {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = rim;
  const line = (text: string, y: number, size: number, fill = color) => {
    ctx.font = `800 ${size}px monospace`;
    ctx.fillStyle = fill;
    ctx.strokeText(text, width / 2, y);
    ctx.fillText(text, width / 2, y);
  };
  // A dark card behind it all, so it reads over any part of the map.
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = rim;
  ctx.fillRect(width / 2 - 230, height * 0.12, 460, height * 0.78);
  ctx.globalAlpha = 1;
  let y = height * 0.12 + 44;
  line(r.down ? labels.down : labels.over, y, 30, r.down ? '#ff6b6b' : color);
  y += 30;
  // The round's report (wave, kills, accuracy, combo, time: arcadeGame).
  if (r.report) { line(r.report, y, 12); y += 24; } else y += 6;
  const shown = Math.min(end.tally.length, Math.floor((now - r.overAt) / TALLY_STEP_MS));
  for (let i = 0; i < shown; i++) {
    const t = end.tally[i];
    if (!t) continue;
    line(`${labels.tally[t.key]}  ${t.detail}  +${t.points}`, y, 15, '#7cf5c8');
    y += 24;
  }
  if (shown < end.tally.length) {
    ctx.restore();
    return;
  }
  y += 6;
  line(`${labels.total}  ${r.score}`, y, 22, '#ffd54a');
  y += 30;
  if (r.newBest) { line(labels.newBest, y, 15, '#ffd54a'); y += 26; }
  if (end.entry) {
    line(labels.enterName, y, 15);
    y += 46;
    const blink = Math.floor(now / 250) % 2 === 0;
    for (let i = 0; i < 3; i++) {
      const x = width / 2 + (i - 1) * 46;
      ctx.font = '800 38px monospace';
      ctx.fillStyle = i === end.entry.cursor ? '#ffd54a' : color;
      const ch = LETTERS[end.entry.letters[i] ?? 0] ?? 'A';
      ctx.strokeText(ch, x, y);
      ctx.fillText(ch, x, y);
      if (i === end.entry.cursor && blink) ctx.fillRect(x - 15, y + 8, 30, 4);
    }
    y += 34;
    line(labels.entryHint, y, 12);
    ctx.restore();
    return;
  }
  line(labels.table, y, 16);
  y += 26;
  ctx.font = '700 14px monospace';
  table.forEach((e, i) => {
    const text = `${String(i + 1).padStart(2, ' ')}. ${e.name}  ${String(e.score).padStart(7, ' ')}  ${labels.ship[e.ship]}`;
    // The row just written is gold and blinks.
    const hidden = end.rank === i && Math.floor(now / 300) % 2 === 1;
    ctx.fillStyle = end.rank === i ? '#ffd54a' : color;
    if (!hidden) {
      ctx.strokeText(text, width / 2, y);
      ctx.fillText(text, width / 2, y);
    }
    y += 20;
  });
  if (r.canRestart) line(labels.again, Math.min(height * 0.9 - 14, y + 16), 13);
  ctx.restore();
}
