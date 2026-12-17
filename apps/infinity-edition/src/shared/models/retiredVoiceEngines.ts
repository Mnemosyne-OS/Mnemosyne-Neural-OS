// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * retiredVoiceEngines — the local voice engines that left the app, in ONE list
 * read by both halves (doc 31 §13.6).
 *
 * main refuses them by name (`ENGINE_RETIRED:<id>`, voiceEngines); the renderer
 * moves a stored choice off them at boot (localTtsEngines). Two copies of this
 * list would drift the day a second engine leaves: one half would refuse it
 * while the other still offered it. No imports, so the renderer can read it the
 * way it reads voiceLexicon.
 *
 * XTTS-v2 left on 2026-10-27: its licence, the CPML, is non-commercial.
 *
 * @module models/retiredVoiceEngines
 */
export const RETIRED_VOICE_ENGINES: readonly string[] = ['xtts'];
