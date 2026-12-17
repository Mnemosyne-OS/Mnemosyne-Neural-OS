// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cardAttention — the human's half of the taskbar flash a card asked for.
 *
 * The agent door HOLDS the flash under the card's source id
 * (`lib/windowAttention`, one holder per session) so that session B's routine
 * update cannot switch off a flash session A still needs. A press on the card
 * is the eye arriving (doc 110 §9.2), and it must let go of THAT hold — never
 * flip the raw `window.attention(false)` switch. The raw switch left the hold
 * library believing the flash was still on, so the next session to ask for
 * the eye changed no union and the taskbar stayed dark for it (verifier pass,
 * 2026-09-26).
 *
 * Both layers call this: the plane is where a card arrives since §14.3, the
 * HUD is where the human promotes it.
 *
 * @module canvas/cockpit/cardAttention
 */
import { holdWindowAttention } from '../../../lib/windowAttention';

/**
 * The name the door holds the flash under is the card's SOURCE id
 * (`agent:<session>`): `agentDoor.holdFor` and this function must agree, and
 * `cardAttention.test.ts` pins that they do.
 */
export function releaseCardAttention(sourceId: string): void {
  holdWindowAttention(sourceId, false);
}
