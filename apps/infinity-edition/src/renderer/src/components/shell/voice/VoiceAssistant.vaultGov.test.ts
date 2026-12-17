// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * VoiceAssistant.vaultGov.test.ts — the orb hands the grounding to its voice
 * (doc 77 §5, M2).
 *
 * `useTextToSpeech.speakStream` skips the cloud voice when its third argument
 * names a protected vault (pinned in useTextToSpeech.vaultGov.test.ts), and
 * main stamps that list on every streamed chunk (modelHandlersVaultGov). The
 * orb is the seam between the two, and it once called `speakStream` with two
 * arguments: the guard existed and nobody passed it anything.
 *
 * Mounting the orb needs the mic, the sidecars and the canvas, so this reads
 * the source, like the repo's other drift tests. It proves the wiring is
 * WRITTEN, not that it runs: the "À regarder" step of doc 77 does that.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const src = readFileSync(resolve(__dirname, 'VoiceAssistant.tsx'), 'utf8');

describe('the orb hands the protected list to its streaming voice (doc 77 §5)', () => {
  it('every speakStream call carries a governance argument', () => {
    const calls = [...src.matchAll(/speakStream\(([^)]*)\)/g)].map(m => m[1] ?? '');
    expect(calls.length).toBeGreaterThan(0);
    for (const args of calls) {
      expect(args.split(',').length, `speakStream(${args}) carries no gov argument`).toBeGreaterThanOrEqual(3);
    }
  });

  it('the chunk handler reads the grounding BEFORE the text that may open the stream', () => {
    const handler = src.slice(src.indexOf('window.mnemo.model.onChunk('));
    const ground = handler.indexOf('chunk.readProtectedVaults');
    const text = handler.indexOf('if (chunk.text)');
    expect(ground, 'the chunk handler never reads readProtectedVaults').toBeGreaterThan(-1);
    expect(ground).toBeLessThan(text);
  });

  it('a non-streaming answer reads the grounding from the result', () => {
    expect(src).toMatch(/res\?\.readProtectedVaults/);
  });

  it('each turn starts from an empty grounding', () => {
    expect(src).toMatch(/groundedInRef\.current = \{ protectedVaults: \[\] \}/);
  });
});
