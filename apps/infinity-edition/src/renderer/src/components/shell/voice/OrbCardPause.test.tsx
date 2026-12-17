// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbCardPause — the orb says images and indexing wait, only while the VOICE
 * holds the card (doc 178 §4.5). The arcade's lease or the person's own hold
 * are other pauses, said elsewhere.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { OrbCardPause } from './OrbCardPause';

type State = { busy: boolean; paused: boolean; holders?: string[] };
type Fn = ReturnType<typeof vi.fn>;
const model = () => (window as unknown as { mnemo: { model: { embedState: Fn; onEmbedState: Fn } } }).mnemo.model;

let push: ((s: State) => void) | null = null;

beforeEach(() => {
  push = null;
  model().embedState = vi.fn().mockResolvedValue({ success: true, data: { busy: false, paused: false, holders: [] } });
  model().onEmbedState = vi.fn((cb: (s: State) => void) => { push = cb; return () => { push = null; }; });
});
afterEach(() => cleanup());

describe('OrbCardPause', () => {
  it('appears when the voice takes its lease, and leaves when it lets go', async () => {
    render(<OrbCardPause />);
    await act(async () => {});
    expect(screen.queryByTestId('orb-card-pause')).toBeNull();

    act(() => push?.({ busy: false, paused: true, holders: ['voice'] }));
    expect(screen.getByTestId('orb-card-pause').textContent).toContain('paused during the conversation');

    act(() => push?.({ busy: false, paused: false, holders: [] }));
    expect(screen.queryByTestId('orb-card-pause')).toBeNull();
  });

  it('says nothing for the arcade’s lease alone', async () => {
    render(<OrbCardPause />);
    await act(async () => {});
    act(() => push?.({ busy: false, paused: true, holders: ['arcade'] }));
    expect(screen.queryByTestId('orb-card-pause')).toBeNull();
  });

  it('reads the state already held when the orb opens mid-conversation', async () => {
    model().embedState = vi.fn().mockResolvedValue({ success: true, data: { busy: false, paused: true, holders: ['voice'] } });
    render(<OrbCardPause />);
    await act(async () => {});
    expect(screen.getByTestId('orb-card-pause')).toBeTruthy();
  });

  it('lets go of the listener on unmount', async () => {
    const r = render(<OrbCardPause />);
    await act(async () => {});
    r.unmount();
    expect(push).toBeNull();
  });
});
