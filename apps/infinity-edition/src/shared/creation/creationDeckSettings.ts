// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationDeckSettings — what the person sets on the memory deck's dashboard
 * before it is made (doc 270 §13.9). Every value here is the person's choice,
 * never decided for them: the screen shows each one, main only checks them.
 *
 *  - `level`: how deep the deck reads the vaults. `counts`: numbers and topics
 *    only. `passages`: real passages of the vaults as well (the selector of
 *    doc 280 §17.13). `summary`: a summary written by a LOCAL model, per vault
 *    and per slice of the period, without the passage slides (their tables
 *    would leave the summaries no room in the plan).
 *  - `split`: how the period is cut for the summaries (`whole`, month,
 *    quarter, year). `periodSlices` does the cutting.
 *  - `look`: the creation look (palette of the app's theme or the deck's own,
 *    allure), the same one every creation takes (creationCatalog).
 *  - `motion`: `full`, `calm` (slower, fewer moves) or `still` (no animation).
 *  - `modules`: extras drawn by installed cartridges (Mascot Studio
 *    characters, Pixel FX effects). An extra whose cartridge is absent is
 *    refused here, so a screen that shows it by mistake cannot ask for it.
 *  - `mascot`: the Mascot Studio character on the slides, with the `mascots` extra;
 *    one the engine draws (`ctx.isMascot`), the memory orb Némo by default.
 *  - `summaryModel`: the local model that writes the summaries, required at
 *    level `summary`, never a cloud id (a deck reads the person's memory).
 *
 * Pure: no Electron, no file system.
 *
 * @module shared/creation/creationDeckSettings
 */
import type { Allure, CreationLook } from '../types/creation/creationCatalog';

/**
 * The allures of creationCatalog ALLURES, written again here so the screen can import this module
 * without the catalogue's module code (a test holds the two lists equal).
 */
export const DECK_ALLURES: readonly Allure[] = ['soft', 'crisp', 'glass', 'neon'];

export const DECK_LEVELS = ['counts', 'passages', 'summary'] as const;
export type DeckLevel = (typeof DECK_LEVELS)[number];

export const DECK_SPLITS = ['whole', 'month', 'quarter', 'year'] as const;
export type DeckSplit = (typeof DECK_SPLITS)[number];

export const DECK_MOTIONS = ['full', 'calm', 'still'] as const;
export type DeckMotion = (typeof DECK_MOTIONS)[number];

/**
 * The extras a cartridge brings to a deck: a Mascot Studio character on each slide
 * (creationDeckMascots), a Pixel FX effect played when each slide appears (creationDeckPixelFx).
 * An extra the screen offers must do something.
 */
export const DECK_MODULES = ['mascots', 'pixelfx'] as const;
export type DeckModule = (typeof DECK_MODULES)[number];

/** The cartridge id each extra needs (its `mnemo-plugin.json` name). */
export const DECK_MODULE_CARTRIDGE: Readonly<Record<DeckModule, string>> = {
  mascots: '@mnemosyne-plugins/mascot-studio',
  pixelfx: '@mnemosyne-plugins/mnemo-pixel-fx',
};

export interface DeckSettings {
  level: DeckLevel;
  split: DeckSplit;
  look: Pick<CreationLook, 'palette' | 'allure'>;
  motion: DeckMotion;
  modules: readonly DeckModule[];
  /** The local model id of the summaries; null below level `summary`. */
  summaryModel: string | null;
  /** The Mascot Studio character with the `mascots` extra; null without it. */
  mascot: string | null;
}

/** The character a deck takes when the person picked none: Némo, the memory orb. */
export const DEFAULT_MASCOT = 'mnemo';

/**
 * The most summaries one deck asks (four slides of four, creationDeckSummarySlides): each is one call to a local model, a few
 * seconds to a minute each. Past it the screen says so and asks for a coarser
 * split or fewer vaults, never cuts the grid on its own.
 */
export const SUMMARY_MAX_CALLS = 16;

/** One slice of the period, `YYYY-MM-DD` both included. */
export interface PeriodSlice { from: string; to: string; label: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number): string => String(n).padStart(2, '0');
/** The last day of a month (month 1..12). */
const lastDay = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

function fmt(lang: string, day: string, opts: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...opts }).format(new Date(`${day}T00:00:00Z`));
  } catch (err) {
    console.warn(`[CREATION-DECK] no date format for ${lang}: ${err instanceof Error ? err.message : String(err)}`);
    return day.slice(0, 7);
  }
}

