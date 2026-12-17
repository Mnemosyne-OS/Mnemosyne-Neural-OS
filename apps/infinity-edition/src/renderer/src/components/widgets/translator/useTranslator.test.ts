// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTranslator.test.ts — the translator's state machine: streaming into
 * `translatedText`, and the re-entrancy lock that stops a second call from
 * corrupting a translation already in flight.
 *
 * The lock is the real find in this file: `handleTranslate` opens a live
 * `window.mnemo.model.onChunk` subscription and only tears it down when ITS
 * OWN stream reports `done`. A second call, synchronous with the first (two
 * calls fired in the same tick — the closest a test gets to a genuinely
 * simultaneous double-click), used to open a SECOND subscription while the
 * first stayed registered, and overwrote `cleanupRef` so the first could
 * never be unsubscribed either. Both listeners then received every chunk
 * from BOTH inferences, so a stale first translation kept appending into a
 * second, newer one's `translatedText`. `isTranslating` state cannot guard
 * this — two calls in the same tick close over the same pre-update value —
 * so the fix is a ref, checked and set synchronously before anything else.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useTranslator } from './useTranslator';

type ChunkCb = (chunk: { text: string; done: boolean }) => void;

function setupModelMocks() {
  const chunkCbs: ChunkCb[] = [];
  const unsubFns: ReturnType<typeof vi.fn>[] = [];
  window.mnemo.model.onChunk = vi.fn((cb: ChunkCb) => {
    chunkCbs.push(cb);
    const unsub = vi.fn();
    unsubFns.push(unsub);
    return unsub;
  }) as unknown as typeof window.mnemo.model.onChunk;
  window.mnemo.model.onStage = vi.fn(() => vi.fn()) as unknown as typeof window.mnemo.model.onStage;
  return { chunkCbs, unsubFns };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  window.mnemo.model.getConfig = vi.fn().mockResolvedValue({ mode: 'local', local: { activeModel: 'system' } });
  window.mnemo.model.getInstalled = vi.fn().mockResolvedValue([]);
  window.mnemo.model.saveConfig = vi.fn().mockResolvedValue(undefined);
  window.mnemo.model.reloadConfig = vi.fn().mockResolvedValue(undefined);
  window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: true });
  window.mnemo.dialog.selectFile = vi.fn().mockResolvedValue(null);
  window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '' });
  window.mnemo.dialog.showSaveDialog = vi.fn().mockResolvedValue(null);
  window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: true });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('useTranslator — mount', () => {
  it('loads config and installed models on mount', async () => {
    window.mnemo.model.getConfig = vi.fn().mockResolvedValue({ mode: 'local', local: { activeModel: 'qwen35-2b-q4' } });
    window.mnemo.model.getInstalled = vi.fn().mockResolvedValue([{ id: 'qwen35-2b-q4', name: 'Qwen3.5 2B' }]);
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.activeModel).toBe('qwen35-2b-q4');
    expect(result.current.installedModels).toEqual([{ id: 'qwen35-2b-q4', name: 'Qwen3.5 2B' }]);
  });

  it('reads the cloud model/provider when mode is cloud', async () => {
    window.mnemo.model.getConfig = vi.fn().mockResolvedValue({ mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-2.5-flash' } });
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.activeModel).toBe('gemini-2.5-flash');
  });

  it('logs instead of swallowing a getConfig failure, and keeps sane defaults', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.model.getConfig = vi.fn().mockRejectedValue(new Error('ipc down'));
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('getConfig failed'), expect.any(Error));
    expect(result.current.activeModel).toBe('system');
  });

  it('does not set state after unmount when the mount fetch resolves late', async () => {
    let resolveConfig!: (v: unknown) => void;
    window.mnemo.model.getConfig = vi.fn(() => new Promise((r) => { resolveConfig = r; }));
    const { unmount } = renderHook(() => useTranslator());
    unmount();
    // Resolving after unmount must not throw or warn — the `cancelled` guard
    // inside the mount effect is what stops the late setState.
    await act(async () => {
      resolveConfig({ mode: 'local', local: { activeModel: 'late' } });
      await Promise.resolve();
    });
  });
});

