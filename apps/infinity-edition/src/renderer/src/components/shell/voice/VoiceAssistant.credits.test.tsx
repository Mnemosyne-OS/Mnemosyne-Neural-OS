// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A spoken turn refused for want of Mnemosyne credit, on the REAL session.
 *
 * Tony, 2026-12-10: the packs go everywhere credit is asked for. The orb says
 * it has no credits left; alone, it shows the packs under the sentence; in a
 * chat, the turn it hands over carries the reason so the chat draws them.
 * A refusal buying does not fix (a bad key) shows none.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { VoiceTurn } from './VoiceAssistant';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({ listening: false, start: async () => {}, stop: () => {} }),
}));

import { VoiceAssistant } from './VoiceAssistant';

const infer = () => window.mnemo.model.infer as unknown as ReturnType<typeof vi.fn>;

/** Every real turn refused with `code`; the warm-up calls answer as usual. */
function refuseWith(code: string) {
  infer().mockImplementation(async (req: Record<string, unknown>) => (
    req.prefetchOnly === true || req.maxTokens === 1
      ? { success: true, text: '' }
      : { success: false, error: 'refused', errorCode: code }
  ));
}

function mount(onTurn?: (t: VoiceTurn) => void) {
  return render(
    <VoiceAssistant
      open variant="inline" orbSize={120} onClose={() => {}} lang="en" widgets={[]} onAction={() => {}}
      firstUtterance="What do I have today?" typedField
      {...(onTurn ? { onTurn } : {})}
    />,
  );
}

beforeEach(() => { infer().mockReset(); });

describe('VoiceAssistant — a refusal for want of credit', () => {
  it('alone: the packs show under the sentence, for no grant', async () => {
    refuseWith('no_account');
    mount();
    expect(await screen.findByTestId('voice-credit-packs', undefined, { timeout: 4000 })).toBeInTheDocument();
  });

  it('in a chat: the handed-over turn carries the reason, so the chat draws the doors', async () => {
    refuseWith('CLOUD_CREDITS_EXHAUSTED');
    const handed: VoiceTurn[] = [];
    mount(t => handed.push(t));
    await waitFor(() => expect(handed.some(t => t.role === 'assistant')).toBe(true), { timeout: 4000 });
    const answer = handed.find(t => t.role === 'assistant')!;
    expect(answer.creditBlock).toEqual({ reason: 'exhausted' });
    // The chat holds the words here, so the orb draws nothing of its own.
    expect(screen.queryByTestId('voice-credit-packs')).toBeNull();
  });

  it('a refusal buying does not fix: no packs, no reason handed over', async () => {
    refuseWith('CLOUD_AUTH_FAILED');
    const handed: VoiceTurn[] = [];
    mount(t => handed.push(t));
    await waitFor(() => expect(handed.some(t => t.role === 'assistant')).toBe(true), { timeout: 4000 });
    expect(handed.find(t => t.role === 'assistant')!.creditBlock).toBeUndefined();
  });
});
