// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb learns from a repair (doc 158 §23.4), on the REAL session: a
 * sentence answered as a question, then the same sentence said right and
 * acted on, leaves a pair in the store. The pieces have their own tests; this
 * one exercises the wiring (where the miss is kept, what « acted » means).
 *
 * Each sentence opens the orb (`firstUtterance`): in jsdom the spoken answer
 * never ends, so the field would wait for ever after the first one.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({ listening: false, start: async () => {}, stop: () => {} }),
}));

import { VoiceAssistant } from './VoiceAssistant';
import { readLearned } from './transcriptLearn';

const notes = () => (window.mnemo.logs.note as unknown as ReturnType<typeof vi.fn>).mock.calls.map(c => String(c[0]));
const WIDGETS = [{ id: 'agenda', label: 'Agenda' }];

/** One orb that takes `first` as the opening sentence of each opening. */
function orb(onAction: () => void) {
  const view = (open: boolean, first?: string) => (
    <VoiceAssistant open={open} variant="inline" orbSize={120} onClose={() => {}} lang="fr"
      widgets={WIDGETS} onAction={onAction} typedField {...(first ? { firstUtterance: first } : {})} />
  );
  const r = render(view(true, "Ouvre l'adjenda"));
  return { reopenWith: (first: string) => { r.rerender(view(false)); r.rerender(view(true, first)); } };
}

beforeEach(() => {
  localStorage.clear();
  (window.mnemo.logs.note as unknown as ReturnType<typeof vi.fn>).mockClear();
});

describe('VoiceAssistant — learning from a repair (§23.4)', () => {
  it('a miss, then the same sentence said right and acted on: the pair is noted, once', async () => {
    const onAction = vi.fn();
    const { reopenWith } = orb(onAction);
    await waitFor(() => expect(notes().some(n => n.startsWith('[voice] routed as ask'))).toBe(true));
    expect(onAction).not.toHaveBeenCalled();
    reopenWith("Ouvre l'agenda");
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    await waitFor(() => expect(readLearned()).toHaveLength(1));
    expect(readLearned()[0]).toMatchObject({ from: "l'adjenda", to: "l'agenda", seen: 1, used: 0 });
    expect(notes().some(n => n.startsWith("[voice] learned: «l'adjenda» → «l'agenda» (1/2)"))).toBe(true);
  });
});
