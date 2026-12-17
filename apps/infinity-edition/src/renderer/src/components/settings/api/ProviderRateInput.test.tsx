// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProviderRateInput.test.tsx — the money field that could not fail out loud.
 *
 * This input writes the per-provider price the ENTIRE BYOK column of the call
 * journal is computed from. It awaited `model:setCallRates` — a handler whose
 * contract is `{ success, error }` and which never throws — and dropped the
 * answer. A refused write, a half-pair silently discarded and a real save all
 * produced the same screen: the number still sitting in the box, which proves
 * only that it was typed.
 *
 * Also pinned: the generation guard. `provider` changes on a MOUNTED component
 * (the accordion keeps one instance per open group), and the old `alive` boolean
 * was re-armed by the next effect run, so a slow read about the provider just
 * left would land under the new provider's name. A price under the wrong company
 * is the worst possible shape of this bug.
 */
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderRateInput } from './CloudModelPicker';

/**
 * Every wait below carries an explicit budget. `waitFor` and `findBy*` default to
 * ONE second, which is a wall-clock number in a suite whose own config raised the
 * test budget to 15s precisely because "a green suite turned red on a busy
 * machine". Run alone these files pass in milliseconds; run inside the full suite,
 * against ~690 files and the main-process ones, the default expired and reported a
 * product bug that was not there.
 */
const WAIT = { timeout: 8000 };

const getCallLog = vi.fn();
const setCallRates = vi.fn();

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  getCallLog.mockResolvedValue({ success: true, data: { entries: [], summary: {}, rates: {} } });
  setCallRates.mockResolvedValue({ success: true });
  (window as unknown as { mnemo: unknown }).mnemo = { model: { getCallLog, setCallRates } };
});
afterEach(() => { getCallLog.mockReset(); setCallRates.mockReset(); });

/** Types a value into one of the two boxes, as a human does. */
function fill(box: HTMLInputElement, value: string) {
  fireEvent.change(box, { target: { value } });
}

/**
 * Leaves the field. React 17+ maps `onBlur` onto the bubbling `focusout`, not
 * onto `blur` — dispatching `blur` by hand reaches nothing and the test would
 * pass for the wrong reason.
 */
function leave(box: HTMLInputElement) {
  fireEvent.focusOut(box);
}

function boxes(): HTMLInputElement[] {
  return screen.getAllByPlaceholderText('0.00') as HTMLInputElement[];
}

describe('ProviderRateInput — what the blur says happened', () => {
  it('says nothing at all until something has been typed', () => {
    render(<ProviderRateInput provider="openai" />);
    leave(boxes()[0] as HTMLInputElement);
    expect(screen.queryByTestId('rate-verdict')).toBeNull();
  });

  it('confirms a pair that was actually written', async () => {
    render(<ProviderRateInput provider="openai" />);
    const [inp, out] = boxes() as [HTMLInputElement, HTMLInputElement];
    fill(inp, '2.5');
    fill(out, '10');
    leave(out);
    await waitFor(() => expect(screen.getByTestId('rate-verdict')).toHaveTextContent('Rate saved'), WAIT);
    expect(setCallRates).toHaveBeenCalledWith({ openai: { inputPerMTokUsd: 2.5, outputPerMTokUsd: 10 } });
  });

  it('reports a REFUSED write instead of leaving the number looking saved', async () => {
    // The exact failure the old code could not see: the handler answers, it just
    // answers no.
    setCallRates.mockResolvedValue({ success: false, error: 'RATES_UNWRITABLE' });
    render(<ProviderRateInput provider="openai" />);
    const [inp, out] = boxes() as [HTMLInputElement, HTMLInputElement];
    fill(inp, '2.5');
    fill(out, '10');
    leave(out);
    await waitFor(() =>
      expect(screen.getByTestId('rate-verdict')).toHaveTextContent('could not be saved'), WAIT);
  });

  it('says a half-filled pair was dropped rather than dropping it quietly', async () => {
    render(<ProviderRateInput provider="openai" />);
    const [inp, out] = boxes() as [HTMLInputElement, HTMLInputElement];
    fill(inp, '2.5');
    leave(out);
    await waitFor(() =>
      expect(screen.getByTestId('rate-verdict')).toHaveTextContent('Fill in both prices, or neither'), WAIT);
    expect(setCallRates).not.toHaveBeenCalled();
  });

  it('drops the verdict as soon as the number it described is edited again', async () => {
    render(<ProviderRateInput provider="openai" />);
    const [inp, out] = boxes() as [HTMLInputElement, HTMLInputElement];
    fill(inp, '2.5');
    leave(out);
    await waitFor(() => expect(screen.getByTestId('rate-verdict')).toBeInTheDocument(), WAIT);
    fill(inp, '2.55');
    expect(screen.queryByTestId('rate-verdict')).toBeNull();
  });
});

