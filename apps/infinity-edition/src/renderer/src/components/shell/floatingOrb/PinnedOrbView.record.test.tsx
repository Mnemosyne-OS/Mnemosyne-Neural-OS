// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The pinned orb records its conversation (field 2026-10-24): every turn the
 * session hands over reaches the conversation store, one file per
 * conversation, and the end of the conversation writes what is still pending.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import type { VoiceTurn } from '../voice/VoiceAssistant';

vi.mock('../voice/VoiceAssistant', () => ({
  VoiceAssistant: ({ onRecord, onTurn, onNeedsWords }: { onRecord?: (t: VoiceTurn) => void; onTurn?: unknown; onNeedsWords?: (needs: boolean) => void }) => (
    <div data-testid="session" data-host-holds-text={onTurn ? 'yes' : 'no'}>
      <button onClick={() => onRecord?.({ role: 'user', content: 'Bonjour Irina' })}>say</button>
      {/* The session's own report (its NeedsWords): nothing of its own to say any more. */}
      <button onClick={() => onNeedsWords?.(false)}>quiet</button>
    </div>
  ),
}));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../voice/OrbAuraLayer', () => ({ OrbAuraLayer: () => null }));

import { PinnedOrbView } from './PinnedOrbView';

const props = { onStart: vi.fn(), onEnd: vi.fn(), sessionId: 's', ring: {}, strip: {}, menu: [] };
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => {
  vi.mocked(window.mnemo.conversation.save).mockClear().mockResolvedValue(true);
  vi.mocked(window.mnemo.conversation.vectorize).mockClear().mockResolvedValue({ success: true });
});

describe('the pinned orb records its conversation', () => {
  it('a turn reaches the store when the conversation ends, and the session keeps drawing its words', async () => {
    const { rerender } = render(<PinnedOrbView {...props} live />);
    expect(screen.getByTestId('session').dataset.hostHoldsText).toBe('no');
    fireEvent.click(screen.getByText('say'));
    expect(window.mnemo.conversation.save).not.toHaveBeenCalled();
    rerender(<PinnedOrbView {...props} live={false} />);
    await flush();
    expect(window.mnemo.conversation.save).toHaveBeenCalledTimes(1);
    expect(vi.mocked(window.mnemo.conversation.save).mock.calls[0]![0].messages[0])
      .toMatchObject({ role: 'user', content: 'Bonjour Irina', spoken: true });
  });

  it('a new conversation is a new file', async () => {
    const { rerender } = render(<PinnedOrbView {...props} live />);
    fireEvent.click(screen.getByText('say'));
    rerender(<PinnedOrbView {...props} live={false} />);
    rerender(<PinnedOrbView {...props} live />);
    fireEvent.click(screen.getByText('say'));
    rerender(<PinnedOrbView {...props} live={false} />);
    await flush();
    const ids = vi.mocked(window.mnemo.conversation.save).mock.calls.map(c => c[0].id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe('a conversation that did not reach the disk is said on screen (doc 178 §9)', () => {
  it('a refused write shows the line, the next good write takes it away', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(window.mnemo.conversation.save).mockResolvedValueOnce(false);
    render(<PinnedOrbView {...props} live />);
    expect(screen.queryByTestId('orb-not-saved')).toBeNull();
    fireEvent.click(screen.getByText('say'));
    await waitFor(() => expect(screen.getByTestId('orb-not-saved')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toBeTruthy();
    fireEvent.click(screen.getByText('say'));
    await waitFor(() => expect(screen.queryByTestId('orb-not-saved')).toBeNull());
  });

  it('a mirror that waits behind the voice shows nothing', async () => {
    vi.mocked(window.mnemo.conversation.vectorize).mockResolvedValue({ success: true, deferred: true });
    render(<PinnedOrbView {...props} live />);
    fireEvent.click(screen.getByText('say'));
    await waitFor(() => expect(window.mnemo.conversation.vectorize).toHaveBeenCalled());
    expect(screen.queryByTestId('orb-not-saved')).toBeNull();
  });

  it('« orb only » brings its words back to say it, and lets them go once saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(window.mnemo.conversation.save).mockResolvedValueOnce(false);
    const onNeedsWords = vi.fn();
    const { rerender } = render(<PinnedOrbView {...props} live bare onNeedsWords={onNeedsWords} />);
    fireEvent.click(screen.getByText('say'));
    await waitFor(() => expect(onNeedsWords).toHaveBeenLastCalledWith(true));
    // The host made room: the words are back, and the line with them.
    rerender(<PinnedOrbView {...props} live bare needsWords onNeedsWords={onNeedsWords} />);
    expect(screen.getByTestId('orb-not-saved')).toBeTruthy();
    // The session has nothing of its own to say: the words stay, the line still needs them.
    fireEvent.click(screen.getByText('quiet'));
    expect(onNeedsWords).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByText('say'));
    await waitFor(() => expect(onNeedsWords).toHaveBeenLastCalledWith(false));
  });
});
