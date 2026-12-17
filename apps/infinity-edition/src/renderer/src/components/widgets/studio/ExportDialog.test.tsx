// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExportDialog.test.tsx — the box that ends "it works one time in three".
 *
 * The complaint this answers is not that exports failed; it is that a success
 * and three different failures looked identical from the outside. So what is
 * pinned here is that each phase says something DIFFERENT, that a skipped
 * plane is never folded into a success, and that a written file can be reached
 * without hunting for it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ExportDialog from './ExportDialog';
import type { ExportReport } from './exportReport';

afterEach(cleanup);

function show(report: ExportReport, h = {
  onClose: vi.fn(), onOpenFile: vi.fn(), onRevealFile: vi.fn(),
}) {
  render(<ExportDialog report={report} {...h} />);
  return h;
}

const done: ExportReport = {
  phase: 'done', format: 'png', scope: 'board',
  filePath: '/home/t/Pictures/board-7.png', bytes: 2_400_000, drawn: 3, skipped: [],
};

describe('while it runs', () => {
  it('says so, and offers nothing that would be a lie yet', () => {
    show({ phase: 'running', format: 'pdf', scope: 'board' });
    expect(screen.getByTestId('studio-export-dialog')).toBeTruthy();
    // ⛔ No Open button: there is no file to open.
    expect(screen.queryByText(/Open/)).toBeNull();
  });

  it('cannot be closed mid-write, because nothing here can cancel one', () => {
    const h = show({ phase: 'running', format: 'png', scope: 'board' });
    fireEvent.click(screen.getByTestId('studio-export-dialog'));
    expect(h.onClose).not.toHaveBeenCalled();
  });
});

describe('when it worked', () => {
  it('names the file and its size, and reaches it two ways', () => {
    const h = show(done);
    // Anchored: the whole path is on its own line below and would match too.
    expect(screen.getByText(/^board-7\.png/)).toBeTruthy();
    expect(screen.getByText(/2\.4 MB/)).toBeTruthy();
    expect(screen.getByText('/home/t/Pictures/board-7.png')).toBeTruthy();
    fireEvent.click(screen.getByText('Open'));
    expect(h.onOpenFile).toHaveBeenCalledWith('/home/t/Pictures/board-7.png');
    fireEvent.click(screen.getByText('Show in folder'));
    expect(h.onRevealFile).toHaveBeenCalledWith('/home/t/Pictures/board-7.png');
  });

  it('shows a dash for a size the host did not report', () => {
    // 🎭 A file written with no size reported is UNKNOWN, not empty.
    show({ ...done, bytes: null });
    expect(screen.getByText(/board-7\.png · —/)).toBeTruthy();
  });

  it('still says what it LEFT OUT — a smaller picture is not a success', () => {
    // 🚨 This is the silent failure the dialog exists for: planes whose bytes
    // had not been read back were dropped with a `continue` and the export
    // reported "Exported" all the same.
    show({
      ...done, drawn: 1,
      skipped: [
        { label: 'a wolf in fog', reason: 'pending' },
        { label: 'a red door', reason: 'unreadable' },
      ],
    });
    expect(screen.getByText(/2 plane\(s\) left out/)).toBeTruthy();
    expect(screen.getByText(/a wolf in fog/)).toBeTruthy();
    expect(screen.getByText(/a red door/)).toBeTruthy();
  });

  it('announces a cut list rather than contradicting its own count', () => {
    // ✂️ Eight named under a heading that says eight, or a count and a list
    // that disagree. The second is worse than a wrong count.
    show({
      ...done,
      skipped: Array.from({ length: 9 }, (_, i) => ({ label: `p${i}`, reason: 'pending' as const })),
    });
    expect(screen.getByText(/9 plane\(s\) left out/)).toBeTruthy();
    expect(screen.getByText(/and 3 more/)).toBeTruthy();
  });
});

describe('when it failed', () => {
  it('gives the sentence AND the raw code, since only one of them is actionable', () => {
    show({
      phase: 'failed', format: 'png', scope: 'board',
      reason: 'TOO_LARGE: 310 MB', skipped: [], drawn: 4,
    });
    expect(screen.getByText(/too large to write/)).toBeTruthy();
    expect(screen.getByText('TOO_LARGE: 310 MB')).toBeTruthy();
  });

  it('shows the raw code alone when no sentence describes it', () => {
    // ⛔ Better a bare code than a generic sentence about a different failure.
    show({
      phase: 'failed', format: 'pdf', scope: 'board',
      reason: 'EBUSY: resource busy or locked', skipped: [],
    });
    expect(screen.getByText('EBUSY: resource busy or locked')).toBeTruthy();
  });

  it('offers no Open button, because there is nothing on disk to open', () => {
    show({ phase: 'failed', format: 'png', scope: 'board', reason: 'NO_PATH' });
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.queryByText('Show in folder')).toBeNull();
  });

  it('closes on the button and on a click outside', () => {
    const h = show({ phase: 'failed', format: 'png', scope: 'board', reason: 'NO_PATH' });
    fireEvent.click(screen.getByText('Close'));
    expect(h.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('studio-export-dialog'));
    expect(h.onClose).toHaveBeenCalledTimes(2);
  });

  it('does not close when the click is INSIDE the card', () => {
    // 🪤 The card sits inside the backdrop: without the stop, reading the
    // failure closes the box that is showing it.
    const h = show({ phase: 'failed', format: 'png', scope: 'board', reason: 'NO_PATH' });
    fireEvent.click(screen.getByRole('dialog'));
    expect(h.onClose).not.toHaveBeenCalled();
  });
});
