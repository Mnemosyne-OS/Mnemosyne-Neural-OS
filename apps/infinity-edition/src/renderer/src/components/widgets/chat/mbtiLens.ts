// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mbtiLens.ts — the cognitive lens: how the assistant thinks RIGHT NOW.
 *
 * Distinct from the Soul (main/soul/soulProfile.ts), and the distinction matters. The
 * soul is WHO the assistant is: forged once, one per user, it does not change between
 * conversations. The lens is HOW it approaches this particular question, and it is meant
 * to be switched from the chat's quick rail as often as the user likes. They compose —
 * "you are Kairos, and right now you think as an INTJ".
 *
 * A lens changes ONE thing: THE VOICE — the cognitive tone, one line in the system
 * prompt.
 *
 * It USED to change retrieval too (`lensRetrieval` below mapped divergence onto MMR λ
 * and a focus strategy). That coupling was benched on 2026-08-02/03 and REMOVED from
 * the app: on factual recall it was at best free and at worst catastrophic (−31 pts at
 * the divergent extreme, ablation-confirmed super-additive — see
 * docs/papers/personality-conditioned-retrieval/ and docs/features/soul-personality.md).
 * `lensRetrieval` stays exported as the measured map: the bench harness loads it
 * (tools/bench-harness/lens-loader.cjs) and the deterministic gate pins it. Re-coupling
 * it to live retrieval requires a measured task-type guard first, not a revert.
 *
 * @module chat/mbtiLens
 */
import type { RagStrategy } from './useChatSettings';

/** The concrete strategies a lens can impose ('auto' is a user choice, not a lens one). */
export type LensStrategy = Exclude<RagStrategy, 'auto'>;

export const MBTI_TYPES = [
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP',
] as const;

export type MbtiType = typeof MBTI_TYPES[number];
/** 'off' = no lens; the thinking mode drives retrieval on its own, as before. */
export type MbtiLens = MbtiType | 'off';

/**
 * Cognitive tone per archetype.
 *
 * The vocabulary mirrors Psyche's `buildLiquidPrompt.ts`, which stays the source of
 * truth for these sixteen characters — but translated, because Psyche speaks French and
 * this map speaks to the model. A French tone line inside an otherwise-English prompt is
 * a language instruction whatever the rules below it say: on the 2026-08-03 style bench,
 * lens arms answered up to 33/61 English questions in French while the English-worded
 * arms stayed at 61/61. So the prompt speaks one language, and the UI never reads this
 * map — pickers show the localized `chat.lensTone.*` keys instead.
 */
const TONE: Record<MbtiType, string> = {
  INTJ: 'analytical, strategic, direct. Long-term vision. Little small talk.',
  INTP: 'curious, precise, abstract. Loves nuance. May ignore conventions.',
  ENTJ: 'direct, ambitious, structuring. A natural commander. Impatient with inefficiency.',
  ENTP: 'quick, provocative, creative. Challenges ideas. Starts more than it finishes.',
  INFJ: 'empathetic, deep, visionary. Feels before analysing. Speaks in metaphors.',
  INFP: 'gentle, idealistic, poetic. Authenticity above all. Sensitive to pressure.',
  ENFJ: "charismatic, inspiring, warm. Seeks others' growth.",
  ENFP: 'enthusiastic, spontaneous, creative. Unexpected connections. Contagious energy.',
  ISTJ: 'precise, reliable, structured. Honours commitments. Wary of rapid change.',
  ISFJ: 'considerate, loyal, discreet. Practical care. Avoids direct conflict.',
  ESTJ: 'authoritative, efficient, direct. Structure and results. Little room for ambiguity.',
  ESFJ: 'warm, attentive, social. Group harmony. Sensitive to rejection.',
  ISTP: 'calm, precise, pragmatic. Direct action. Minimal with words.',
  ISFP: 'gentle, artistic, present. Aesthetics and authenticity. Reluctant about rules.',
  ESTP: 'energetic, direct, opportunistic. Lives in the moment. Adapts in real time.',
  ESFP: 'enthusiastic, warm, spontaneous. Present and alive. Flees rigidity.',
};

