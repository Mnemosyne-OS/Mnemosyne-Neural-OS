// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../widgets/chat/sttModels', () => ({ readSttModel: () => 'x', isGpuSidecarModel: () => false, resolveSttEngine: async () => null }));

import { isSpeechPartial } from './useConversationListen';

describe('isSpeechPartial — words heard count as speech, whatever the volume (field 2026-10-04)', () => {
  it('a new partial with real words is speech', () => {
    expect(isSpeechPartial("J'ai le droit", '')).toBe(true);
    expect(isSpeechPartial("J'ai le droit quand même", "J'ai le droit")).toBe(true);
  });
  it('the same text again is not new evidence (the sidecar repeats a settled text)', () => {
    expect(isSpeechPartial("J'ai le droit", "J'ai le droit")).toBe(false);
  });
  it('an empty or one-letter partial (a cleaned phantom) is not speech', () => {
    expect(isSpeechPartial('', 'avant')).toBe(false);
    expect(isSpeechPartial('a', '')).toBe(false);
  });
});
