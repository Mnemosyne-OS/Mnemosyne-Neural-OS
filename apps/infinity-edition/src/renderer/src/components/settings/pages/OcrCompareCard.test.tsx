// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OcrCompareCard (doc 240): one document, every chosen engine, ONE AFTER
 * ANOTHER; « Stop » ends the current trial by its own id and skips the rest;
 * « Keep this one » activates the engine and lists the others for removal;
 * leaving the page stops the reading.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OcrCompareCard } from './OcrCompareCard';

const trial = vi.mocked(window.mnemo.ocr.trial);
const cancelTrial = vi.mocked(window.mnemo.ocr.cancelTrial);
const selectFile = vi.mocked(window.mnemo.dialog.selectFile);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const ENGINES = [
  { id: 'rapidocr', label: 'RapidOCR' },
  { id: 'lighton-ocr', label: 'LightOnOCR' },
  { id: 'glm-ocr', label: 'GLM-OCR' },
];
const READY = { rapidocr: true, 'lighton-ocr': true, 'glm-ocr': true };

/** A promise the test resolves by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const page = (text: string) => ({ success: true, data: { pages: [{ index: 0, text, seconds: 1.5 }], total: 3, cancelled: false } });

function renderCard(over: Partial<React.ComponentProps<typeof OcrCompareCard>> = {}) {
  const onKeep = vi.fn().mockResolvedValue(undefined);
  render(
    <OcrCompareCard engines={ENGINES} ready={READY} active="rapidocr" onKeep={onKeep}
      removeButton={(id) => <button data-testid={`rm-${id}`}>rm</button>} errorKeys={{}} {...over} />,
  );
  return { onKeep };
}

async function chooseFile(): Promise<void> {
  selectFile.mockResolvedValue('C:/docs/invoice.pdf' as never);
  await userEvent.click(screen.getByText('Choose a file'));
  await waitFor(() => expect(screen.getByText('invoice.pdf')).toBeInTheDocument());
}

describe('OcrCompareCard', () => {
  it('reads with one engine at a time and fills each column with its own text', async () => {
    const first = deferred<ReturnType<typeof page>>();
    trial.mockImplementationOnce(() => first.promise as never)
      .mockResolvedValueOnce(page('from lighton') as never)
      .mockResolvedValueOnce(page('from glm') as never);
    renderCard();
    await chooseFile();
    await userEvent.click(screen.getByText('Compare'));

    await waitFor(() => expect(trial).toHaveBeenCalledTimes(1));
    // The second engine has not started while the first is reading.
    await new Promise((r) => setTimeout(r, 20));
    expect(trial).toHaveBeenCalledTimes(1);
    expect(trial.mock.calls[0]?.[0]).toMatchObject({ filePath: 'C:/docs/invoice.pdf', engine: 'rapidocr', pages: [0, 1, 2] });

    first.resolve(page('from rapid'));
    await waitFor(() => expect(trial).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByTestId('ocr-compare-col-glm-ocr').textContent).toContain('from glm'));
    expect(screen.getByTestId('ocr-compare-col-rapidocr').textContent).toContain('from rapid');
    expect(screen.getByTestId('ocr-compare-col-lighton-ocr').textContent).toContain('from lighton');
    expect(screen.getByTestId('ocr-compare-col-rapidocr').textContent).toContain('1.5 s for this page');
  });

  it('reads only the engines left checked', async () => {
    trial.mockResolvedValue(page('x') as never);
    renderCard();
    await chooseFile();
    await userEvent.click(screen.getByLabelText('LightOnOCR'));
    await userEvent.click(screen.getByText('Compare'));
    await waitFor(() => expect(trial).toHaveBeenCalledTimes(2));
    expect(trial.mock.calls.map((c) => c[0].engine)).toEqual(['rapidocr', 'glm-ocr']);
  });

  it('stops the current trial by its own id and never starts the next ones', async () => {
    const first = deferred<unknown>();
    trial.mockImplementationOnce(() => first.promise as never);
    renderCard();
    await chooseFile();
    await userEvent.click(screen.getByText('Compare'));
    await waitFor(() => expect(trial).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByText('Stop'));
    const id = trial.mock.calls[0]?.[0].trialId;
    expect(cancelTrial).toHaveBeenCalledWith(id);

    first.resolve({ success: true, data: { pages: [], total: 3, cancelled: true } });
    await waitFor(() => expect(screen.getByText('Compare')).toBeInTheDocument());
    expect(trial).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('ocr-compare-col-glm-ocr').textContent).toContain('Stopped');
  });

  it('shows a refusal in its own column and goes on with the next engine', async () => {
    trial.mockResolvedValueOnce({ success: false, error: 'model file missing' } as never)
      .mockResolvedValue(page('fine') as never);
    renderCard();
    await chooseFile();
    await userEvent.click(screen.getByText('Compare'));
    await waitFor(() => expect(trial).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByTestId('ocr-compare-col-rapidocr').textContent).toContain('model file missing'));
    expect(screen.getByTestId('ocr-compare-col-lighton-ocr').textContent).toContain('fine');
  });

  it('keeps an engine, then offers to remove the others but never the active one', async () => {
    trial.mockResolvedValue(page('text') as never);
    const { onKeep } = renderCard();
    await chooseFile();
    await userEvent.click(screen.getByText('Compare'));
    await waitFor(() => expect(trial).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getAllByText('Keep this one')).toHaveLength(3));

    const col = screen.getByTestId('ocr-compare-col-lighton-ocr');
    await userEvent.click(col.querySelector('button') as HTMLButtonElement);

    expect(onKeep).toHaveBeenCalledWith('lighton-ocr');
    await waitFor(() => expect(screen.getByText('Other installed engines')).toBeInTheDocument());
    expect(screen.getByTestId('rm-glm-ocr')).toBeInTheDocument();
    expect(screen.queryByTestId('rm-lighton-ocr')).toBeNull();
    // `active` is still rapidocr in this render: it is never offered for removal.
    expect(screen.queryByTestId('rm-rapidocr')).toBeNull();
  });

  it('stops the reading when the page is left', async () => {
    trial.mockImplementationOnce(() => new Promise(() => { /* still reading */ }) as never);
    renderCard();
    await chooseFile();
    await userEvent.click(screen.getByText('Compare'));
    await waitFor(() => expect(trial).toHaveBeenCalledTimes(1));
    const id = trial.mock.calls[0]?.[0].trialId;
    cleanup();
    expect(cancelTrial).toHaveBeenCalledWith(id);
  });

  it('says there is nothing to compare when no engine is installed', () => {
    renderCard({ ready: {} });
    expect(screen.getByText(/No engine installed/)).toBeInTheDocument();
    expect(screen.queryByText('Compare')).toBeNull();
  });
});
