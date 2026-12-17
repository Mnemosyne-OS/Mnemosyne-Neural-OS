// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chantierAbsorb — which cockpit cards the board never draws, because the
 * Chantier carries them (doc 158 §4 and §11).
 *
 * Tony, 2026-10-15: « la frise remplace les cartes agent:, les cartes à
 * boutons (Hermes, herdr) restent », then the same morning, the window open
 * or not: « vire-moi ces tuiles ». A coding session is a robot on the
 * Chantier and nothing on the board. The rule is written on what a card IS,
 * never on a list of prefixes:
 *
 * - it comes through the agent door (`agent:<session>`),
 * - it carries what a transcript MEASURED (`stats`): a coding session the
 *   hook reads — a Hermes run or a herdr pane never has stats,
 * - and it asks nothing a robot cannot answer: no buttons, no deadline, no
 *   reply that goes into a terminal (`replyable`).
 *
 * A card that asks for a gesture the frise does not carry stays on the board,
 * by construction.
 *
 * 🚨 An agent waiting for the person must still reach them with the window
 * closed: the agent door keeps flashing the taskbar until a press releases
 * it, and the card that took that press is gone. The chubi carry that news
 * now (doc 265 §6): a press on one opens the Chantier, where the robot takes
 * the reply.
 *
 * ⚠️ This is a DRAWING rule. Pins stay (the agent door answers « pinned » to
 * the agent and holds the flash only for a card on the board), and
 * `pinnedCards`, `finishedCards` and the memory offer's counts are untouched.
 *
 * @module canvas/cockpit/chantierAbsorb
 */
import { AGENT_SOURCE_PREFIX, type CockpitCard } from './cockpitModel';

/** A coding-session card the board never draws: agent door, measured stats, nothing to press. */
export function absorbedByChantier(sourceId: string, card: CockpitCard): boolean {
  return sourceId.startsWith(AGENT_SOURCE_PREFIX)
    && card.stats !== null
    && card.actions.length === 0
    && card.deadlineAt === null
    && card.replyable !== true;
}

/** The entries a layer still draws: every coding-session card is the Chantier's. */
export function withoutAbsorbed<T extends { sourceId: string; card: CockpitCard }>(entries: T[]): T[] {
  return entries.filter(e => !absorbedByChantier(e.sourceId, e.card));
}