/**
 * The period [from, to] cut by `split`, in date order. A slice starts on the
 * first day of its month, quarter or year and ends on its last, both clipped
 * to the period. `whole` is one slice. Labels in `lang`: « nov. 2026 »,
 * « T4 2026 » (Q4 in English), « 2026 ». Throws on a malformed period.
 */
export function periodSlices(from: string, to: string, split: DeckSplit, lang: string, wholeLabel = ''): PeriodSlice[] {
  if (!DAY.test(from) || !DAY.test(to) || from > to) throw new Error(`MEMORY_DECK_BAD_PERIOD: ${from} → ${to}`);
  if (split === 'whole') return [{ from, to, label: wholeLabel }];
  const months = split === 'month' ? 1 : split === 'quarter' ? 3 : 12;
  let y = Number(from.slice(0, 4));
  // The first month of the slice that holds `from`.
  let m = Math.floor((Number(from.slice(5, 7)) - 1) / months) * months + 1;
  const out: PeriodSlice[] = [];
  for (;;) {
    const start = `${y}-${pad(m)}-01`;
    if (start > to) break;
    const endM = m + months - 1;
    const end = `${y}-${pad(endM)}-${pad(lastDay(y, endM))}`;
    const label = split === 'month'
      ? fmt(lang, start, { month: 'short', year: 'numeric' })
      : split === 'quarter'
        ? `${QUARTER[lang.slice(0, 2)] ?? 'Q'}${(m - 1) / 3 + 1} ${y}`
        : String(y);
    out.push({ from: start < from ? from : start, to: end > to ? to : end, label });
    m += months;
    if (m > 12) { m -= 12; y += 1; }
  }
  return out;
}

/** The quarter's letter in the app's seven languages. */
const QUARTER: Readonly<Record<string, string>> = { en: 'Q', fr: 'T', es: 'T', de: 'Q', pt: 'T', ru: 'К', zh: 'Q' };

/** The period values of the screen: the last twelve months, or one calendar year. */
export type DeckPeriodValue = 'last12' | `year:${number}`;

/**
 * The days of a period value, as creationMemoryDeck.deckPeriod gives them (a test holds the two
 * equal): the screen counts the summaries with it without importing the vault code.
 */
