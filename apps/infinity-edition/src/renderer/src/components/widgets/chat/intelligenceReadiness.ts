// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * intelligenceReadiness — can this machine actually answer a question right now?
 *
 * Pure interpretation of the four signals that decide it: stored cloud keys, a
 * Vertex service account, a local chat GGUF sitting on disk, and the sponsored
 * credit account. Everything here is a total function over already-gathered
 * probes so the verdict is testable without a live app (the gathering lives in
 * useIntelligenceReadiness).
 *
 * The whole point of this module is a distinction the UI kept collapsing:
 *
 *   absent  — the probe answered, and there is nothing there
 *   zero    — the probe answered a real number, and that number is 0
 *   unknown — the probe did not answer
 *
 * `credits:status` makes this unavoidable rather than academic. It answers
 * `{ success: false }` for a locked wallet, an offline machine, a 404 from the
 * gate and a wallet with no account — indistinguishable from here. So a failed
 * credit read can never be rendered as "you have no credits". It CAN, however,
 * be rendered as "the credit service is unreachable", because the sponsored
 * route runs through that same gate: if the balance cannot be read, that route
 * cannot serve a question either. Same fact, honest wording.
 *
 * @module chat/intelligenceReadiness
 */

/** A registry entry, narrowed to what the local-model recommendation needs. */
export interface RegistryChatModel {
  id: string;
  label?: string;
  task?: string;
  /** Registry RAM floor in GB — model file + headroom, as ModelManager computes it. */
  minRamGb?: number;
}

/** The credit account as the wallet reports it, or why it could not be read. */
export type CreditProbe =
  | { kind: 'account'; status: string; grantedUsdMicro: number; usedUsdMicro: number }
  /** The IPC answered, but the balance could not be obtained (offline, locked, no account). */
  | { kind: 'unreadable' };

/** Everything gathered from the bridges. `null` ALWAYS means "could not read". */
export interface ReadinessProbes {
  /** Cloud providers holding a stored key. null = model:getCloudKeyStatus failed. */
  cloudProviders: string[] | null;
  /** A Vertex service-account JSON path is configured. Rides the same probe as
   *  cloudProviders, so it is only meaningful when that one answered. */
  vertexConfigured: boolean;
  /** Local chat GGUFs installed AND present on disk. null = the probe failed. */
  readyLocalModels: number | null;
  /** The sponsored wallet, or its unreadability. */
  credits: CreditProbe;
}

export type ReadinessVerdict =
  /** At least one route can serve a question. */
  | 'ready'
  /** Every probe answered; nothing at all is configured. */
  | 'none'
  /** The credit account is the only route and its balance is spent. */
  | 'exhausted'
  /** Nothing configured locally AND the credit gate could not be reached. */
  | 'offline'
  /** A structural probe failed — we do not know enough to claim anything. */
  | 'unknown';

/** Remaining credit in micro-USD, floored at 0. Exported for the card's readout. */
export function remainingUsdMicro(c: CreditProbe): number | null {
  if (c.kind !== 'account') return null;
  return Math.max(0, c.grantedUsdMicro - c.usedUsdMicro);
}

/**
 * The verdict.
 *
 * Order matters: `ready` wins over everything (one working route is enough), and
 * `unknown` beats every negative verdict, because a blocking screen raised on a
 * probe that never answered invents the very outage it reports.
 */
export function interpretReadiness(p: ReadinessProbes): ReadinessVerdict {
  const hasCloudKey = (p.cloudProviders?.length ?? 0) > 0;
  const hasVertex = p.cloudProviders !== null && p.vertexConfigured;
  const hasLocal = (p.readyLocalModels ?? 0) > 0;

  const credit = remainingUsdMicro(p.credits);
  const creditUsable = p.credits.kind === 'account'
    && p.credits.status === 'active'
    && (credit ?? 0) > 0;

  if (hasCloudKey || hasVertex || hasLocal || creditUsable) return 'ready';

  // Below this line nothing can serve a question. What we may SAY about it
  // depends entirely on which probes actually answered.

  // A structural probe went silent: we cannot even assert "no key configured".
  if (p.cloudProviders === null || p.readyLocalModels === null) return 'unknown';

  // Nothing local, and the gate did not answer. The sponsored route rides that
  // same gate, so it is genuinely unusable — but the balance stays unknown.
  if (p.credits.kind === 'unreadable') return 'offline';

  // An active account whose balance is spent is a different sentence from an
  // account that was never opened: one needs a top-up, the other a choice.
  if (p.credits.status === 'active' && credit === 0) return 'exhausted';

  return 'none';
}

/**
 * The largest chat model the machine can actually host, and whether any fits.
 *
 * Computed from the live registry rather than a hand-written list — a fourth
 * hardcoded model table is exactly how a decommissioned model stayed on screen
 * for months (see ChatModelPill). Measured against FREE memory, the same figure
 * the loading ritual checks before it loads a GGUF, so the door cannot promise
 * what the next screen refuses.
 *
 * @param registry - model:getRegistry output, or null when it could not be read
 * @param freeGb - free physical memory in GB, or null when unmeasured
 * @returns the recommendation, or null when either input is unknown (no claim)
 */
export function recommendLocalModel(
  registry: RegistryChatModel[] | null,
  freeGb: number | null,
): { model: RegistryChatModel; ramGb: number } | { model: null; ramGb: number } | null {
  if (registry === null || freeGb === null) return null;
  const chat = registry.filter(m => m.task === 'chat' && typeof m.minRamGb === 'number');
  if (chat.length === 0) return null;
  const fits = chat.filter(m => (m.minRamGb as number) <= freeGb);
  if (fits.length === 0) return { model: null, ramGb: freeGb };
  // Biggest floor that still fits = the most capable model this machine can hold.
  const best = fits.reduce((a, b) => ((b.minRamGb as number) > (a.minRamGb as number) ? b : a));
  return { model: best, ramGb: freeGb };
}

/**
 * Latch key: this install has had a working intelligence at least once.
 *
 * The gate is a FIRST-RUN affordance, not a permanent guard. Someone who has
 * been chatting for a month and then removes their key does not need a tutorial
 * card — they need the error message, which already exists and which they can
 * read. So the card is shown only while this latch is unset, and the latch is
 * set the first time a route is genuinely usable. It never comes back.
 */
export const INTELLIGENCE_SEEN_KEY = 'mnemo:intelligenceReady';

/** Has this install ever been able to answer a question? Storage-failure safe. */
export function hasEverBeenReady(): boolean {
  try { return localStorage.getItem(INTELLIGENCE_SEEN_KEY) === '1'; } catch (err) {
    // Same failure markEverReady() already logs, on the read side: a blocked
    // localStorage is not worth a user-facing error, but silently returning
    // `true` (never show the first-run card again) with no trail at all made
    // this the one asymmetric catch in the pair.
    console.warn('[intelligenceReadiness] could not read first-run state:', err);
    return true;
  }
}

/** Latch it — called once, the first time the verdict is 'ready'. */
export function markEverReady(): void {
  try { localStorage.setItem(INTELLIGENCE_SEEN_KEY, '1'); } catch (err) {
    // A blocked localStorage is not worth a user-facing error; the only cost is
    // that the first-run card may be shown again next session.
    console.warn('[intelligenceReadiness] could not latch first-run state:', err);
  }
}
