// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's cross-check hook (doc 207 §5.1), on the REAL session: a sentence
 * nobody took (routed as a question, no planner) is handed to the decision
 * model AFTER the turn; a sentence that acted is never handed over.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, fireEvent, screen } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({ listening: false, start: async () => {}, stop: () => {} }),
}));

import { VoiceAssistant } from './VoiceAssistant';
import { liveTurns, resetLiveTurns } from '../../../lib/orbReviewLive';

const notes = () => (window.mnemo.logs.note as unknown as ReturnType<typeof vi.fn>).mock.calls.map(c => String(c[0]));
const observe = () => window.mnemo.orbNotebook.observe as unknown as ReturnType<typeof vi.fn>;
const WIDGETS = [{ id: 'agenda', label: 'Agenda' }];

function orb(first: string, onAction = vi.fn()) {
  render(
    <VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr"
      widgets={WIDGETS} onAction={onAction} typedField firstUtterance={first} />,
  );
  return onAction;
}

beforeEach(() => {
  localStorage.clear();
  (window.mnemo.logs.note as unknown as ReturnType<typeof vi.fn>).mockClear();
  observe().mockClear();
  resetLiveTurns();
});

describe('VoiceAssistant — the cross-check hook (doc 207 §5.1)', () => {
  it('a sentence answered as a question is handed to the decision model, with the router kind and the language', async () => {
    orb("Ouvre l'adjenda");
    await waitFor(() => expect(notes().some(n => n.startsWith('[voice] routed as ask'))).toBe(true));
    await waitFor(() => expect(observe()).toHaveBeenCalledTimes(1));
    expect(observe().mock.calls[0]![0]).toEqual({ text: "Ouvre l'adjenda", router: 'ask', lang: 'fr' });
  });

  it('the live feed (doc 207 §11.8) gets the heard sentence, then the answer from main on it', async () => {
    orb("Ouvre l'adjenda");
    await waitFor(() => expect(liveTurns()[0]?.review).toEqual({ state: 'skipped', reason: 'off' }));
    expect(liveTurns()[0]).toMatchObject({ text: "Ouvre l'adjenda", routed: 'ask', acted: false });
  });

  it('a turn the orb acted on goes to the live feed with no model step', async () => {
    const onAction = orb("Ouvre l'agenda");
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    await waitFor(() => expect(liveTurns()).toHaveLength(1));
    expect(liveTurns()[0]).toMatchObject({ text: "Ouvre l'agenda", acted: true });
    expect(liveTurns()[0]!.review).toBeUndefined();
  });

  it('a TYPED sentence nobody took is not handed over: the notebook collects what the orb heard', async () => {
    render(
      <VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr"
        widgets={WIDGETS} onAction={vi.fn()} typedField micOff />,
    );
    const form = await screen.findByTestId('orb-typed');
    fireEvent.change(form.querySelector('input')!, { target: { value: "Ouvre l'adjenda" } });
    fireEvent.submit(form);
    await waitFor(() => expect(notes().some(n => n.startsWith('[voice] routed as ask'))).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(observe()).not.toHaveBeenCalled();
    expect(liveTurns()).toHaveLength(0);
  });

  it('a sentence that acted is never handed over', async () => {
    const onAction = orb("Ouvre l'agenda");
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(observe()).not.toHaveBeenCalled();
  });
});

describe('VoiceAssistant — a word learned in the notebook reaches the orb (doc 207 §14.4)', () => {
  it('the router opens the window the person taught, on the real session', async () => {
    const { resetIntentCatalogueCache } = await import('../../../hooks/useIntentCatalogue');
    resetIntentCatalogueCache();
    const learned = window.mnemo.orbNotebook.learned as unknown as ReturnType<typeof vi.fn>;
    learned.mockResolvedValue({ success: true, data: { words: [
      { id: 'w', word: 'zorblax', term: 'zorblax', lang: 'fr', target: 'agenda', targetLabel: 'Agenda', entryId: 'e', sentence: 'Ouvre zorblax', at: 1 },
    ] } });
    const onAction = vi.fn();
    render(
      <VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr"
        widgets={WIDGETS} onAction={onAction} typedField micOff />,
    );
    await waitFor(() => expect(learned).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    const form = await screen.findByTestId('orb-typed');
    fireEvent.change(form.querySelector('input')!, { target: { value: 'Ouvre zorblax' } });
    fireEvent.submit(form);
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    expect(JSON.stringify(onAction.mock.calls[0])).toContain('agenda');
    learned.mockResolvedValue({ success: true, data: { words: [] } });
  });
});
