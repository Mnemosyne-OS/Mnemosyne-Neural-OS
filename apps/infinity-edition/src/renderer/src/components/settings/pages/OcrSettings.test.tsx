// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OcrSettings.test.tsx — picking an engine that main refused to activate.
 *
 * `ocr:setActive` and `ocr:deleteEngine` both catch their own throws and answer
 * `{ success: false, error }`. `pickActive` only had a `catch`, which therefore
 * saw nothing: the radio moved to the engine that was clicked, the stored one
 * did not change, and the next refresh quietly moved the dot back — a setting
 * that appears to take and then un-takes itself. `remove` did not look at the
 * answer at all.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OcrSettings from './OcrSettings';
import en from '../../../i18n/locales/en.json';

const engines = vi.mocked(window.mnemo.ocr.engines);
const ocrStatus = vi.mocked(window.mnemo.ocr.status);
const setActive = vi.mocked(window.mnemo.ocr.setActive);
const deleteEngine = vi.mocked(window.mnemo.ocr.deleteEngine);
const installState = vi.mocked(window.mnemo.ocr.installState);
const onDownloadProgress = vi.mocked(window.mnemo.ocr.onDownloadProgress);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

/**
 * An engine's row. Its name shows twice since doc 240 (the row, then the
 * compare card's checkbox); the row comes first in the page.
 */
const row = (name: string): HTMLElement => screen.getAllByText(name)[0] as HTMLElement;

/** Two engines, both installed, RapidOCR active. */
async function twoReadyEngines(): Promise<void> {
  engines.mockResolvedValue({
    success: true,
    data: {
      engines: [
        { id: 'rapidocr', label: 'RapidOCR', gpu: false },
        { id: 'mineru', label: 'MinerU', gpu: true },
      ],
      active: 'rapidocr',
      pendingPdfs: 0,
    },
  } as never);
  ocrStatus.mockResolvedValue({ success: true, data: { ready: true } } as never);
  installState.mockResolvedValue({ success: true } as never);
  onDownloadProgress.mockReturnValue(() => {});
  render(<OcrSettings />);
  await waitFor(() => expect(row('MinerU')).toBeInTheDocument());
}

describe('OcrSettings — a refusal main never threw', () => {
  it('puts the selection back and says why, when the engine was refused', async () => {
    await twoReadyEngines();
    setActive.mockResolvedValue({ success: false, error: 'LICENSE_REQUIRED' } as never);

    await userEvent.click(row('MinerU'));

    await waitFor(() => expect(setActive).toHaveBeenCalledWith('mineru'));
    // The active marker belongs to RapidOCR again: showing MinerU as active
    // over a stored 'rapidocr' is the setting lying about itself.
    await waitFor(() =>
      expect(row('RapidOCR').closest('div')?.textContent).toMatch(/active/i));
    expect(row('MinerU').closest('div')?.textContent).not.toMatch(/active/i);
  });

  it('keeps the selection when main accepted it', async () => {
    await twoReadyEngines();
    setActive.mockResolvedValue({ success: true } as never);

    await userEvent.click(row('MinerU'));

    await waitFor(() =>
      expect(row('MinerU').closest('div')?.textContent).toMatch(/active/i));
  });

  it('says why an engine was not removed', async () => {
    await twoReadyEngines();
    deleteEngine.mockResolvedValue({ success: false, error: 'EBUSY' } as never);

    // Two clicks since 2026-11-14: the first one only arms the button.
    const remove = screen.getByTestId('ocr-remove-rapidocr');
    await userEvent.click(remove);
    await userEvent.click(remove);

    await waitFor(() => expect(screen.getByText(/EBUSY/)).toBeInTheDocument());
  });
});

/**
 * ocr-vision-one-click-delete (2026-11-14): an engine (up to ~1.4 GB to
 * download again) went on one click of an unworded 13 px bin next to « Test ».
 */
