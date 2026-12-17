// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DisplayPicker.test.tsx — the screens popover, and what it owes when the read
 * does not come back.
 *
 * 🚨 Nothing exercised this surface before. The read was a bare
 * `const d = await window.mnemo.display.getAll()`: no ceiling (rule 9), no
 * catch (rule 7), and no error state (rule 11). A channel that rejected left
 * the panel on "Loading…" for as long as it stayed open, threw its rejection
 * into nobody's hands, and the Duplicate button below aimed at `index 0` — a
 * screen nobody had measured — because the list it reads was empty.
 *
 * ⚠️ `duplicate` is missing from the shared IPC mock in `src/test/setup.ts`
 * (a forbidden file for this pass), so the one test that needs it installs its
 * own. That gap is reported, not patched here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import DisplayPicker from './DisplayPicker';

const screens = [
  { index: 0, id: 1, label: 'Display 1', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, isPrimary: true, isOpen: true },
  { index: 1, id: 2, label: 'Display 2', bounds: { x: 1920, y: 0, width: 1280, height: 720 }, scaleFactor: 1, isPrimary: false, isOpen: false },
];

/** Open the popover — everything below only exists once it is open. */
async function open() {
  render(<DisplayPicker />);
  await act(async () => { fireEvent.click(screen.getByLabelText('Workspaces (multi-screen)')); });
}

beforeEach(() => {
  vi.mocked(window.mnemo.display.getAll).mockResolvedValue([...screens]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('DisplayPicker', () => {
  it('draws a row per screen once the list is read', async () => {
    await open();
    await waitFor(() => expect(screen.getByText(/Display 1/)).toBeTruthy());
    expect(screen.getByText(/Display 2/)).toBeTruthy();
    expect(screen.queryByText('Could not read the screens.')).toBeNull();
  });

  it('🚨 a read that REJECTS says so, and stops claiming to be loading', async () => {
    vi.mocked(window.mnemo.display.getAll).mockRejectedValue(new Error('EPIPE'));
    await open();
    await waitFor(() => expect(screen.getByText('Could not read the screens.')).toBeTruthy());
    // The old code never reached `setLoading(false)` on this path.
    expect(screen.queryByText(/Loading/)).toBeNull();
  });

  it('🎭 a non-list answer is a failure, not an empty machine', async () => {
    // `display.getAll` is typed `Promise<unknown[]>`; anything else is a
    // channel that did not answer the question, and "no screens" would be a
    // claim about hardware nobody looked at.
    vi.mocked(window.mnemo.display.getAll).mockResolvedValue(undefined as never);
    await open();
    await waitFor(() => expect(screen.getByText('Could not read the screens.')).toBeTruthy());
  });

  it('🚨 Duplicate does NOTHING when no screen was ever read', async () => {
    const duplicate = vi.fn().mockResolvedValue(undefined);
    (window.mnemo.display as unknown as { duplicate: typeof duplicate }).duplicate = duplicate;
    vi.mocked(window.mnemo.display.getAll).mockRejectedValue(new Error('EPIPE'));
    await open();
    await waitFor(() => expect(screen.getByText('Could not read the screens.')).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByText('Duplicate Infinity')); });
    // The old `displays[0]?.index ?? 0` opened a window on a fabricated index.
    expect(duplicate).not.toHaveBeenCalled();
  });

  it('Duplicate targets the PRIMARY screen when the list is there', async () => {
    const duplicate = vi.fn().mockResolvedValue(undefined);
    (window.mnemo.display as unknown as { duplicate: typeof duplicate }).duplicate = duplicate;
    await open();
    await waitFor(() => expect(screen.getByText(/Display 1/)).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByText('Duplicate Infinity')); });
    expect(duplicate).toHaveBeenCalledWith(0);
  });

  it('🚨 a toggle that FAILS still re-reads — the row is drawn from the list', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(window.mnemo.display.openOnDisplay).mockRejectedValue(new Error('nope'));
    await open();
    await waitFor(() => expect(screen.getByText(/Display 2/)).toBeTruthy());
    const before = vi.mocked(window.mnemo.display.getAll).mock.calls.length;
    await act(async () => { fireEvent.click(screen.getByTitle('Open a workspace here')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(vi.mocked(window.mnemo.display.getAll).mock.calls.length).toBeGreaterThan(before);
  });

  it('🚨 the queued re-read dies with the popover', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    await waitFor(() => expect(screen.getByText(/Display 2/)).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByTitle('Open a workspace here')); });
    cleanup();
    const after = vi.mocked(window.mnemo.display.getAll).mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    // A timer that outlives its component writes state into a tree that is gone.
    expect(vi.mocked(window.mnemo.display.getAll).mock.calls.length).toBe(after);
  });
});
