// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Thinking modes — the unified "Mode de pensée" control for the chat toolbox.
 *
 * One dial drives BOTH retrieval (MMR λ) and generation (a system-prompt suffix),
 * from the day's findings:
 *   - Test I: MMR λ≈0.5 beats plain top-K on precision AND invention; λ=1 ≡ top-K.
 *   - Test J: a STRICT prompt drives confabulation to 0%; a LENS prompt invites bold links.
 *
 * Shared by ChatToolbox (UI) and ChatWidget (wiring the rerank + systemPrompt suffix).
 * Labels/descriptions are i18n keys (resolved via t()), never hardcoded UI strings.
 */

export type ThinkingMode = 'rigorous' | 'balanced' | 'visionary';

export interface ThinkingModeSpec {
  id:       ThinkingMode;
  /** MMR relevance↔diversity knob in [0,1]. 1 ≡ top-K (anchored), →0 exploratory. */
  lambda:   number;
  /**
   * The memory-focus selection strategy this mode implies (the precision↔exploration
   * axis, made concrete). Precision modes pick the most relevant, de-duped memories
   * (MMR); the exploration mode spreads across the relevance gradient (phyllotaxis).
   * Used when the focus control is on "Auto". See ragFocusSelect / doc 42.
   */
  focusStrategy: 'mmr' | 'phyllotaxis';
  icon:     string;
  labelKey: string;   // i18n key for the short label
  descKey:  string;   // i18n key for the one-line description
  /** Appended to the system prompt. LLM-facing instruction (not a UI string). */
  suffix:   string;
}

export const THINKING_MODES: ThinkingModeSpec[] = [
  {
    id: 'rigorous',
    lambda: 0.85,
    focusStrategy: 'mmr',
    icon: '🔬',
    labelKey: 'chat.mode_rigorous',
    descKey:  'chat.mode_rigorous_desc',
    suffix:
      '\n\n[RIGOROUS MODE] Rely strictly on the provided memory context. State only what it ' +
      'justifies; clearly label any analogy, intuition or speculation as such, in the language you ' +
      'are replying in. Do not invent facts, citations or formulas. If the context is insufficient, ' +
      'say so plainly.',
  },
  {
    id: 'balanced',
    lambda: 0.5,
    focusStrategy: 'mmr',
    icon: '⚖️',
    labelKey: 'chat.mode_balanced',
    descKey:  'chat.mode_balanced_desc',
    suffix: '',
  },
  {
    id: 'visionary',
    lambda: 0.35,
    focusStrategy: 'phyllotaxis',
    icon: '✨',
    labelKey: 'chat.mode_visionary',
    descKey:  'chat.mode_visionary_desc',
    suffix:
      '\n\n[VISIONARY MODE] Surface bold, non-obvious connections between the retrieved memories — ' +
      'links a naive reading would miss — while staying grounded in the provided context. Explore, ' +
      'connect, and flag your speculative leaps as such.',
  },
];

export const DEFAULT_THINKING_MODE: ThinkingMode = 'balanced';

// THINKING_MODES is a non-empty literal above — 'balanced' (index 1) always exists.
const BALANCED_MODE = THINKING_MODES[1] as ThinkingModeSpec;

export function getThinkingMode(id: ThinkingMode): ThinkingModeSpec {
  return THINKING_MODES.find(m => m.id === id) ?? BALANCED_MODE;
}

/**
 * Resolve a thinking mode into the two things the send path needs:
 * the augmented system prompt and the retrieval re-rank option.
 */
export function applyThinkingMode(
  baseSystemPrompt: string,
  modeId: ThinkingMode,
): { systemPrompt: string; rerank: { lambda: number } } {
  const m = getThinkingMode(modeId);
  return { systemPrompt: baseSystemPrompt + m.suffix, rerank: { lambda: m.lambda } };
}