describe('useTranslator — handleTranslate streaming', () => {
  it('accumulates streamed chunks into translatedText and clears isTranslating on done', async () => {
    const { chunkCbs } = setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.setSourceText('bonjour'); });
    await act(async () => {
      const p = result.current.handleTranslate();
      chunkCbs[0]?.({ text: 'hel', done: false });
      chunkCbs[0]?.({ text: 'lo', done: false });
      chunkCbs[0]?.({ text: '', done: true });
      await p;
    });

    expect(result.current.translatedText).toBe('hello');
    expect(result.current.isTranslating).toBe(false);
    expect(result.current.pipelineStage).toBeNull();
  });

  it('does nothing for blank source text', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleTranslate(); });
    expect(window.mnemo.model.onChunk).not.toHaveBeenCalled();
  });

  it('surfaces an engine error and resets the busy state', async () => {
    setupModelMocks();
    window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: false, error: 'no model loaded' });
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.setSourceText('hi'); });
    await act(async () => { await result.current.handleTranslate(); });
    expect(result.current.error).toBe('no model loaded');
    expect(result.current.isTranslating).toBe(false);
  });

  it('a refusal for want of credit is told apart by its RAW code, and goes with its line', async () => {
    setupModelMocks();
    window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: false, error: '[Mnemosyne Cloud] no credit grant', errorCode: 'no_account' });
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.setSourceText('hi'); });
    await act(async () => { await result.current.handleTranslate(); });
    expect(result.current.creditRefused).toBe('no_account');

    // Another error replaces the line: the packs must not stay under it.
    window.mnemo.dialog.selectFile = vi.fn().mockResolvedValue('C:\\a.md');
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
    await act(async () => { await result.current.handleImportFile(); });
    expect(result.current.error).toBe('EACCES');
    expect(result.current.creditRefused).toBeNull();

    window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: false, error: 'HTTP 401', errorCode: 'CLOUD_AUTH_FAILED' });
    await act(async () => { await result.current.handleTranslate(); });
    expect(result.current.error).toBe('HTTP 401');
    expect(result.current.creditRefused).toBeNull();
  });

  it('logs and surfaces a thrown infer failure', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setupModelMocks();
    window.mnemo.model.infer = vi.fn().mockRejectedValue(new Error('socket closed'));
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.setSourceText('hi'); });
    await act(async () => { await result.current.handleTranslate(); });
    expect(result.current.error).toContain('socket closed');
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('handleTranslate failed'), expect.any(Error));
  });
});

describe('useTranslator — the re-entrancy lock', () => {
  it('a second handleTranslate call fired in the same tick opens no second subscription', async () => {
    const { chunkCbs } = setupModelMocks();
    let resolveInfer!: (v: unknown) => void;
    window.mnemo.model.infer = vi.fn(() => new Promise((r) => { resolveInfer = r; }));
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.setSourceText('hello'); });

    // Two calls, back to back, with no render or await between them — the
    // exact shape of a race the earlier state-only guard could not stop.
    let p1!: Promise<void>, p2!: Promise<void>;
    act(() => {
      p1 = result.current.handleTranslate();
      p2 = result.current.handleTranslate();
    });

    expect(window.mnemo.model.onChunk).toHaveBeenCalledTimes(1);

    await act(async () => {
      chunkCbs[0]?.({ text: '', done: true });
      resolveInfer({ success: true });
      await Promise.all([p1, p2]);
    });
  });

  it('a stale first stream cannot clobber a second, later translation once the first has finished', async () => {
    // A realistic (not degenerate) sequence: translate, let it finish, THEN
    // translate again. This is the case the lock must never block.
    const { chunkCbs } = setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.setSourceText('first'); });
    await act(async () => {
      const p = result.current.handleTranslate();
      chunkCbs[0]?.({ text: 'FIRST', done: false });
      chunkCbs[0]?.({ text: '', done: true });
      await p;
    });
    expect(result.current.translatedText).toBe('FIRST');

    act(() => { result.current.setSourceText('second'); });
    await act(async () => {
      const p = result.current.handleTranslate();
      chunkCbs[1]?.({ text: 'SECOND', done: false });
      chunkCbs[1]?.({ text: '', done: true });
      await p;
    });
    // A fresh translation always clears the field first — no leftover text.
    expect(result.current.translatedText).toBe('SECOND');
    expect(window.mnemo.model.onChunk).toHaveBeenCalledTimes(2);
  });

  it('an error from the first call releases the lock so the next call can proceed', async () => {
    setupModelMocks();
    window.mnemo.model.infer = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ success: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.setSourceText('hi'); });
    await act(async () => { await result.current.handleTranslate(); });
    expect(result.current.isTranslating).toBe(false);

    await act(async () => { await result.current.handleTranslate(); });
    expect(window.mnemo.model.onChunk).toHaveBeenCalledTimes(2);
  });
});

