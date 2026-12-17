// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * forgeTraits — what the voice studio lets a person say about a voice (doc 181
 * §10, §13.5). The ids only: the words shown are the locale's, the English the
 * talker reads is main's (models/voiceDesign `DESIGN_TRAITS`). One choice per
 * group, except the tone (up to MAX_TONES).
 *
 * Three registers, one shown at a time: a person, an animal, a robot. Each has
 * its groups, its tones and its models (a set of traits to start from, then
 * tuned chip by chip). The die draws a voice inside the register shown.
 *
 * @module widgets/avatarStudio/forgeTraits
 */
import type { LangCode } from '../../../i18n/useI18n';

export type ForgeGroupId = 'creature' | 'machine' | 'gender' | 'age' | 'size' | 'pitch' | 'pace' | 'tone';

/** One group of chips: its id, whether several may be picked, and its trait ids in display order. */
export interface ForgeGroup { id: ForgeGroupId; multi: boolean; traits: readonly string[] }

/** Same ids and the same order as main's table: a key sent is `group.trait`. */
export const FORGE_GROUPS: readonly ForgeGroup[] = [
  { id: 'creature', multi: false, traits: ['cat', 'dog', 'bear', 'lion', 'bird', 'fox'] },
  { id: 'machine', multi: false, traits: ['metal', 'synth', 'retro', 'android', 'ship'] },
  { id: 'gender', multi: false, traits: ['female', 'male'] },
  { id: 'age', multi: false, traits: ['young', 'adult', 'senior'] },
  { id: 'size', multi: false, traits: ['small', 'medium', 'large'] },
  { id: 'pitch', multi: false, traits: ['xlow', 'low', 'mid', 'high', 'xhigh'] },
  { id: 'pace', multi: false, traits: ['slow', 'steady', 'fast'] },
  {
    id: 'tone', multi: true, traits: [
      'warm', 'calm', 'bright', 'energetic', 'soft', 'husky', 'crisp', 'narrator', 'playful', 'authoritative',
      'cute', 'gruff', 'majestic', 'purring', 'mischievous', 'wise',
      'monotone', 'precise', 'friendly', 'glitchy', 'solemn',
    ],
  },
];

export type ForgeRegister = 'human' | 'animal' | 'robot';
/** The register tiles, in the order they are shown. */
export const FORGE_REGISTER_IDS: readonly ForgeRegister[] = ['human', 'animal', 'robot'];

/** What each register shows: its groups in order, and the tones that mean something for it. */
export const FORGE_REGISTERS: Record<ForgeRegister, { groups: readonly ForgeGroupId[]; tones: readonly string[] }> = {
  human: {
    groups: ['gender', 'age', 'pitch', 'pace', 'tone'],
    tones: ['warm', 'calm', 'bright', 'energetic', 'soft', 'husky', 'crisp', 'narrator', 'playful', 'authoritative'],
  },
  animal: {
    groups: ['creature', 'size', 'pitch', 'pace', 'tone'],
    tones: ['cute', 'playful', 'gruff', 'majestic', 'purring', 'mischievous', 'wise', 'soft', 'energetic', 'warm'],
  },
  robot: {
    groups: ['machine', 'pitch', 'pace', 'tone'],
    tones: ['monotone', 'precise', 'friendly', 'glitchy', 'solemn', 'calm', 'crisp', 'authoritative'],
  },
};

/** A model: a voice to start from, tuned chip by chip afterwards. Its words are the locale's (`forge.preset.<id>`). */
export interface ForgePreset { id: string; traits: readonly string[] }

export const FORGE_PRESETS: Record<ForgeRegister, readonly ForgePreset[]> = {
  human: [
    { id: 'storyteller', traits: ['gender.female', 'age.adult', 'pitch.mid', 'pace.slow', 'tone.warm', 'tone.narrator'] },
    { id: 'assistant', traits: ['gender.female', 'age.adult', 'pitch.mid', 'pace.steady', 'tone.calm', 'tone.crisp'] },
    { id: 'radio', traits: ['gender.male', 'age.adult', 'pitch.low', 'pace.steady', 'tone.bright', 'tone.energetic'] },
    { id: 'elder', traits: ['gender.male', 'age.senior', 'pitch.low', 'pace.slow', 'tone.warm', 'tone.calm'] },
    { id: 'teen', traits: ['age.young', 'pitch.high', 'pace.fast', 'tone.energetic', 'tone.playful'] },
  ],
  animal: [
    { id: 'kitten', traits: ['creature.cat', 'size.small', 'pitch.xhigh', 'pace.steady', 'tone.cute', 'tone.purring', 'tone.soft'] },
    { id: 'puppy', traits: ['creature.dog', 'size.small', 'pitch.high', 'pace.fast', 'tone.playful', 'tone.energetic'] },
    { id: 'oldLion', traits: ['creature.lion', 'size.large', 'pitch.xlow', 'pace.slow', 'tone.majestic', 'tone.wise'] },
    { id: 'grumpyBear', traits: ['creature.bear', 'size.large', 'pitch.low', 'pace.slow', 'tone.gruff', 'tone.warm'] },
    { id: 'slyFox', traits: ['creature.fox', 'size.medium', 'pitch.mid', 'pace.fast', 'tone.mischievous', 'tone.playful'] },
  ],
  robot: [
    { id: 'retroBot', traits: ['machine.retro', 'pitch.mid', 'pace.steady', 'tone.monotone', 'tone.glitchy'] },
    { id: 'gentleAndroid', traits: ['machine.android', 'pitch.mid', 'pace.steady', 'tone.friendly', 'tone.calm'] },
    { id: 'shipAi', traits: ['machine.ship', 'pitch.low', 'pace.slow', 'tone.calm', 'tone.solemn'] },
    { id: 'tinyDroid', traits: ['machine.metal', 'pitch.xhigh', 'pace.fast', 'tone.friendly', 'tone.glitchy'] },
  ],
};

