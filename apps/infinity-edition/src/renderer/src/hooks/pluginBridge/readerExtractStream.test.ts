// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Streaming `reader.extractDocument` — the OCR page counter a cartridge sees.
 *
 * Two failure modes this guards, both silent by nature: showing a stranger's
 * progress (the host OCRs for the RAG scan too, on the same push channel), and
 * showing none at all because two layers spell the same path differently.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readerActions } from './pluginReaderActions';
import type { OcrProgressEvent } from '../../../../shared/types/ipc/activityBus';

type Progress = OcrProgressEvent;

const BOOK = 'C:\\books\\scan.pdf';

/** Captures the host subscription so a test can push progress at will. */
function hostProgress() {
  let push: ((p: Progress) => void) | null = null;
  const unsub = vi.fn();
  (window.mnemo.ocr.onProgress as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    (cb: (p: Progress) => void) => { push = cb; return unsub; },
  );
  return { emit: (p: Progress) => push?.(p), unsub };
}

const run = (payload: Record<string, unknown>, sendChunk?: (t: string) => void) =>
  readerActions['reader.extractDocument']!.handler({ pluginId: 'test', payload, sendChunk });

beforeEach(() => { vi.clearAllMocks(); });

describe('reader.extractDocument streaming', () => {
  it('forwards progress for the requested file', async () => {
    const host = hostProgress();
    const chunks: string[] = [];
    const done = run({ filePath: BOOK }, (t) => chunks.push(t));
    const frame: Progress = { filePath: BOOK, phase: 'reading', page: 7, of: 512 };
    host.emit(frame);
    await done;
    expect(chunks).toEqual([JSON.stringify(frame)]);
  });

  it('ignores the progress of a document nobody here asked for', async () => {
    const host = hostProgress();
    const chunks: string[] = [];
    const done = run({ filePath: BOOK }, (t) => chunks.push(t));
    host.emit({ filePath: 'C:\\vaults\\someone-elses.pdf', phase: 'reading', page: 3, of: 9 });
    await done;
    expect(chunks).toEqual([]);
  });

  it('still matches when separators or case differ between layers', async () => {
    const host = hostProgress();
    const chunks: string[] = [];
    const done = run({ filePath: BOOK }, (t) => chunks.push(t));
    host.emit({ filePath: 'c:/Books/Scan.pdf', phase: 'reading', page: 2, of: 4 });
    await done;
    expect(chunks).toHaveLength(1);
  });

  it('unsubscribes once the extraction settles, success or failure', async () => {
    const host = hostProgress();
    await run({ filePath: BOOK }, () => {});
    expect(host.unsub).toHaveBeenCalledTimes(1);

    (window.mnemo.conversation.extractDocument as unknown as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('boom'));
    const host2 = hostProgress();
    await expect(run({ filePath: BOOK }, () => {})).rejects.toThrow('boom');
    expect(host2.unsub).toHaveBeenCalledTimes(1);
  });

  it('does not subscribe at all for a plain invoke', async () => {
    hostProgress();
    await run({ filePath: BOOK });
    expect(window.mnemo.ocr.onProgress).not.toHaveBeenCalled();
  });

  it('asks for the whole book, not the chat cap', async () => {
    await run({ filePath: BOOK });
    expect(window.mnemo.conversation.extractDocument)
      .toHaveBeenCalledWith(BOOK, { forceOcr: false, full: true });
  });

  it('forwards the queued state, not only pages — waiting is information', async () => {
    const host = hostProgress();
    const chunks: string[] = [];
    const done = run({ filePath: BOOK }, (t) => chunks.push(t));
    host.emit({ filePath: BOOK, phase: 'queued', ahead: 2 });
    await done;
    expect(JSON.parse(chunks[0]!)).toMatchObject({ phase: 'queued', ahead: 2 });
  });
});