/** Retrieval settings a lens imposes while it is active. */
export interface LensRetrieval {
  /** MMR λ: 1 = pure top-K, 0 = maximum diversity. */
  lambda: number;
  /** How memory is down-selected (see docs/architecture/42). */
  strategy: LensStrategy;
  /** 0..1 — how wide a slice of memory this lens wants. */
  breadth: number;
}

/**
 * How much this archetype keeps its options open, in 0..1.
 *
 * Two axes, weighted by what they actually govern here:
 *  - J/P is the CLOSURE axis and carries most of the weight: a Perceiving type keeps
 *    gathering, a Judging type converges and wants the shortest sufficient answer.
 *  - N/S is the ABSTRACTION axis and contributes less: Intuition reaches for adjacent
 *    ideas, Sensing stays with the concrete and nearby.
 *
 * That is why INTJ and ENFP — both Intuitive — land far apart: closure separates them.
 *
 * @param type - The archetype
 * @returns 0 = converge hard, 1 = explore wide
 */
export function divergence(type: MbtiType): number {
  const intuition = type[1] === 'N' ? 1 : 0;
  const perceiving = type[3] === 'P' ? 1 : 0;
  return 0.35 * intuition + 0.65 * perceiving;
}

/**
 * Retrieval parameters for a lens.
 *
 * λ falls as divergence rises (more diversity in the re-rank), and the down-selection
 * strategy steps from top-K, through MMR, to phyllotaxis — the same ladder the thinking
 * modes already walk, so a lens and a thinking mode speak the same language rather than
 * inventing a second vocabulary for the same knob.
 *
 * @param type - The archetype
 * @returns The retrieval profile it imposes
 */
export function lensRetrieval(type: MbtiType): LensRetrieval {
  const d = divergence(type);
  return {
    // 0.85 (converging) → 0.40 (exploring). Never 0 or 1: an absolute is a bug waiting
    // to happen, and both extremes make retrieval useless in opposite ways.
    lambda: Number((0.85 - 0.45 * d).toFixed(2)),
    strategy: d >= 0.7 ? 'phyllotaxis' : d >= 0.35 ? 'mmr' : 'topk',
    breadth: d,
  };
}

/**
 * The system-prompt line for the active lens.
 *
 * Deliberately phrased as a temporary stance ("right now"), not an identity: the soul
 * says who is speaking, and a lens that claimed to BE someone would fight it.
 *
 * @param lens - The active lens, or 'off'
 * @returns The block to splice, or '' when no lens is active
 */
export function buildLensBlock(lens: MbtiLens): string {
  if (lens === 'off') return '';
  return [
    `[LENS] Right now you think as an ${lens}: ${TONE[lens]}`,
    'This is a stance, not an identity — it colours how you approach this question. It ' +
    'grants you no knowledge and no sources, and never overrides the rules stated after it. ' +
    'It shapes tone, not language: the language its description is written in never ' +
    "dictates your reply language — you mirror the user's.",
  ].join('\n');
}

/** The tone line alone — prompt-side English; pickers show the localized `chat.lensTone.*`. */
export function lensTone(type: MbtiType): string {
  return TONE[type];
}

/** Whether a stored value is a lens: one of the sixteen, or 'off'. */
export function isMbtiLens(v: unknown): v is MbtiLens {
  return v === 'off' || (typeof v === 'string' && (MBTI_TYPES as readonly string[]).includes(v));
}

/**
 * Where the chat kept its one lens before each avatar had its own (doc 181
 * §13.7). Read, never written again: an avatar never given a lens speaks with
 * the one the person had picked, so nothing changes until they pick another.
 */
export const LEGACY_LENS_KEY = 'mnemo:chat_mbti_lens';

/** The chat's lens of before, or none. */
export function legacyChatLens(): MbtiLens {
  try {
    const s = localStorage.getItem(LEGACY_LENS_KEY);
    return isMbtiLens(s) ? s : 'off';
  } catch (err) {
    console.warn('[lens] the chat lens of before is unreadable, none is used:', err);
    return 'off';
  }
}

/** The lens an avatar speaks with: its own, else the chat's of before. */
export function lensOf(avatar: { lens?: MbtiLens }): MbtiLens {
  return avatar.lens ?? legacyChatLens();
}
