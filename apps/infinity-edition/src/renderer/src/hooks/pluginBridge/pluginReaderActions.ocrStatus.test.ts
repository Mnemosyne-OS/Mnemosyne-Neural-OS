// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `reader.ocrStatus` (doc 177 §14.6): a cartridge that reads photos asks whether
 * an OCR engine is installed BEFORE reading, because `reader.extractDocument`
 * says one and the same sentence for "no engine" and "nothing read on this
 * image". The door reports the active engine and whether it is ready, and
 * fails loudly when the host cannot say: a silent "not installed" would send
 * the person to install an engine they have.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readerActions } from './pluginReaderActions';
import type { ActionContext } from './pluginBridgeTypes';

const engines = () => vi.mocked(window.mnemo.ocr.engines);
const status = () => vi.mocked(window.mnemo.ocr.status);
const run = () => readerActions['reader.ocrStatus']!.handler({ pluginId: 'mnemo-budget', payload: undefined } as unknown as ActionContext);

beforeEach(() => {
  engines().mockReset();
  status().mockReset();
});

describe('reader.ocrStatus', () => {
  it('asks for the vault:read grant, the one the reader door itself asks for', () => {
    expect(readerActions['reader.ocrStatus']!.permission).toBe('vault:read');
  });

  it('reports the active engine as installed when the host says it is ready', async () => {
    engines().mockResolvedValue({ success: true, data: { engines: [{ id: 'rapidocr', label: 'RapidOCR', gpu: false }], active: 'rapidocr' } });
    status().mockResolvedValue({ success: true, data: { ready: true } });
    expect(await run()).toEqual({ installed: true, engine: 'rapidocr', label: 'RapidOCR' });
    expect(status()).toHaveBeenCalledWith('rapidocr');
  });

  it('reports it missing when the host says the active engine is not ready', async () => {
    engines().mockResolvedValue({ success: true, data: { engines: [{ id: 'rapidocr', label: 'RapidOCR', gpu: false }], active: 'rapidocr' } });
    status().mockResolvedValue({ success: true, data: { ready: false } });
    expect(await run()).toEqual({ installed: false, engine: 'rapidocr', label: 'RapidOCR' });
  });

  it('🚨 fails instead of answering "missing" when the host could not read the engines or the status', async () => {
    engines().mockResolvedValue({ success: false, error: 'config unreadable' });
    await expect(run()).rejects.toThrow('config unreadable');
    engines().mockResolvedValue({ success: true, data: { engines: [], active: 'mineru' } });
    status().mockResolvedValue({ success: false, error: 'status failed' });
    await expect(run()).rejects.toThrow('status failed');
  });
});
