// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbWelcomeModel — what the welcome cards beside the orb say on an empty
 * desktop (doc 31 §14.14). Tony, 2026-10-16, on the new-desktop / new-user
 * screen: two more cards, « activation des gestes, lien vers les réglages,
 * contrôle par la voix et le geste » and « demander l'activation du wallet,
 * vérifier si les clés API sont OK, si le modèle d'embedding est OK ».
 *
 * Pure: each answer comes in raw from its channel and leaves as a verdict.
 * 🎭 « Could not read » is its own verdict everywhere, never « off » nor
 * « none »: telling someone they have no licence, no key or no model because a
 * channel did not answer would send them to fix what is not broken.
 *
 * @module shell/floatingOrb/orbWelcomeModel
 */
import { interpretPrereqs } from '../../beta/documentPrereqs';

export type GestureVerdict = 'on' | 'off' | 'unknown';
export type LicenseVerdict = 'no-wallet' | 'licensed' | 'unlicensed' | 'unknown';
export type KeysVerdict = { kind: 'ok'; count: number } | { kind: 'none' } | { kind: 'locked' } | { kind: 'unknown' };
export type EmbedVerdict = 'ok' | 'missing' | 'unknown';
export type HearingVerdict = 'ready' | 'none' | 'unknown';
export type VoiceVerdict = 'system' | 'local' | 'elevenlabs';

/**
 * Can she hear? `read` is what resolveEngine answered, wrapped so a channel
 * that did not answer (null) stays apart from « no engine » ({ engine: null }).
 */
export function hearingVerdict(read: unknown): HearingVerdict {
  const r = read as { engine?: unknown } | null;
  if (!r || !('engine' in r)) return 'unknown';
  return r.engine === null ? 'none' : 'ready';
}

/** `gesture:get`'s answer. */
export function gestureVerdict(res: unknown): GestureVerdict {
  const r = res as { success?: boolean; data?: { enabled?: unknown } } | null;
  if (!r || r.success !== true || typeof r.data?.enabled !== 'boolean') return 'unknown';
  return r.data.enabled ? 'on' : 'off';
}

/** The sovereign wallet's address and the licence verdict (doc 33): three states, never a guess. */
export function licenseVerdict(wallet: unknown, license: unknown): LicenseVerdict {
  const w = wallet as { address?: unknown } | null;
  if (w && w.address === null) return 'no-wallet';
  const l = license as { success?: boolean; data?: { licensed?: unknown; unverified?: unknown } } | null;
  if (!l || l.success !== true || typeof l.data?.licensed !== 'boolean') return 'unknown';
  if (l.data.licensed) return 'licensed';
  // An unverified « no » is « nobody checked », not « no licence » (doc 63 §15).
  return l.data.unverified === true ? 'unknown' : 'unlicensed';
}

/** `model:getCloudKeyStatus`: how many providers have a key, or a store that refused to open. */
export function keysVerdict(status: unknown): KeysVerdict {
  const s = status as { providers?: unknown; unreadable?: unknown; serviceAccountJsonPath?: unknown } | null;
  if (!s || !Array.isArray(s.providers)) return { kind: 'unknown' };
  if (typeof s.unreadable === 'string') return { kind: 'locked' };
  const count = s.providers.length + (typeof s.serviceAccountJsonPath === 'string' ? 1 : 0);
  return count > 0 ? { kind: 'ok', count } : { kind: 'none' };
}

/** The embedder: the quest's own rule (documentPrereqs), with « could not read » kept apart. */
export function embedVerdict(config: unknown, installed: unknown, localEmbedIds: readonly string[]): EmbedVerdict {
  const mode = (config as { embeddingMode?: unknown } | null)?.embeddingMode;
  const ids = Array.isArray(installed)
    ? installed.map(m => (m as { id?: unknown } | null)?.id).filter((x): x is string => typeof x === 'string')
    : null;
  if (mode !== 'cloud' && ids === null) return 'unknown';
  const missing = interpretPrereqs({
    embeddingMode: typeof mode === 'string' ? mode : null,
    installedIds: ids,
    localEmbedIds,
    pendingOcrPdfs: null,
  }).some(p => p.kind === 'embedder-missing');
  return missing ? 'missing' : 'ok';
}

