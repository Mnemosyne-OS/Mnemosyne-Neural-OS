// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitBridge — what a cartridge can do to the cockpit, one function per
 * bridge action (registered in pluginBridgeHandlers.ts under `cockpit.*`).
 *
 * The bridge hands us `pluginId`: that IS the module id. A cartridge can only
 * publish, pin and read under its own name, so two cartridges with a card
 * called "main" never collide and neither can touch the other's pins.
 *
 * Every payload is untrusted postMessage; the store's sanitizers decide what
 * survives, and a refusal is a plain result with `success: false` — never a
 * throw across the bridge for a malformed card.
 */
import {
  publishCards, pinCard, unpinCard, pinnedIds, getCockpitState, pinnedCards,
} from './cockpitStore';
import { nextHudPosition, type CockpitLevel } from './cockpitModel';
import { getCanvasViewport } from '../canvasPan';

export interface CockpitPublishResponse {
  success: true;
  accepted: number;
  dropped: number;
  pinned: string[];
}

export function cockpitPublish(pluginId: string, payload: unknown): CockpitPublishResponse {
  const cards = payload && typeof payload === 'object'
    ? (payload as { cards?: unknown }).cards
    : undefined;
  const res = publishCards(pluginId, cards);
  return { success: true, ...res };
}

export type CockpitPinResponse =
  | { success: true; pinned: string[]; level: CockpitLevel }
  | { success: false; error: string; pinned: string[] };

function idOf(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const id = (payload as { id?: unknown }).id;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

export function cockpitPin(pluginId: string, payload: unknown): CockpitPinResponse {
  const id = idOf(payload);
  if (!id) return { success: false, error: 'cockpit.pin: "id" is required', pinned: pinnedIds(pluginId) };
  const p = payload as { level?: unknown; card?: unknown };
  const level: CockpitLevel = p.level === 'plane' ? 'plane' : 'hud';
  // A fresh HUD pin lands in the right-hand column below the cards already
  // there: the HUD is the screen, which is always in front of the person.
  //
  // 🚨 A plane pin used to start at the world ORIGIN, which on an infinite
  // board is "wherever the camera is not": the cartridge was told the pin had
  // succeeded and the person saw nothing appear. Then it was placed against
  // the camera store at the moment of the press — which behind a maximized
  // cartridge window answers `0 / 1`, a camera nobody is looking at either.
  // It now gets NO spot here: the plane layer places it at its first paint,
  // against the camera of the board that draws it (CockpitPin.unplaced).
  const at = level === 'hud'
    ? nextHudPosition(pinnedCards(getCockpitState(), 'hud').map(c => c.pin), getCanvasViewport())
    : undefined;
  // A cartridge pin is a human press inside the cartridge, so it may put back
  // a card removed from the canvas — the later gesture governs.
  const pin = pinCard(pluginId, id, { level, at, card: p.card });
  return { success: true, pinned: pinnedIds(pluginId), level: pin?.level ?? level };
}

export function cockpitUnpin(pluginId: string, payload: unknown): CockpitPinResponse {
  const id = idOf(payload);
  if (!id) return { success: false, error: 'cockpit.unpin: "id" is required', pinned: pinnedIds(pluginId) };
  unpinCard(pluginId, id);
  return { success: true, pinned: pinnedIds(pluginId), level: 'hud' };
}

/** Fired on window when the person opens a card's module from the card: `{ sourceId, cardId }`. */
export const COCKPIT_CARD_OPENED_EVENT = 'mnemo:cockpit-card-opened';

/**
 * The last card each module was opened FROM, and when. A press that launches
 * the cartridge reaches it before its iframe exists, so the cartridge reads
 * this once at its mount (`cockpit.state`) and decides whether it is recent
 * enough to act on; a cartridge already open gets the event instead.
 */
const lastOpened = new Map<string, { id: string; at: string }>();

/** Records a card's "open" press and tells the window (the cartridge bridge relays it to its module). */
export function markCardOpened(sourceId: string, cardId: string): void {
  lastOpened.set(sourceId, { id: cardId, at: new Date().toISOString() });
  window.dispatchEvent(new CustomEvent(COCKPIT_CARD_OPENED_EVENT, { detail: { sourceId, cardId } }));
}

export function cockpitState(pluginId: string): { success: true; pinned: string[]; opened: { id: string; at: string } | null } {
  return { success: true, pinned: pinnedIds(pluginId), opened: lastOpened.get(pluginId) ?? null };
}

export type CockpitExportResponse =
  | { success: true; file: string; turns: number; skipped: number }
  | { success: false; error: string };

/**
 * The conversation of one agent session, written as a readable document beside
 * its own transcript.
 *
 * ⚠️ The only action here that is not about the board, and the only one that
 * WRITES to the disk — hence its own permission (`agent:export`) rather than a
 * ride on `cockpit:pin`. It is NOT scoped by `pluginId`, because the subject is
 * a transcript on disk and not a card this cartridge published: the floor is in
 * main instead, and it is double — the source must be an existing `.jsonl`
 * UNDER a known harness root, and the output never leaves that session's own
 * folder. A cartridge naming any other path is refused there, by name.
 *
 * The document is REGENERATED on every call. The session may still be running,
 * and a stale file would be the cartridge showing a conversation that has
 * moved on.
 */
export async function cockpitExportConversation(payload: unknown): Promise<CockpitExportResponse> {
  const p = (payload ?? {}) as { transcript?: unknown; title?: unknown; who?: unknown };
  const transcript = typeof p.transcript === 'string' ? p.transcript.trim() : '';
  if (!transcript) return { success: false, error: 'agent.exportConversation: "transcript" is required' };
  const title = typeof p.title === 'string' ? p.title : '';
  const w = p.who as { human?: unknown; assistant?: unknown } | undefined;
  const who = typeof w?.human === 'string' && typeof w?.assistant === 'string'
    ? { human: w.human, assistant: w.assistant }
    : undefined;
  try {
    const res = await window.mnemo.cockpit.exportMarkdown({ transcript, title, who });
    if (res?.success && res.data) {
      return { success: true, file: res.data.file, turns: res.data.turns, skipped: res.data.skipped };
    }
    return { success: false, error: res?.error ?? 'EXPORT_REFUSED' };
  } catch (err) {
    // 🚨 Never a throw across the bridge: a refusal is a plain result, like
    // every other action here.
    console.error('[cockpit] export refused:', err);
    return { success: false, error: String(err) };
  }
}
