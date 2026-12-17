// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * speakerObservation.test.ts — an observation is taken only when it can mean
 * something, and it always leaves a line behind.
 *
 * The clip gate is the cost half: without it every command kept up to ~3.8 MB
 * of PCM and sent it over IPC to hear that no verdict was possible. The
 * journal line is the value half: the whole point of the check is the score
 * a human reads later, and a `console.info` reaches no file.
 */
import { describe, it, expect } from 'vitest';
import { wantsSpeakerClip, speakerCheckLine } from './speakerObservation';

describe('wantsSpeakerClip — keep a probe clip only for a calibrated voiceprint', () => {
  it('yes when the model is there and the floor was measured', () => {
    expect(wantsSpeakerClip({ success: true, data: { modelReady: true, calibration: { measured: true } } })).toBe(true);
  });

  it('no while the print is not calibrated: the verdict could only be "not measured"', () => {
    expect(wantsSpeakerClip({ success: true, data: { modelReady: true, calibration: { measured: false } } })).toBe(false);
  });

  it('no without the model on the disk', () => {
    expect(wantsSpeakerClip({ success: true, data: { modelReady: false, calibration: { measured: true } } })).toBe(false);
  });

  it('an unknown status is not a yes: failed call, no data, no reply', () => {
    expect(wantsSpeakerClip({ success: false, error: 'boom' })).toBe(false);
    expect(wantsSpeakerClip({ success: true })).toBe(false);
    expect(wantsSpeakerClip(undefined)).toBe(false);
    expect(wantsSpeakerClip(null)).toBe(false);
  });
});

describe('speakerCheckLine — one journal line per observation, never empty', () => {
  it('a verdict carries its score, which is the number being collected', () => {
    expect(speakerCheckLine({ success: true, data: { verdict: 'owner', score: 0.81234 } }, 'action'))
      .toBe('[voice] speaker check (action): owner score=0.812');
    expect(speakerCheckLine({ success: true, data: { verdict: 'other', score: 0.4 } }, 'task'))
      .toBe('[voice] speaker check (task): other score=0.400');
  });

  it('no verdict is said as such, with no invented score', () => {
    const line = speakerCheckLine({ success: true, data: { verdict: null, score: null } }, 'action');
    expect(line).toBe('[voice] speaker check (action): not measured');
    expect(line).not.toMatch(/score/);
  });

  it('a skip names its reason: a cold sidecar is never started for a journal line', () => {
    expect(speakerCheckLine({ success: true, data: { verdict: null, score: null, skipped: 'SIDECAR_COLD' } }, 'hermes'))
      .toBe('[voice] speaker check (hermes) skipped: SIDECAR_COLD');
  });

  it('a refusal names its reason', () => {
    expect(speakerCheckLine({ success: false, error: 'MODEL_MISSING' }, 'task'))
      .toBe('[voice] speaker check (task) refused: MODEL_MISSING');
  });

  it('no reply, or a reply with no verdict, is still a line', () => {
    expect(speakerCheckLine(undefined, 'action')).toBe('[voice] speaker check (action) refused: no reply');
    expect(speakerCheckLine({ success: true }, 'action')).toBe('[voice] speaker check (action) returned no verdict');
  });
});