describe('useTranslator — model selection', () => {
  it('restores the system default and reports it via the localized message', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleModelChange('system'); });
    expect(result.current.success).toBe('Restored default system model');
  });

  it('routes a known local id into local mode and reports it as active', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleModelChange('qwen35-2b-q4'); });
    expect(window.mnemo.model.saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'local', llmModel: 'qwen35-2b-q4' }),
    );
    expect(result.current.success).toBe('Model active: qwen35-2b-q4');
  });

  it('routes an unrecognized id into cloud mode with the gemini fallback provider', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleModelChange('some-new-model'); });
    expect(window.mnemo.model.saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'cloud', cloud: expect.objectContaining({ provider: 'gemini', model: 'some-new-model' }) }),
    );
  });

  it('logs and surfaces a save failure with the localized message', async () => {
    setupModelMocks();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.model.saveConfig = vi.fn().mockRejectedValue(new Error('disk full'));
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleModelChange('qwen35-2b-q4'); });
    expect(result.current.error).toBe('Failed to set model: Error: disk full');
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('handleModelChange failed'), expect.any(Error));
  });
});

describe('useTranslator — file import/export', () => {
  it('imports a file and reports the localized loaded message', async () => {
    setupModelMocks();
    window.mnemo.dialog.selectFile = vi.fn().mockResolvedValue('C:\\docs\\notes.md');
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: 'hello there' });
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleImportFile(); });
    expect(result.current.sourceText).toBe('hello there');
    expect(result.current.success).toBe('Loaded notes.md');
  });

  it('surfaces the localized read-failure message when the dialog reports one missing', async () => {
    setupModelMocks();
    window.mnemo.dialog.selectFile = vi.fn().mockResolvedValue('C:\\docs\\notes.md');
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: false });
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleImportFile(); });
    expect(result.current.error).toBe('Failed to read file');
  });

  it('does nothing when the file dialog is cancelled', async () => {
    setupModelMocks();
    window.mnemo.dialog.selectFile = vi.fn().mockResolvedValue(null);
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleImportFile(); });
    expect(window.mnemo.dialog.readFile).not.toHaveBeenCalled();
  });

  it('exports and reports the localized saved message', async () => {
    setupModelMocks();
    window.mnemo.dialog.showSaveDialog = vi.fn().mockResolvedValue('C:\\docs\\out.md');
    window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: true });
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.setTranslatedText('bonjour le monde'); });
    await act(async () => { await result.current.handleExportFile(); });
    expect(result.current.success).toBe('Saved translation to out.md');
  });

  it('does nothing when there is no translated text to export', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.handleExportFile(); });
    expect(window.mnemo.dialog.showSaveDialog).not.toHaveBeenCalled();
  });
});

describe('useTranslator — drag and drop import', () => {
  function dropEvent(file: File): React.DragEvent {
    return {
      preventDefault: () => {},
      dataTransfer: { files: [file] },
    } as unknown as React.DragEvent;
  }

  it('rejects a file type outside .md/.txt with the localized message', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    const file = new File(['binary'], 'image.png', { type: 'image/png' });
    act(() => { result.current.handleDrop(dropEvent(file)); });
    expect(result.current.error).toBe('Only .md and .txt files are supported for import.');
  });

  it('loads a dropped .md file into sourceText', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    const file = new File(['# Title\ncontent'], 'doc.md', { type: 'text/markdown' });
    act(() => { result.current.handleDrop(dropEvent(file)); });
    // jsdom's FileReader resolves asynchronously with no fixed delay —
    // poll instead of a single setTimeout(0), which was flaky under load.
    await waitFor(() => expect(result.current.sourceText).toContain('content'));
    expect(result.current.success).toBe('Loaded doc.md');
  });

  it('tracks drag-over and drag-leave state', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.handleDragOver({ preventDefault: () => {} } as React.DragEvent); });
    expect(result.current.isDragOver).toBe(true);
    act(() => { result.current.handleDragLeave(); });
    expect(result.current.isDragOver).toBe(false);
  });
});

describe('useTranslator — misc', () => {
  it('swaps source and target languages, but never when source is "auto"', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.setSourceLang('en'); result.current.setTargetLang('fr'); });
    act(() => { result.current.handleSwapLanguages(); });
    expect(result.current.sourceLang).toBe('fr');
    expect(result.current.targetLang).toBe('en');

    act(() => { result.current.setSourceLang('auto'); });
    act(() => { result.current.handleSwapLanguages(); });
    expect(result.current.sourceLang).toBe('auto'); // unchanged, auto has no fixed language to swap back to
  });

  it('reports character and word counts through the localized template', async () => {
    setupModelMocks();
    const { result } = renderHook(() => useTranslator());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.getCounts('hello world')).toBe('11 chars | 2 words');
    expect(result.current.getCounts('')).toBe('0 chars | 0 words');
  });
});
