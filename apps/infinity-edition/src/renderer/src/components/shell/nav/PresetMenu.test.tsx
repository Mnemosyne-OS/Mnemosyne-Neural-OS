// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PresetMenu.test.tsx — the layout-preset menu, and the four verdicts it threw
 * away.
 *
 * 🚨 Save, load, delete and list each answer with a boolean, and exactly ONE of
 * them was read — in the success direction only. A preset that failed to save
 * did what a working one does from the outside: nothing. Load closed the menu
 * either way. Delete refreshed either way, so the row it failed to remove came
 * straight back and the button read as broken. Four controls with no observable
 * effect on failure.
 *
 * The confirmation line also armed a 2 s `setTimeout` that nothing cancelled:
 * two saves in a row and the first timer cleared the second message early, and
 * closing the rail left the timer to write into a tree that was gone.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { PresetMenu } from './PresetMenu';

const onePreset = [{ id: 'p1', name: 'Studio', createdAt: '2026-01-01T00:00:00.000Z' }];

interface Handlers {
  onSavePreset?: (name: string) => Promise<boolean>;
  onLoadPreset?: (id: string) => Promise<boolean>;
  onListPresets?: () => Promise<typeof onePreset>;
  onDeletePreset?: (id: string) => Promise<boolean>;
}

/** Mount and open the popover — everything below lives inside it. */
async function open(h: Handlers = {}) {
  const props = {
    onSavePreset: h.onSavePreset ?? vi.fn().mockResolvedValue(true),
    onLoadPreset: h.onLoadPreset ?? vi.fn().mockResolvedValue(true),
    onListPresets: h.onListPresets ?? vi.fn().mockResolvedValue(onePreset),
    onDeletePreset: h.onDeletePreset ?? vi.fn().mockResolvedValue(true),
  };
  render(<PresetMenu {...props} />);
  await act(async () => { fireEvent.click(screen.getByLabelText('Layout Presets')); });
  return props;
}

const failed = () => document.querySelector('[data-preset-feedback="failed"]');
const confirmed = () => document.querySelector('[data-preset-feedback="ok"]');

async function typeAndSave(name = 'Studio') {
  fireEvent.change(screen.getByPlaceholderText(/Preset name/), { target: { value: name } });
  await act(async () => { fireEvent.click(screen.getByText('+')); });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('PresetMenu', () => {
  it('a save that works confirms, and the name field empties', async () => {
    await open();
    await typeAndSave();
    await waitFor(() => expect(confirmed()).toBeTruthy());
    expect((screen.getByPlaceholderText(/Preset name/) as HTMLInputElement).value).toBe('');
  });

  it('🚨 a save that FAILS says so, and keeps what was typed', async () => {
    await open({ onSavePreset: vi.fn().mockResolvedValue(false) });
    await typeAndSave('Studio');
    await waitFor(() => expect(failed()?.textContent).toBe('Could not save that preset.'));
    // Clearing the field on a failure throws away the only thing the human did.
    expect((screen.getByPlaceholderText(/Preset name/) as HTMLInputElement).value).toBe('Studio');
  });

  it('🚨 a save that THROWS un-greys the button instead of freezing it', async () => {
    await open({ onSavePreset: vi.fn().mockRejectedValue(new Error('EPIPE')) });
    await typeAndSave();
    await waitFor(() => expect(failed()).toBeTruthy());
    expect((screen.getByText('+') as HTMLButtonElement).disabled).toBe(false);
  });

  it('🚨 a load that FAILS keeps the menu open to hold its sentence', async () => {
    await open({ onLoadPreset: vi.fn().mockResolvedValue(false) });
    await act(async () => { fireEvent.click(screen.getByTitle('Studio')); });
    await waitFor(() => expect(failed()?.textContent).toBe('Could not load that preset.'));
    expect(screen.getByTitle('Studio')).toBeTruthy();
  });

  it('a load that works closes the menu', async () => {
    await open();
    await act(async () => { fireEvent.click(screen.getByTitle('Studio')); });
    await waitFor(() => expect(screen.queryByTitle('Studio')).toBeNull());
  });

  it('🚨 a delete that FAILS says so instead of silently re-listing', async () => {
    const onListPresets = vi.fn().mockResolvedValue(onePreset);
    await open({ onDeletePreset: vi.fn().mockResolvedValue(false), onListPresets });
    const listedBefore = onListPresets.mock.calls.length;
    await act(async () => { fireEvent.click(screen.getByTitle('Delete')); });
    await waitFor(() => expect(failed()?.textContent).toBe('Could not delete that preset.'));
    // The old `.then(refresh)` ran the re-list on a failure too, so the row came
    // back and the only story on screen was "the button does nothing".
    expect(onListPresets.mock.calls.length).toBe(listedBefore);
  });

  it('🎭 a confirmation fades, a failure does NOT', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const save = vi.fn().mockResolvedValue(true);
    await open({ onSavePreset: save });
    await typeAndSave();
    await waitFor(() => expect(confirmed()).toBeTruthy());
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(confirmed()).toBeNull();

    save.mockResolvedValue(false);
    await typeAndSave();
    await waitFor(() => expect(failed()).toBeTruthy());
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    // A message that erases itself makes "it failed" look like "it did nothing".
    expect(failed()).toBeTruthy();
  });

  it('🚨 the fade timer does not outlive the menu', async () => {
    // 🪤 A bare `expect(clearTimeout).toHaveBeenCalled()` is green whatever the
    // component does: framer-motion and the harness clear timers of their own
    // on teardown, and the first draft of this test passed against a version
    // with NO cleanup at all. The assertion has to name THIS timer, so the id
    // comes from the 2 s call that arms the fade.
    // 🪤 And the real functions are captured BEFORE the spies: inside a
    // `mockImplementation`, `globalThis.setTimeout` is the spy itself.
    const realSet = window.setTimeout;
    const realClear = window.clearTimeout;
    const armed: unknown[] = [];
    const cleared: unknown[] = [];
    const setSpy = vi.spyOn(window, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      const id = realSet(fn, ms);
      if (ms === 2000) armed.push(id);
      return id;
    }) as typeof window.setTimeout);
    const clearSpy = vi.spyOn(window, 'clearTimeout').mockImplementation(((id: number) => {
      cleared.push(id);
      realClear(id);
    }) as typeof window.clearTimeout);

    try {
      await open();
      await typeAndSave();
      await waitFor(() => expect(confirmed()).toBeTruthy());
      expect(armed.length).toBe(1);
      cleanup();
      expect(cleared).toContain(armed[0]);
    } finally {
      setSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });
});