describe('ProviderRateInput — whose price is on screen', () => {
  it('never lets a slow read land under the provider that replaced it', async () => {
    // groq answers late; the panel has already moved to openai, whose own read
    // came back empty. Without the generation guard the boolean `alive` ref has
    // been re-armed by the second effect and groq's price paints openai's field.
    let releaseGroq: (v: unknown) => void = () => {};
    getCallLog.mockImplementationOnce(() => new Promise(res => { releaseGroq = res; }));
    const { rerender } = render(<ProviderRateInput provider="groq" />);
    rerender(<ProviderRateInput provider="openai" />);
    await waitFor(() => expect(getCallLog).toHaveBeenCalledTimes(2), WAIT);

    await act(async () => {
      releaseGroq({ success: true, data: { rates: { groq: { inputPerMTokUsd: 99, outputPerMTokUsd: 88 } } } });
    });

    const [inp, out] = boxes() as [HTMLInputElement, HTMLInputElement];
    expect(inp.value).toBe('');
    expect(out.value).toBe('');
  });

  it('clears the previous provider\'s numbers the moment the provider changes', async () => {
    getCallLog.mockResolvedValue({
      success: true,
      data: { rates: { groq: { inputPerMTokUsd: 1.1, outputPerMTokUsd: 2.2 } } },
    });
    const { rerender } = render(<ProviderRateInput provider="groq" />);
    await waitFor(() => expect((boxes()[0] as HTMLInputElement).value).toBe('1.1'), WAIT);
    // openai has no rate: the boxes must go empty, not keep groq's numbers.
    rerender(<ProviderRateInput provider="openai" />);
    await waitFor(() => expect((boxes()[0] as HTMLInputElement).value).toBe(''), WAIT);
  });
});

describe('ProviderRateInput — a write the person completed', () => {
  it('still lands when the panel moves to another provider mid-flight', async () => {
    // Blurring the field and switching provider in the same breath is one gesture
    // finished and one begun. The generation guard exists to stop the WRONG price
    // being SHOWN, and my first version of it also cancelled the write — throwing
    // away the number they had just typed because of what they did next.
    //
    // The window that matters is between persist's READ of the current rates and
    // its WRITE, so it is the read that is held open here: a guard placed after it
    // is exactly what would drop the write on the floor.
    let releaseRead: (v: unknown) => void = () => {};
    getCallLog
      .mockResolvedValueOnce({ success: true, data: { rates: {} } })          // the mount read
      .mockImplementationOnce(() => new Promise(res => { releaseRead = res; })); // persist's read

    const { rerender } = render(<ProviderRateInput provider="groq" />);
    await waitFor(() => expect(getCallLog).toHaveBeenCalledTimes(1), WAIT);

    const [inp, out] = boxes() as [HTMLInputElement, HTMLInputElement];
    fill(inp, '0.5');
    fill(out, '0.8');
    leave(out);
    await waitFor(() => expect(getCallLog).toHaveBeenCalledTimes(2), WAIT);
    expect(setCallRates).not.toHaveBeenCalled(); // still between read and write

    // The person moves on while that read is still open.
    rerender(<ProviderRateInput provider="openai" />);
    await act(async () => { releaseRead({ success: true, data: { rates: {} } }); });

    // Written, and written under groq — `provider` is captured in the closure.
    await waitFor(() =>
      expect(setCallRates).toHaveBeenCalledWith({ groq: { inputPerMTokUsd: 0.5, outputPerMTokUsd: 0.8 } }), WAIT);
    // And NOT announced, because the panel is showing a different company now.
    expect(screen.queryByTestId('rate-verdict')).toBeNull();
  });
});
