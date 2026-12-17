// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/reviewHandlers.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { KeptAssist } from '../review/reviewTranscript';
import type { TranscriptState } from '../review/reviewTranscriptJob';

/** What `review:transcript` answers: where the transcript stands, and the proposals made from it. */
export type TranscriptAnswer = TranscriptState & { assist: KeptAssist | null };