export function deckPeriodDays(value: DeckPeriodValue, today: Date): { from: string; to: string } {
  const y = today.getUTCFullYear();
  if (value !== 'last12') {
    const year = Number(value.slice(5));
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
  return { from: new Date(Date.UTC(y, today.getUTCMonth() - 11, 1)).toISOString().slice(0, 10), to: today.toISOString().slice(0, 10) };
}

/** How many summaries a deck asks: one per vault and per slice. */
export function summaryCalls(vaults: number, slices: number): number {
  return Math.max(0, vaults) * Math.max(0, slices);
}

/** What a request may name. `installed`: the cartridge ids present on the machine. */
export interface SettingsContext {
  installed: ReadonlySet<string>;
  /** The local chat models installed (their ids). */
  localModels: ReadonlySet<string>;
  /** True for a character the Mascot Studio engine draws. */
  isMascot(id: string): boolean;
}

/**
 * The settings as sent by the screen, or the reasons they are refused, one
 * sentence each. A missing field takes the value the deck had before the
 * dashboard (counts, the whole period, the app's theme, full motion, no
 * extra), so an old screen still makes the same deck.
 */
export function readDeckSettings(raw: unknown, ctx: SettingsContext): { ok: true; settings: DeckSettings } | { ok: false; problems: string[] } {
  const p: string[] = [];
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const { level, split, motion, palette, allure } = readDeckChoices(r, p);
  const modules = readDeckModules(r, ctx, p);
  const summaryModel = readSummaryModel(r, level, ctx, p);
  if (p.length) return { ok: false, problems: p };
  const mascot = readDeckMascot(r, modules, ctx, p);
  if (p.length) return { ok: false, problems: p };
  return { ok: true, settings: { level, split, look: { palette, allure }, motion, modules, summaryModel, mascot } };
}

/** level, split, motion and the look: each a word of its closed list. */
function readDeckChoices(r: Record<string, unknown>, p: string[]): {
  level: DeckLevel; split: DeckSplit; motion: DeckMotion; palette: CreationLook['palette']; allure: Allure;
} {
  const level = (r.level ?? 'counts') as DeckLevel;
  if (!DECK_LEVELS.includes(level)) p.push(`"level" must be one of ${DECK_LEVELS.join(', ')}.`);
  const split = (r.split ?? 'whole') as DeckSplit;
  if (!DECK_SPLITS.includes(split)) p.push(`"split" must be one of ${DECK_SPLITS.join(', ')}.`);
  const motion = (r.motion ?? 'full') as DeckMotion;
  if (!DECK_MOTIONS.includes(motion)) p.push(`"motion" must be one of ${DECK_MOTIONS.join(', ')}.`);
  const lookRaw = (typeof r.look === 'object' && r.look !== null ? r.look : {}) as Record<string, unknown>;
  const palette = (lookRaw.palette ?? 'host') as CreationLook['palette'];
  const allure = (lookRaw.allure ?? 'soft') as Allure;
  if (palette !== 'host' && palette !== 'plan') p.push('"look.palette" must be host or plan.');
  if (!DECK_ALLURES.includes(allure)) p.push(`"look.allure" must be one of ${DECK_ALLURES.join(', ')}.`);
  return { level, split, motion, palette, allure };
}

/** The extras, each known and its cartridge installed, once. */
function readDeckModules(r: Record<string, unknown>, ctx: SettingsContext, p: string[]): DeckModule[] {
  const modulesRaw = r.modules ?? [];
  const modules: DeckModule[] = [];
  if (!Array.isArray(modulesRaw)) p.push('"modules" must be a list.');
  else {
    for (const m of modulesRaw) {
      if (!(DECK_MODULES as readonly unknown[]).includes(m)) { p.push(`"modules" holds an unknown extra: ${String(m)}.`); continue; }
      const mod = m as DeckModule;
      if (!ctx.installed.has(DECK_MODULE_CARTRIDGE[mod])) { p.push(`The extra ${mod} needs its cartridge, which is not installed.`); continue; }
      if (!modules.includes(mod)) modules.push(mod);
    }
  }
  return modules;
}

/** The local model that writes a summary deck. */
function readSummaryModel(r: Record<string, unknown>, level: DeckLevel, ctx: SettingsContext, p: string[]): string | null {
  let summaryModel: string | null = null;
  if (level === 'summary') {
    if (typeof r.summaryModel !== 'string' || !r.summaryModel) p.push('A summary needs the local model that writes it.');
    else if (!ctx.localModels.has(r.summaryModel)) p.push(`The model ${r.summaryModel} is not a local model installed on this machine.`);
    else summaryModel = r.summaryModel;
  }
  return summaryModel;
}

/** The character on each slide, when the mascots extra is on. */
function readDeckMascot(r: Record<string, unknown>, modules: DeckModule[], ctx: SettingsContext, p: string[]): string | null {
  let mascot: string | null = null;
  if (modules.includes('mascots')) {
    const asked = r.mascot ?? DEFAULT_MASCOT;
    if (typeof asked !== 'string' || !ctx.isMascot(asked)) p.push(`The character ${String(asked)} is not one Mascot Studio draws.`);
    else mascot = asked;
  }
  return mascot;
}
