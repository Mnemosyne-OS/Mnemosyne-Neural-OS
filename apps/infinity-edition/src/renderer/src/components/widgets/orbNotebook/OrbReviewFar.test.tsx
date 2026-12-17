// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The review window from afar (doc 207 §11.8): it waits for a sentence, then
 * shows the last one large with what the orb did and what the model read, and
 * follows the feed live as the model's answer arrives.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useI18n } from '../../../i18n/useI18n';
import { noteOrbTurn, resetLiveTurns, settleOrbTurn } from '../../../lib/orbReviewLive';
import OrbReviewFar from './OrbReviewFar';

function Far({ enabled = true, needsDownload = false }: { enabled?: boolean | null; needsDownload?: boolean }) {
  const { t } = useI18n();
  return <OrbReviewFar enabled={enabled} needsDownload={needsDownload} threshold={0.9} t={t} />;
}

beforeEach(() => resetLiveTurns());

describe('OrbReviewFar', () => {
  it('waits for a sentence and says whether the review is on', () => {
    render(<Far />);
    expect(screen.getByTestId('orb-review-far').textContent).toMatch(/speak to the orb/i);
    expect(screen.getByText(/review on/i)).toBeTruthy();
  });

  it('shows the sentence, then the model verdict when it lands, live', () => {
    render(<Far />);
    let id = 0;
    act(() => { id = noteOrbTurn({ text: 'mets de la musique relaxante', routed: 'ask', drive: false, acted: false }); });
    const last = screen.getByTestId('orb-review-far-last');
    expect(last.textContent).toContain('mets de la musique relaxante');
    expect(last.textContent).toMatch(/treated as a question/i);
    expect(last.textContent).toMatch(/model: reading/i);

    act(() => settleOrbTurn(id, { success: true, data: { kind: 'action', confidence: 0.94, flagged: true } }));
    expect(screen.getByTestId('orb-review-far-last').textContent).toMatch(/94 %/);
    expect(screen.getByTestId('orb-review-far-last').textContent).toMatch(/added to the list to review/i);
  });

  it('a command below the threshold and a conversation say so; a turn the orb ran shows no model step', () => {
    render(<Far />);
    act(() => {
      const low = noteOrbTurn({ text: 'low', routed: 'ask', drive: false, acted: false });
      settleOrbTurn(low, { success: true, data: { kind: 'task', confidence: 0.7, flagged: false } });
      const talk = noteOrbTurn({ text: 'talk', routed: 'ask', drive: false, acted: false });
      settleOrbTurn(talk, { success: true, data: { kind: 'chat', confidence: 0.6, flagged: false } });
      noteOrbTurn({ text: "Ouvre l'agenda", routed: 'window', drive: false, acted: true });
    });
    const far = screen.getByTestId('orb-review-far');
    expect(far.textContent).toMatch(/under the 90 % threshold/i);
    expect(far.textContent).toMatch(/read as a conversation/i);
    const last = screen.getByTestId('orb-review-far-last');
    expect(last.textContent).toMatch(/window handled/i);
    expect(last.textContent).not.toMatch(/model:/i);
  });

  it('on but no model installed: never a green « on », it says the model is to download', () => {
    render(<Far needsDownload />);
    expect(screen.getByText(/on, model to download/i)).toBeTruthy();
    expect(screen.queryByText(/review on/i)).toBeNull();
  });
});