/** Tones one voice may carry at once (main refuses a fourth, models/voiceDesign MAX_TONES). */
export const MAX_TONES = 3;
/** Takes made per click: enough to hear a difference, few enough to wait for. */
export const TAKES_PER_FORGE = 3;
/** The free words, at most (main cuts at the same length). */
export const FREE_MAX = 300;

/** The UI languages the design talker speaks: all seven of the app's. */
export const FORGE_LANGS: readonly LangCode[] = ['fr', 'en', 'es', 'de', 'pt', 'ru', 'zh'];

/**
 * The traits after a click on `key`: a picked one is dropped; in a one-choice
 * group the new one replaces the old; a fourth tone replaces nothing and is
 * refused (the set is returned unchanged). Pure.
 */
export function toggleTrait(picked: readonly string[], key: string): string[] {
  if (picked.includes(key)) return picked.filter((k) => k !== key);
  const dot = key.indexOf('.');
  const group = FORGE_GROUPS.find((g) => g.id === key.slice(0, dot));
  if (dot < 0 || !group || !group.traits.includes(key.slice(dot + 1))) return [...picked];
  if (group.multi) {
    const inGroup = picked.filter((k) => k.startsWith(`${group.id}.`)).length;
    return inGroup >= MAX_TONES ? [...picked] : [...picked, key];
  }
  return [...picked.filter((k) => !k.startsWith(`${group.id}.`)), key];
}

/** Whether a trait belongs to a register: its group is shown there, and a tone is one of its tones. */
export function inRegister(key: string, register: ForgeRegister): boolean {
  const [group, id] = key.split('.') as [string, string | undefined];
  const r = FORGE_REGISTERS[register];
  if (!(r.groups as readonly string[]).includes(group)) return false;
  return group !== 'tone' || (id !== undefined && r.tones.includes(id));
}

/**
 * The traits kept when the register changes: those that belong to the new
 * one. A gender left beside a machine would send the talker a voice nobody
 * asked for, and a chip nobody can see.
 */
export function keepRegister(picked: readonly string[], register: ForgeRegister): string[] {
  return picked.filter((k) => inRegister(k, register));
}

/** The model the picked traits are exactly, or null once a chip moved them away from it. */
export function presetOf(picked: readonly string[], register: ForgeRegister): string | null {
  const set = new Set(picked);
  const hit = FORGE_PRESETS[register].find((p) => p.traits.length === set.size && p.traits.every((k) => set.has(k)));
  return hit?.id ?? null;
}

/**
 * A voice drawn by the die inside a register: one trait in each one-choice
 * group, one or two tones of the register. `rand` is injected (a value in
 * [0, 1)), so a test draws the same voice every time.
 */
export function rollTraits(register: ForgeRegister, rand: () => number): string[] {
  const pick = (list: readonly string[]): string | undefined => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const r = FORGE_REGISTERS[register];
  const out: string[] = [];
  for (const id of r.groups) {
    if (id === 'tone') continue;
    const trait = pick(FORGE_GROUPS.find((g) => g.id === id)?.traits ?? []);
    if (trait) out.push(`${id}.${trait}`);
  }
  const tones = [...r.tones];
  const count = rand() < 0.5 ? 1 : 2;
  for (let i = 0; i < count; i++) {
    const tone = pick(tones);
    if (!tone) break;
    out.push(`tone.${tone}`);
    tones.splice(tones.indexOf(tone), 1);
  }
  return out;
}

/** Whether there is anything to forge from: one trait, or words. */
export function canForge(picked: readonly string[], free: string): boolean {
  return picked.length > 0 || free.trim().length > 0;
}