describe('OcrSettings — removing an engine takes two clicks', () => {
  it('a first click arms the worded button and removes nothing', async () => {
    await twoReadyEngines();
    const remove = screen.getByTestId('ocr-remove-mineru');
    expect(remove.textContent).toBe('Remove');

    await userEvent.click(remove);

    expect(deleteEngine).not.toHaveBeenCalled();
    expect(remove.textContent).toBe('Confirm removal');
    // The other engine's button is not armed by it.
    expect(screen.getByTestId('ocr-remove-rapidocr').textContent).toBe('Remove');
  });

  it('the second click removes that engine', async () => {
    await twoReadyEngines();
    deleteEngine.mockResolvedValue({ success: true } as never);
    const remove = screen.getByTestId('ocr-remove-mineru');

    await userEvent.click(remove);
    await userEvent.click(remove);

    await waitFor(() => expect(deleteEngine).toHaveBeenCalledTimes(1));
    expect(deleteEngine).toHaveBeenCalledWith('mineru');
  });

  // Review 2026-11-14: during a removal (seconds for ~1 GB), « Remove » on
  // ANOTHER engine looked live and did nothing, swallowed by the guard.
  it('while one engine is removed, the other engines\' « Remove » is off', async () => {
    await twoReadyEngines();
    let answer: (r: { success: boolean }) => void = () => {};
    deleteEngine.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }) as never);
    const mineru = screen.getByTestId('ocr-remove-mineru');
    expect((screen.getByTestId('ocr-remove-rapidocr') as HTMLButtonElement).disabled).toBe(false);

    await userEvent.click(mineru);
    await userEvent.click(mineru);

    await waitFor(() => expect(deleteEngine).toHaveBeenCalledWith('mineru'));
    expect((screen.getByTestId('ocr-remove-rapidocr') as HTMLButtonElement).disabled).toBe(true);
    // Main answers: every row can be removed again.
    await act(async () => { answer({ success: true }); });
    await waitFor(() => expect((screen.getByTestId('ocr-remove-rapidocr') as HTMLButtonElement).disabled).toBe(false));
  });

  it('disarms after 4 s: a late second click arms again and removes nothing', async () => {
    await twoReadyEngines();
    deleteEngine.mockClear();
    const remove = screen.getByTestId('ocr-remove-mineru');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(remove);
      expect(remove.textContent).toBe('Confirm removal');
      act(() => { vi.advanceTimersByTime(4100); });
      expect(remove.textContent).toBe('Remove');
      fireEvent.click(remove);
      expect(deleteEngine).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * ocr-python-note-false (2026-11-14): the app installs its own Python
 * (main/models/managedPython), yet the page said « Python 3.10+ required ».
 * The GLM and LightOn lines say « without Python », which is true: the check
 * is on the requirement sentence, not the word.
 */
describe('OcrSettings — no Python to install by hand', () => {
  it('does not ask for Python 3.10+', async () => {
    await twoReadyEngines();
    expect(document.body.textContent).not.toMatch(/Python 3\.10/);
  });

  it('the Voice page line that said the same no longer does', () => {
    expect(en.voice.gpuEngineAuto).not.toMatch(/Python/);
    expect('gpuEngineHint' in en.voice).toBe(false);
  });
});

describe('OcrSettings — an engine this machine cannot run (GLM-OCR off Windows)', () => {
  async function glmUnavailable(): Promise<void> {
    engines.mockResolvedValue({
      success: true,
      data: {
        engines: [
          { id: 'rapidocr', label: 'RapidOCR', gpu: false, blurb: 'light', available: true },
          { id: 'glm-ocr', label: 'GLM-OCR (precise)', gpu: false, blurb: 'glm', available: false, reason: 'PLATFORM' },
        ],
        active: 'rapidocr',
        pendingPdfs: 0,
      },
    } as never);
    ocrStatus.mockResolvedValue({ success: true, data: { ready: false } } as never);
    installState.mockResolvedValue({ success: true } as never);
    onDownloadProgress.mockReturnValue(() => {});
    render(<OcrSettings />);
    await waitFor(() => expect(screen.getByText('GLM-OCR (precise)')).toBeInTheDocument());
  }

  /** The row of one engine: the bordered box around its name. */
  const rowOf = (label: string): HTMLElement =>
    screen.getByText(label).closest('div[style*="border-radius: 12px"]') as HTMLElement;

  it('says where it runs instead of offering an install bound to fail', async () => {
    await glmUnavailable();
    expect(rowOf('GLM-OCR (precise)').textContent).toContain('Available on Windows for now.');
    expect(rowOf('GLM-OCR (precise)').querySelector('button')).toBeNull();
    // The runnable engine keeps its install button.
    expect(rowOf('RapidOCR').querySelector('button')?.textContent).toMatch(/install/i);
  });

  it('shows the engine its own line, not the light or heavy one', async () => {
    await glmUnavailable();
    expect(screen.getByText(/keeps words and columns in reading order/)).toBeInTheDocument();
  });
});
