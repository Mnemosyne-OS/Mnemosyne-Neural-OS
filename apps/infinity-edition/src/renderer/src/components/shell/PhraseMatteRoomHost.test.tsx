// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The « free the graphics card? » dialog (doc 189 §3): shown when main asks,
 * it lists what holds the card, and only « Free and cut » answers 'free'.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import PhraseMatteRoomHost from './PhraseMatteRoomHost';

const question: PhraseMatteRoomQuestion = {
  requestId: 'req-1', freeMb: 2_300, needMb: 5_900,
  holders: [{ id: 'llm', kind: 'llm', detail: 'Qwen3.5 9B', approxBytes: 5_600_000_000 }],
};

function mount() {
  let push: ((q: PhraseMatteRoomQuestion) => void) | null = null;
  vi.mocked(window.mnemo.phraseMatte.onAskRoom).mockImplementationOnce((cb) => { push = cb; return () => {}; });
  render(<PhraseMatteRoomHost />);
  act(() => { push!(question); });
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('PhraseMatteRoomHost', () => {
  it('renders nothing until main asks', () => {
    render(<PhraseMatteRoomHost />);
    expect(screen.queryByTestId('phrase-matte-room')).toBeNull();
  });

  it('lists what holds the card', () => {
    mount();
    expect(screen.getByTestId('phrase-matte-room').textContent).toMatch(/Qwen3\.5 9B/);
  });

  it('« Free and cut » answers free, and the dialog closes', () => {
    mount();
    fireEvent.click(screen.getByTestId('phrase-matte-room-free'));
    expect(window.mnemo.phraseMatte.answerRoom).toHaveBeenCalledWith({ requestId: 'req-1', ok: true, choice: 'free' });
    expect(screen.queryByTestId('phrase-matte-room')).toBeNull();
  });

  it('🚨 « Cut without freeing » and Escape answer skip: nothing is unloaded without the click', () => {
    mount();
    fireEvent.click(screen.getByTestId('phrase-matte-room-skip'));
    expect(window.mnemo.phraseMatte.answerRoom).toHaveBeenLastCalledWith({ requestId: 'req-1', ok: true, choice: 'skip' });
    mount();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.mnemo.phraseMatte.answerRoom).toHaveBeenLastCalledWith({ requestId: 'req-1', ok: true, choice: 'skip' });
  });
});
