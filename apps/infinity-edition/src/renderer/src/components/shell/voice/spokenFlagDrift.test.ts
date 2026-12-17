// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * spokenFlagDrift.test.ts — `spoken` must mean spoken.
 *
 * VoiceAssistant is the ONLY sender of `InferRequest.spoken` (through
 * voiceRetrieval.ts since doc 31 §12.5: one builder for the turn AND for the
 * prefetch sent during the silence before it), and it used to send `!useLocal`. So a field named `spoken` actually meant "spoken AND
 * cloud-routed". That was harmless while its single reader was the
 * Mnemosyne-Cloud character budget — already gated on the sponsored route,
 * which a local turn never takes — and it became a trap the moment anything
 * else asked "is this turn spoken?".
 *
 * The cross-encoder guard (doc 84 §15.12) asks exactly that. On the old value it
 * would have skipped cloud voice and left LOCAL voice paying 1–9 s of silence
 * before the first word — the case where the CPU is already busiest, because the
 * local LLM and the re-ranker are fighting for the same cores.
 *
 * A drift test rather than a component test: VoiceAssistant is a large stateful
 * component and mounting it proves nothing about this, while the defect is
 * exactly one literal. Same idiom as `dismissEventDrift` / `bootImportsDrift`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = readFileSync(join(__dirname, 'voiceRetrieval.ts'), 'utf8');
const ORB = readFileSync(join(__dirname, 'VoiceAssistant.tsx'), 'utf8');
const SPOKEN_REQUEST = readFileSync(join(__dirname, 'spokenRequest.ts'), 'utf8');

/**
 * The value assigned to `spoken:`, verbatim.
 *
 * 🪤 Read and compared, never negated with a lookahead: `/spoken:\s*(?!true)/`
 * looks correct and matches `spoken: true` anyway, because `\s*` backtracks to
 * zero characters and the lookahead then sees " true". A guard that passes on
 * the value it exists to reject is worse than no guard.
 */
const values = [...SRC.matchAll(/\bspoken:\s*([^,\n]+)/g)].map(m => m[1]!.trim().replace(/\s+as const$/, ''));

describe('the spoken flag says what it means', () => {
  it('sends exactly `true`, with nothing conditional about it', () => {
    expect(
      values,
      'VoiceAssistant must send `spoken: true` for every spoken turn.\n' +
      'A route-derived value (e.g. `!useLocal`) silently excludes LOCAL voice\n' +
      'turns from every guard that trusts the flag — including the one that keeps\n' +
      'the re-ranker off spoken turns. Route decisions belong in `forceMode`.',
    ).toEqual(['true']);
  });

  it('is still the only sender, so this file is still the right place to pin it', () => {
    // If a second sender appears, this guard covers half the surface and the
    // person adding it needs to know that.
    expect(values).toHaveLength(1);
    // The orb spreads the builder; a literal of its own would be a second sender.
    // [DOC-31 §12.13] Its turn and its early answer go through spokenRequest.ts,
    // which spreads the builder too; its prefetch still calls it directly.
    for (const file of [ORB, SPOKEN_REQUEST]) expect([...file.matchAll(/\bspoken:\s*([^,\n]+)/g)]).toHaveLength(0);
    expect(SPOKEN_REQUEST).toContain('...voiceRetrievalFields(');
    expect(ORB).toContain('...buildSpokenRequest(');
    expect(ORB).toContain('voiceRetrievalFields(');
  });
});
