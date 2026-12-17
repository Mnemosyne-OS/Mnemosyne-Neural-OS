// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbMindModel — the pure half of the chat's answer modes on the orb (doc 159
 * §15): which mode comes next on a press, when « open mind » is in effect, and
 * the policy block a spoken prompt carries for them.
 *
 * The words are the chat's own (thinkingModes, promptBuilders): one dial, two
 * surfaces, so a mode means the same thing typed and spoken. No React here,
 * so the prompt builder and the tests read it without a window.
 *
 * @module components/shell/voice/orbMindModel
 */
import { getThinkingMode, THINKING_MODES, type ThinkingMode } from '../../widgets/chat/thinkingModes';
import { CLOSED_MIND_SUFFIX, OPEN_MIND_SUFFIX } from '../../widgets/chat/promptBuilders';

/** The mode after `id` on the ring's short press, as the chat rail cycles them. */
export function nextThinkingMode(id: ThinkingMode): ThinkingMode {
  const ids = THINKING_MODES.map(m => m.id);
  return ids[(ids.indexOf(id) + 1) % ids.length] ?? 'balanced';
}

/** The chat's rule: the switch counts only outside the rigorous mode. */
export function openMindActive(mode: ThinkingMode, openMind: boolean): boolean {
  return openMind && mode !== 'rigorous';
}

/**
 * The policy block of a spoken prompt: the mode's own suffix, then the
 * knowledge policy (open mind, or memory only).
 *
 * In the model's own tone (orbTone) the knowledge policy is the tone's own
 * sentence (memory as background), so no [OPEN MIND] / [MEMORY ONLY] block is
 * added: two policies on one prompt would make the model pick one at random.
 * The mode's suffix still applies, the person chose it.
 *
 * @param mode - The thinking mode
 * @param openMind - The orb's open-mind switch
 * @param freeTone - The model's own tone is on
 * @returns The block, '' when there is nothing to add (balanced, free tone)
 */
export function spokenPolicy(mode: ThinkingMode, openMind: boolean, freeTone: boolean): string {
  const knowledge = freeTone ? '' : (openMindActive(mode, openMind) ? OPEN_MIND_SUFFIX : CLOSED_MIND_SUFFIX);
  return getThinkingMode(mode).suffix + knowledge;
}
