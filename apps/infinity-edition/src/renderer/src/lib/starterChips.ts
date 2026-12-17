// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * starterChips.ts — the buttons under « Qu'est-ce que je peux faire pour
 * toi ? » when the orb opens or a chat is empty (field 2026-10-04: « les gens
 * sont habitués à ça »).
 *
 * Pure. Each chip either SENDS a whole sentence or STARTS one: the orb (or the
 * chat input) gets the beginning — « La météo à » — and the person says or
 * types the rest. The sentences are the ones the existing routes already
 * understand (weather card, day context, task trigger, the assistant's name),
 * so a chip adds no route of its own.
 *
 * 🚨 A chip is shown only when what it leads to works on THIS machine: the
 * image chip needs the task engine installed, and an unknown answer hides it
 * (a button that leads to a refusal reads as a broken app). The assistant is
 * the actor in every label; no engine is ever named (Irina IS the assistant).
 *
 * @module lib/starterChips
 */

export type StarterChipId = 'weather' | 'day' | 'memory' | 'task' | 'image';

export type StarterChip =
  /** The whole sentence goes as the question. */
  | { id: StarterChipId; label: string; kind: 'send'; text: string }
  /** `prefix` waits for the rest; `ask` is what the orb says to get it. */
  | { id: StarterChipId; label: string; kind: 'complete'; prefix: string; ask: string };

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export interface StarterChipInput {
  t: Translate;
  /** The assistant's name, as the person chose it. Empty = none chosen. */
  assistantName: string;
  /** Is the task engine installed? `null` = not known yet (the chip hides). */
  tasksReady: boolean | null;
  /** The app's language. */
  locale: string;
  /**
   * Where the chips show. The written chat has no weather card and no typed
   * task trigger yet: those two sentences would go to the model, so the chat
   * does not offer them. Default 'orb'.
   */
  surface?: 'orb' | 'chat';
}

/**
 * The languages the orb's routes read (weather card, day context, task
 * trigger: fr/en/es word lists). Elsewhere those chips would start a sentence
 * no route understands, so they are not offered.
 */
const ROUTED_LANGS = new Set(['fr', 'en', 'es']);

/** The chips to show, in order. */
export function starterChips({ t, assistantName, tasksReady, locale, surface = 'orb' }: StarterChipInput): StarterChip[] {
  const routed = ROUTED_LANGS.has(locale.slice(0, 2).toLowerCase());
  const orb = surface === 'orb';
  const chips: StarterChip[] = [];
  if (routed && orb) chips.push({ id: 'weather', label: t('starters.weather.label'), kind: 'complete', prefix: t('starters.weather.prefix'), ask: t('starters.weather.ask') });
  if (routed) chips.push({ id: 'day', label: t('starters.day.label'), kind: 'send', text: t('starters.day.text') });
  chips.push({ id: 'memory', label: t('starters.memory.label'), kind: 'complete', prefix: t('starters.memory.prefix'), ask: t('starters.memory.ask') });
  if (routed && orb) chips.push({ id: 'task', label: t('starters.task.label'), kind: 'complete', prefix: t('starters.task.prefix'), ask: t('starters.task.ask') });
  if (tasksReady === true) {
    // The router hands a sentence to the task engine only after the
    // assistant's NAME (doc 123 §10.1); without a chosen name « Hermes » is
    // the accepted trigger. The name is part of the sentence, not the label.
    const caller = assistantName.trim() || 'Hermes';
    chips.push({ id: 'image', label: t('starters.image.label'), kind: 'complete', prefix: t('starters.image.prefix', { name: caller }), ask: t('starters.image.ask') });
  }
  return chips;
}

/** The sentence a completed chip sends: its beginning, then what was said. */
export function completeStarter(prefix: string, rest: string): string {
  const tail = rest.trim();
  return tail ? `${prefix.trim()} ${tail}` : prefix.trim();
}

/** Words a question must have to stand on its own: « Lyon ? » said rising is still a place. */
const OWN_QUESTION_WORDS = 4;

/**
 * True when what was said or typed after a chip is a question of its own,
 * sent as is, never glued on (« Que dit ma mémoire sur » + « Est-ce que tu
 * peux m'aider ? » was a question nobody asked). A short ending said with a
 * rising tone, that Whisper writes with « ? », is still the chip's ending.
 * Length alone says nothing: a task's ending can be a whole sentence.
 */
export function isOwnSentence(rest: string): boolean {
  const tail = rest.trim();
  if (!/[?？]\s*$/.test(tail)) return false;
  // The words, not the « ? » French typography sets apart with a space.
  const words = tail.replace(/[?？]\s*$/, '').trim().split(/\s+/).filter(Boolean);
  return words.length >= OWN_QUESTION_WORDS;
}

/**
 * The sentence a chip waiting for its ending sends, the ONE rule for every
 * reader of the words heard (the final turn and the pause that pre-loads it):
 * nothing waiting, or a question of its own, is sent as heard; words that
 * already begin with the chip's start (« La météo à Caracas » said whole after
 * « Météo ») are not given it twice; anything else finishes the chip.
 */
export function withPendingStarter(prefix: string | null, heard: string): string {
  if (!prefix || isOwnSentence(heard)) return heard;
  const start = prefix.trim().toLocaleLowerCase();
  if (heard.trim().toLocaleLowerCase().startsWith(start)) return heard;
  return completeStarter(prefix, heard);
}
