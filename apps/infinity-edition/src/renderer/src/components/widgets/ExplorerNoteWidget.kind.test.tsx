// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The file window picks its reader from the FILE, never from the title (doc 248): MnemoBudget opens
 * « Rapports/Mnemosyne OS abo 2026-11-18 16h10.pdf » titled « Mnemosyne OS abo », and that window
 * showed the note editor's « Markdown notes only » instead of the PDF reader (Tony, 2026-11-18).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import ExplorerNoteWidget from './ExplorerNoteWidget';

const props = {
  id: 'explorer-note-1' as never, initialX: 0, initialY: 0, zIndex: 1, canvasRef: createRef<HTMLDivElement>(), others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

beforeEach(() => {
  vi.mocked(window.mnemo.explorer.pdfInfo).mockResolvedValue({ success: true, data: { pages: 1 } });
  vi.mocked(window.mnemo.explorer.pdfPage).mockResolvedValue({ success: true, data: { dataUrl: 'data:image/png;base64,p1', width: 800, height: 1100 } });
});

describe('ExplorerNoteWidget picks its reader from the file', () => {
  it('a PDF titled by its project still opens in the PDF reader', async () => {
    render(<ExplorerNoteWidget {...props} path="C:/Docs/Mnemosyne Apps/MnemoBudget/Rapports/Mnemosyne OS abo 2026-11-18 16h10.pdf" name="Mnemosyne OS abo" />);
    expect(await screen.findByRole('toolbar', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(window.mnemo.explorer.pdfInfo).toHaveBeenCalledWith({ path: 'C:/Docs/Mnemosyne Apps/MnemoBudget/Rapports/Mnemosyne OS abo 2026-11-18 16h10.pdf' });
  });
});
