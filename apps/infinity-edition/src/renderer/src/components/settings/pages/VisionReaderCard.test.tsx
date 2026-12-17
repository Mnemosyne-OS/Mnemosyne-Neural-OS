// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The image reader's Settings card: it offers the install with its size when
 * the reader is missing, says Ready and offers removal once it is there, and
 * says plainly where it cannot run.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { VisionReaderCard } from './VisionReaderCard';

const status = () => window.mnemo.vision.status as ReturnType<typeof vi.fn>;
const download = () => window.mnemo.vision.download as ReturnType<typeof vi.fn>;

describe('VisionReaderCard', () => {
  beforeEach(() => {
    status().mockReset();
    download().mockReset();
  });

  it('offers the install with the download size, and installs on click', async () => {
    status().mockResolvedValue({ success: true, data: { supported: true, ready: false, bytes: 1_340_220_048, installing: null } });
    download().mockResolvedValue({ success: true });
    render(<VisionReaderCard />);
    const button = await screen.findByRole('button', { name: /install/i });
    expect(document.body.textContent).toMatch(/1[.,]\d\s*GB/);
    fireEvent.click(button);
    await waitFor(() => expect(download()).toHaveBeenCalledOnce());
  });

  it('says Ready and offers no install once the reader is there', async () => {
    status().mockResolvedValue({ success: true, data: { supported: true, ready: true, bytes: 1_340_220_048, installing: null } });
    render(<VisionReaderCard />);
    await screen.findByText(/ready/i);
    expect(screen.queryByRole('button', { name: /^install/i })).toBeNull();
  });

  it('names the platform limit and offers nothing to download elsewhere', async () => {
    status().mockResolvedValue({ success: true, data: { supported: false, ready: false, bytes: 1_340_220_048, installing: null } });
    render(<VisionReaderCard />);
    await screen.findByText(/windows x64 only/i);
    expect(screen.queryByRole('button', { name: /install/i })).toBeNull();
  });

  it('shows the error state with a retry when the status cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    status().mockResolvedValue({ success: false, error: 'boom' });
    render(<VisionReaderCard />);
    await screen.findByRole('button', { name: /retry/i });
  });

  // ocr-vision-one-click-delete (2026-11-14): the ~1.3 GB reader went on one
  // click of an unworded bin. A worded button now asks a second click.
  it('removes the reader on the second click only', async () => {
    const remove = window.mnemo.vision.remove as ReturnType<typeof vi.fn>;
    remove.mockClear();
    remove.mockResolvedValue({ success: true });
    status().mockResolvedValue({ success: true, data: { supported: true, ready: true, bytes: 1_340_220_048, installing: null } });
    render(<VisionReaderCard />);
    const button = await screen.findByTestId('vision-remove');
    expect(button.textContent).toBe('Remove');

    fireEvent.click(button);
    expect(remove).not.toHaveBeenCalled();
    expect(button.textContent).toBe('Confirm removal');

    fireEvent.click(button);
    await waitFor(() => expect(remove).toHaveBeenCalledOnce());
  });

  it('disarms after 4 s: a late second click arms again and removes nothing', async () => {
    const remove = window.mnemo.vision.remove as ReturnType<typeof vi.fn>;
    remove.mockClear();
    status().mockResolvedValue({ success: true, data: { supported: true, ready: true, bytes: 1_340_220_048, installing: null } });
    render(<VisionReaderCard />);
    const button = await screen.findByTestId('vision-remove');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(button);
      expect(button.textContent).toBe('Confirm removal');
      act(() => { vi.advanceTimersByTime(4100); });
      expect(button.textContent).toBe('Remove');
      fireEvent.click(button);
      expect(remove).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
