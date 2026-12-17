// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * localTtsModel — the pure values behind the local neural TTS cards:
 *   ✦ CLONE_MAX_SECONDS / CLONE_MIN_SECONDS — the voice-clone sample bounds
 *   ✦ runtimeIdOf — registry id of an engine's resident model
 *   ✦ piperVoiceLabel / piperOptions — what the Piper dropdown lists
 *
 * Kept out of the section components because a .tsx that also exports values
 * is a Fast Refresh boundary ([[fast-refresh-mixed-exports]]).
 *
 * @module settings/pages/voice/localTtsModel
 */
import { LOCAL_TTS_ENGINES } from '../../../widgets/chat/localTtsEngines';

const PIPER_ENGINE = LOCAL_TTS_ENGINES.find(e => e.id === 'piper');

/** Max length of a voice-clone reference recording. A longer clean sample
 *  clones better (Qwen3 speaks from its first 20 s); 60 s is plenty and bounds
 *  the upload. */
export const CLONE_MAX_SECONDS = 60;

/**
 * Below this, the sample is kept and SAID to be short.
 *
 * 🎭 Not a measurement made here: it is the lower end of the 15-60 s this card
 * has always recommended, so the line quotes that recommendation rather than
 * claiming a likeness figure nobody measured. A four-second sample is saved
 * like any other — the recorder refuses nothing — and the card that reported
 * `✓ Voix enregistrée` for it was the only thing anybody had to go on.
 */
export const CLONE_MIN_SECONDS = 15;

/** Registry id for an engine's resident model. Piper has none: it runs a
 *  process per utterance and holds nothing between them. Qwen3's is its
 *  resident tts-server (doc 31 §13.5); on the one-shot CLI path the registry
 *  simply never lists it, and the Unload button stays hidden by that. */
export const runtimeIdOf = (engine: string): string | null =>
  engine === 'piper' ? null : engine === 'qwen3' ? 'tts-qwen3' : `tts:${engine}`;

// Pretty label for a Piper voice id: prefer the curated label, else derive
// "Name · locale · quality" from the id (fr_FR-tom-medium → "Tom · fr_FR · medium").
export const piperVoiceLabel = (id: string): string => {
  const curated = PIPER_ENGINE?.voices.find(v => v.id === id);
  if (curated) return curated.label;
  const [locale, name, quality] = id.split('-');
  const cap = name ? name.charAt(0).toUpperCase() + name.slice(1) : id;
  return `${cap} · ${locale ?? ''}${quality ? ` · ${quality}` : ''}`;
};

// Piper dropdown = every installed voice (union with curated + current pick),
// so voices added via the browser show up immediately.
export const piperOptions = (piperInstalled: string[], cur: string | undefined): { id: string; label: string }[] => {
  const ids = new Set<string>(piperInstalled);
  for (const v of PIPER_ENGINE?.voices ?? []) if (piperInstalled.length === 0) ids.add(v.id); // pre-load fallback
  if (cur) ids.add(cur);
  return [...ids].sort().map(id => ({ id, label: piperVoiceLabel(id) }));
};
