// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbIslandLine: the pill under the bare orb speaks for every wait, and says
 * « Cold start » only from a pending start or main's model_load stage.
 */
import { describe, it, expect } from 'vitest';
import type { VoiceStatus, Warmup } from '../../../lib/voiceTurnStatus';
import { orbIslandLine } from './orbIslandLine';

const t = (key: string, p?: Record<string, string | number>) => (p?.name ? `${key}(${p.name})` : key);
const NOW = 100_000;

function status(step: VoiceStatus['step'], warmups: Warmup[] = []): VoiceStatus {
  return { step, since: NOW - 5_000, warmups };
}
const whisper: Warmup = { engine: 'stt', id: 'whisper', name: 'Whisper', since: NOW - 12_000, state: 'pending' };

describe('orbIslandLine', () => {
  it('nothing to say when she does not wait: no status, listening, speaking, error', () => {
    expect(orbIslandLine(null, NOW, t)).toBeNull();
    expect(orbIslandLine(status({ kind: 'listening' }), NOW, t)).toBeNull();
    expect(orbIslandLine(status({ kind: 'speaking' }, [whisper]), NOW, t)).toBeNull();
    expect(orbIslandLine(status({ kind: 'error', message: 'x' }), NOW, t)).toBeNull();
  });

  // Field 2026-11-19: with the engines warm after the first opening, a pill
  // kept to model loads never came back while the orb kept turning amber.
  it('every warm wait is said, with its stage, and never called cold', () => {
    for (const step of [
      { kind: 'thinking' } as const,
      { kind: 'thinking', stage: 'retrieval' } as const,
      { kind: 'transcribing' } as const,
      { kind: 'voicing', id: 'qwen3', name: 'Qwen3' } as const,
    ]) {
      const line = orbIslandLine(status(step), NOW, t);
      expect(line, step.kind).not.toBeNull();
      expect(line!.cold).toBe(false);
      expect(line!.text).not.toContain('island.cold');
    }
  });

  it('a pending start is a cold start, named with its clock', () => {
    const line = orbIslandLine(status({ kind: 'waking', engine: 'stt', id: 'whisper', name: 'Whisper' }, [whisper]), NOW, t)!;
    expect(line.cold).toBe(true);
    expect(line.text.startsWith('voiceAgent.island.cold · voiceAgent.island.loading(Whisper)')).toBe(true);
    expect(line.text).toContain('0:12');
    expect(line.ticking).toBe(true);
  });

  it('waking with no tracked start is shown, but never called cold', () => {
    const line = orbIslandLine(status({ kind: 'waking', engine: 'stt', id: 'whisper', name: 'Whisper' }), NOW, t)!;
    expect(line.cold).toBe(false);
    expect(line.text).not.toContain('island.cold');
  });

  it("main's model_load stage is a cold start", () => {
    const line = orbIslandLine(status({ kind: 'thinking', stage: 'model_load', detail: 'LFM3' }), NOW, t)!;
    expect(line.cold).toBe(true);
  });

  it('a failed start is said, in the error tone', () => {
    const failed: Warmup = { ...whisper, state: 'failed', error: 'no GPU' };
    const line = orbIslandLine(status({ kind: 'thinking' }, [failed]), NOW, t)!;
    expect(line.tone).toBe('error');
    expect(line.cold).toBe(false);
  });
});
