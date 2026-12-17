// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardIncidentsCard.test.tsx — keeping and deleting one incident.
 *
 * 2026-11-14 (sentinel-incidents): « Delete » on one incident erased its clip
 * and photos on the first click, while « Delete all » asked twice; and « Keep »
 * and « Kept » looked the same, only the word changed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import GuardIncidentsCard from './GuardIncidentsCard';

type Fn = ReturnType<typeof vi.fn>;
const guard = () => window.mnemo.guard as unknown as { listIncidents: Fn; incidentAction: Fn };

const record = (over: Partial<GuardIncidentRecord>): GuardIncidentRecord => ({
  id: 'a', startedAt: Date.UTC(2026, 10, 14, 3, 12), peakDb: -21.5, triggers: [], clipMs: 0,
  triggerOffsetMs: 0, photos: 0, photoNote: null, rehearsal: true, keep: false, send: null, notSent: 'rehearsal',
  ...over,
});

beforeEach(() => {
  guard().listIncidents.mockResolvedValue({ success: true, data: [record({ id: 'a' }), record({ id: 'b', keep: true })] });
  guard().incidentAction.mockClear();
  guard().incidentAction.mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); });

describe('one incident', () => {
  it('« Delete » asks twice: the first click arms that row only, the second deletes', async () => {
    render(<GuardIncidentsCard refreshKey={0} />);
    const [first] = await screen.findAllByRole('button', { name: 'Delete' });
    fireEvent.click(first!);
    expect(guard().incidentAction).not.toHaveBeenCalled();
    // The other row is not armed.
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm: delete this incident' }));
    await waitFor(() => expect(guard().incidentAction).toHaveBeenCalledWith({ op: 'delete', id: 'a' }));
  });

  it('one row armed, « Delete » on ANOTHER row arms that row and deletes nothing', async () => {
    render(<GuardIncidentsCard refreshKey={0} />);
    const [first] = await screen.findAllByRole('button', { name: 'Delete' });
    fireEvent.click(first!);
    // The only « Delete » left is the other row's.
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(guard().incidentAction).not.toHaveBeenCalled();
    // One row armed at a time: the second one now, the first back to « Delete ».
    expect(screen.getAllByRole('button', { name: 'Confirm: delete this incident' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm: delete this incident' }));
    await waitFor(() => expect(guard().incidentAction).toHaveBeenCalledWith({ op: 'delete', id: 'b' }));
    expect(guard().incidentAction).toHaveBeenCalledOnce();
  });

  it('tells the page how many incidents it lists, and null when the list is unreadable', async () => {
    const onListed = vi.fn();
    const { unmount } = render(<GuardIncidentsCard refreshKey={0} onListed={onListed} />);
    await waitFor(() => expect(onListed).toHaveBeenLastCalledWith(2));
    unmount();

    guard().listIncidents.mockResolvedValue({ success: false, error: 'DISK' });
    const unread = vi.fn();
    render(<GuardIncidentsCard refreshKey={0} onListed={unread} />);
    await waitFor(() => expect(unread).toHaveBeenLastCalledWith(null));
  });

  it('with no guard bridge, says so in words: no endless loading, no code on screen', async () => {
    const mnemo = window.mnemo as unknown as { guard?: unknown };
    const kept = mnemo.guard;
    delete mnemo.guard;
    try {
      const onListed = vi.fn();
      render(<GuardIncidentsCard refreshKey={0} onListed={onListed} />);
      const alert = await screen.findByRole('alert');
      // The Guard's own sentence for this code (guardErrorText), as its other cards say it.
      expect(alert.textContent).toBe('List unreadable: the app needs a restart');
      expect(alert.textContent).not.toContain('NO_BRIDGE');
      // An unreadable list, to the page: null, as for any other read error.
      await waitFor(() => expect(onListed).toHaveBeenLastCalledWith(null));
    } finally {
      mnemo.guard = kept;
    }
  });

  it('disarms on its own: once the delay is over, the row says « Delete » again and a click arms it anew', async () => {
    render(<GuardIncidentsCard refreshKey={0} />);
    const [first] = await screen.findAllByRole('button', { name: 'Delete' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(first!);
      expect(screen.getByRole('button', { name: 'Confirm: delete this incident' })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(10_100); });
      expect(screen.queryByRole('button', { name: 'Confirm: delete this incident' })).toBeNull();
      fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
      expect(guard().incidentAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a kept incident shows it: pressed, with a tick', async () => {
    render(<GuardIncidentsCard refreshKey={0} />);
    await screen.findAllByRole('button', { name: 'Delete' });
    const kept = screen.getByRole('button', { pressed: true });
    expect(kept.textContent).toBe('✓Kept');
    const keep = screen.getByRole('button', { pressed: false, name: 'Keep' });
    expect(keep.textContent).toBe('Keep');
  });
});
