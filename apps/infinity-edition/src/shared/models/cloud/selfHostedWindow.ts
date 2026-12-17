// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * selfHostedWindow.ts — the context window of the user's own server, as the user
 * DECLARED it.
 *
 * Every other route knows its window: the local worker reports the one it got,
 * a cloud model has a published one. A self-hosted server has neither. Ollama's
 * OpenAI-compatible `/v1` takes no `num_ctx`, and the window it runs a model at is
 * not the one the model was trained for: Ollama defaults to 4 096 tokens under
 * 24 GiB of VRAM (docs.ollama.com/context-length) while `/api/show` reports the
 * trained maximum (32 768 for Qwen 2.5). Reading that number would budget nothing
 * in the exact case that needs a budget. So the window is declared by the person,
 * never inferred (doc 31 §8), and an empty field means "unknown": the route keeps
 * today's behaviour, because an unknown is not a refusal.
 *
 * Measured 2026-10-17 on a dumped 5-note prompt: ~4 450 real tokens of system
 * prompt went to a server that most likely ran at 4 096.
 *
 * ⚠️ NO IMPORTS: the renderer bundles this file to validate the field as typed,
 * and an import here would pull main-process code into the renderer (the
 * `selfHostedUrl.ts` rule).
 *
 * @module models/cloud/selfHostedWindow
 */

/** Below this, the instructions alone do not fit: the value is a typo, not a server. */
export const MIN_DECLARED_WINDOW = 1024;

/** Above this, the value is a typo too (no shipped model reads ten million tokens). */
export const MAX_DECLARED_WINDOW = 10_000_000;

/**
 * Reads a declared window from whatever the config or the field holds.
 *
 * @param raw - A number, a numeric string as typed, or anything else
 * @returns The window in tokens, or null when nothing usable was declared
 */
export function parseDeclaredWindow(raw: unknown): number | null {
  let n: number;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string' && /^\s*\d+\s*$/.test(raw)) n = Number(raw.trim());
  else return null;
  if (!Number.isInteger(n) || n < MIN_DECLARED_WINDOW || n > MAX_DECLARED_WINDOW) return null;
  return n;
}

/**
 * The window to budget a turn against on the self-hosted route.
 *
 * @param cloud - The cloud block of the model config
 * @returns The declared window, or null when the route is not self-hosted or none was declared
 */
export function selfHostedBudgetWindow(cloud: { provider?: string; contextWindow?: unknown } | undefined): number | null {
  if (cloud?.provider !== 'selfhosted') return null;
  return parseDeclaredWindow(cloud.contextWindow);
}