/** A box on the screen. */
export interface WelcomeBox { x: number; y: number; width: number; height: number }

/** The cards' width, and the gap to her and between them. */
export const WELCOME_CARD_W = 300;
export const WELCOME_GAP = 24;
const MARGIN = 12;

/**
 * [DOC-31 §14.14] The entrance: where each card comes from and when it lands
 * (the stylesheet's .orb-welcome-in reads these). The help card from her left,
 * the column from her right one after the other, the first-app card from below.
 */
export const WELCOME_ENTRANCE = {
  help: { x: '-28px', y: '0px', delay: 200 },
  audio: { x: '28px', y: '0px', delay: 420 },
  voice: { x: '28px', y: '0px', delay: 560 },
  setup: { x: '28px', y: '0px', delay: 700 },
  firstApp: { x: '0px', y: '24px', delay: 880 },
} as const;
export type WelcomeEntranceKey = keyof typeof WELCOME_ENTRANCE;

/** The style that hands one card its side and its turn. */
export function entranceStyle(key: WelcomeEntranceKey): Record<string, string> {
  const e = WELCOME_ENTRANCE[key];
  return { '--owx': e.x, '--owy': e.y, '--owd': `${e.delay}ms` };
}

/** The « first app » card under her: its width, and the room left above it for her text field. */
export const FIRST_APP_W = 460;
const FIELD_ROOM = 64;

/**
 * [DOC-31 §14.14] The band under her, from below her text field to the free
 * area's floor, and the card's left so it is centred on her (kept inside the
 * screen). Tony, 2026-10-16: « ajoute un bloc pour dire ajoute ta première app,
 * séparé en deux : memory pack ».
 */
export function firstAppPlace(orb: WelcomeBox, free: WelcomeBox): { left: number; top: number; height: number } {
  const left = Math.max(free.x + MARGIN, Math.min(orb.x + orb.width / 2 - FIRST_APP_W / 2, free.x + free.width - MARGIN - FIRST_APP_W));
  const top = orb.y + orb.height + FIELD_ROOM;
  return { left: Math.round(left), top: Math.round(top), height: Math.max(0, Math.round(free.y + free.height - MARGIN - top)) };
}

/** How many apps are installed, from `plugins.getInstalled`; null when it could not be read. */
export function installedAppCount(res: unknown): number | null {
  const r = res as { success?: boolean; plugins?: unknown } | null;
  return r && r.success === true && Array.isArray(r.plugins) ? r.plugins.length : null;
}

/** Where the column of cards stands: on her right, pushed left so it is never cut by the screen. */
export function welcomeColumnX(orb: WelcomeBox, free: WelcomeBox): number {
  const right = free.x + free.width - MARGIN - WELCOME_CARD_W;
  return Math.max(free.x + MARGIN, Math.min(orb.x + orb.width + WELCOME_GAP, right));
}

/**
 * [DOC-31 §14.14] A band of the free area centred on her middle, as tall as it
 * can be while staying symmetric (Tony, 2026-10-16: « tu peux centrer ? »).
 * Whatever is laid in it and centred by the layout sits level with her, at any
 * height, measured by nobody; a card taller than the band starts at its top.
 */
export function centredBand(orb: WelcomeBox, free: WelcomeBox): { top: number; height: number } {
  const mid = orb.y + orb.height / 2;
  const half = Math.max(0, Math.min(mid - (free.y + MARGIN), free.y + free.height - MARGIN - mid));
  return { top: Math.round(mid - half), height: Math.round(half * 2) };
}
