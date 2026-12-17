// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAudioImport.test — what a drop SAYS, especially when it says no.
 *
 * 🚨 The rule the module's own docstring states: "a file the importer cannot
 * read is REFUSED OUT LOUD. Dropping something and seeing nothing happen is
 * the failure this zone exists to avoid."
 *
 * Since doc 112 §13 the zone sends EVERY dropped path to main, because only
 * main can tell a folder from a file. The refusals now come back from main —
 * the undecodable ones in the FIRST progress push, so they are on screen
 * while the rest is still decoding, which is what the zone used to do itself.
 *
 * ⚠️ The drop zone itself (`useGalleryDropZone`) is the house one and is
 * tested where it lives. These tests drive `takeFiles` through the zone's
 * `onFiles`, captured from the options it is handed.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

/** What the zone was handed, so a test can fire a drop without a DOM drag. */
let onFiles: ((files: File[]) => void) | null = null;
let zoneEnabled = true;
vi.mock('../galleryDropZone', () => ({
  useGalleryDropZone: (_el: unknown, opts: { enabled: boolean; onFiles: (f: File[]) => void }) => {
    onFiles = opts.onFiles;
    zoneEnabled = opts.enabled;
    return false;
  },
}));

import { useAudioImport } from './useAudioImport';

type Failed = { name: string; error: string }[];
type ImportData = {
  imported: string[]; failed: Failed;
  truncated: { name: string; kept: number; found: number }[]; batchError: string | null;
};
type ImportAnswer = { success: boolean; error?: string; data?: ImportData };
const ok = (over: Partial<ImportData> = {}): ImportAnswer => ({
  success: true, data: { imported: ['abc'], failed: [], truncated: [], batchError: null, ...over },
});

const importFn = vi.fn(async (_paths: string[]): Promise<ImportAnswer> => ok());
const pickAudio = vi.fn(async (_opts?: { folder?: boolean }) => ({
  success: true as boolean, error: undefined as string | undefined, data: { paths: [] as string[] },
}));
/** The push channel, captured so a test can play main's progress events. */
let push: ((p: RecorderImportProgress | null) => void) | null = null;
const onImport = vi.fn((cb: (p: RecorderImportProgress | null) => void) => {
  push = cb;
  return () => { push = null; };
});

/** A dropped file, which in Electron 31 still carries its path. */
const file = (path: string): File =>
  Object.assign(new File(['x'], path.split(/[\\/]/).pop() ?? path), { path }) as File;

beforeEach(() => {
  onFiles = null;
  zoneEnabled = true;
  push = null;
  importFn.mockReset();
  pickAudio.mockReset();
  importFn.mockResolvedValue(ok());
  pickAudio.mockResolvedValue({ success: true, error: undefined, data: { paths: [] } });
  (window as unknown as { mnemo: unknown }).mnemo = {
    recorder: { import: importFn, pickAudio, onImport },
  };
});

describe('dropping files on the recorder', () => {
  it('sends EVERY dropped path to main, a folder and a non-audio file included', async () => {
    // 🚨 « Interviews 2024.03 » is a folder that looks like a file with an odd
    // extension. Refusing it here, on its name, would refuse a whole batch.
    renderHook(() => useAudioImport(() => undefined));
    await act(async () => {
      onFiles!([file('C:\\a\\talk.wav'), file('C:\\a\\notes.txt'), file('C:\\a\\Interviews 2024.03')]);
    });
    expect(importFn).toHaveBeenCalledWith(['C:\\a\\talk.wav', 'C:\\a\\notes.txt', 'C:\\a\\Interviews 2024.03']);
  });

  it('shows main\'s refusals, each with its own reason', async () => {
    importFn.mockResolvedValue(ok({
      imported: [],
      failed: [{ name: 'notes.txt', error: 'UNSUPPORTED_FORMAT' }, { name: 'broken.wav', error: 'NO_SAMPLES' }],
    }));
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { onFiles!([file('/a/broken.wav'), file('/a/notes.txt')]); });
    await waitFor(() => {
      // Two different refusals, two different next steps, both on screen.
      expect(result.current.failed).toEqual([
        { name: 'notes.txt', error: 'UNSUPPORTED_FORMAT' },
        { name: 'broken.wav', error: 'NO_SAMPLES' },
      ]);
    });
  });

  it('shows a refusal WHILE the rest decodes, from main\'s first push', async () => {
    let release: (() => void) | null = null;
    importFn.mockImplementation(() => new Promise(r => {
      release = () => r(ok({ failed: [{ name: 'notes.txt', error: 'UNSUPPORTED_FORMAT' }] }));
    }));
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { onFiles!([file('/a/talk.wav'), file('/a/notes.txt')]); });
    await act(async () => {
      push!({ done: 0, total: 1, name: 'talk.wav', failed: [{ name: 'notes.txt', error: 'UNSUPPORTED_FORMAT' }] });
    });
    // 🚨 An import is seconds to minutes; the person is told about the second
    // file now, not when the first one is finished.
    expect(result.current.failed).toEqual([{ name: 'notes.txt', error: 'UNSUPPORTED_FORMAT' }]);
    expect(result.current.busyName).toBe('talk.wav');
    await act(async () => { release!(); });
    await waitFor(() => expect(result.current.busyName).toBeNull());
  });

  it('follows main\'s count, and ignores a push when it is not importing', async () => {
    let release: (() => void) | null = null;
    importFn.mockImplementation(() => new Promise(r => { release = () => r(ok()); }));
    const { result } = renderHook(() => useAudioImport(() => undefined));
    // Another window's import: this hook is not running, so it is not ours.
    await act(async () => { push!({ done: 3, total: 9, name: 'theirs.wav', failed: [] }); });
    expect(result.current.progress).toBeNull();
    expect(result.current.busyName).toBeNull();

    await act(async () => { onFiles!([file('/a/one.wav')]); });
    await act(async () => { push!({ done: 4, total: 30, name: 'five.wav', failed: [] }); });
    expect(result.current.progress).toEqual({ done: 4, total: 30 });
    expect(result.current.busyName).toBe('five.wav');
    await act(async () => { release!(); });
    await waitFor(() => expect(result.current.progress).toBeNull());
  });

  it('says a truncated folder and a batch that could not be saved', async () => {
    importFn.mockResolvedValue(ok({
      truncated: [{ name: 'Archive', kept: 500, found: 812 }],
      batchError: 'BATCHES_UNREADABLE',
    }));
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { onFiles!([file('/a/Archive')]); });
    await waitFor(() => expect(result.current.truncated).toEqual([{ name: 'Archive', kept: 500, found: 812 }]));
    expect(result.current.batchError).toBe('BATCHES_UNREADABLE');
  });

  it('says the whole call failing', async () => {
    importFn.mockResolvedValue({ success: false, error: 'NO_FILES' });
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { onFiles!([file('/a/talk.wav')]); });
    await waitFor(() => expect(result.current.failed).toEqual([{ name: '', error: 'NO_FILES' }]));
  });

  it('says the bridge THROWING rather than answering, and reopens the zone', async () => {
    importFn.mockRejectedValue(new Error('the bridge is gone'));
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { onFiles!([file('/a/talk.wav')]); });
    await waitFor(() => expect(result.current.failed).toEqual([{ name: '', error: 'the bridge is gone' }]));
    // A throw must not lock the drop target forever.
    expect(result.current.busyName).toBeNull();
  });

  it('refreshes the list only when something actually landed', async () => {
    const onImported = vi.fn();
    importFn.mockResolvedValue(ok({ imported: [], failed: [{ name: 'a.wav', error: 'NO_SAMPLES' }] }));
    const { result } = renderHook(() => useAudioImport(onImported));
    await act(async () => { onFiles!([file('/a/a.wav')]); });
    await waitFor(() => expect(result.current.busyName).toBeNull());
    expect(onImported).not.toHaveBeenCalled();
  });

  it('shuts the zone while one import runs, and reopens it after', async () => {
    let release: (() => void) | null = null;
    importFn.mockImplementation(() => new Promise(r => { release = () => r(ok({ imported: ['x'] })); }));
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { onFiles!([file('/a/talk.wav')]); });
    // A zone that accepts a second drop it will silently ignore is worse than
    // one that visibly does not light up.
    expect(zoneEnabled).toBe(false);
    expect(result.current.busyName).toBe('talk.wav');
    // 🎭 And it says WHEN it started: a clock proves the work, a spinner only
    // claims it (doc 119 §14).
    expect(result.current.busySince).toBeGreaterThan(0);
    await act(async () => { release!(); });
    await waitFor(() => expect(result.current.busyName).toBeNull());
    expect(result.current.busySince).toBeNull();
  });

  it('says nothing at all when the picker is cancelled', async () => {
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { result.current.browse(); });
    await waitFor(() => expect(result.current.failed).toEqual([]));
    expect(importFn).not.toHaveBeenCalled();
  });

  it('opens a FOLDER dialog for the folder button, and imports what it picked', async () => {
    pickAudio.mockResolvedValue({ success: true, error: undefined, data: { paths: ['/a/Interviews'] } });
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { result.current.browseFolder(); });
    await waitFor(() => expect(importFn).toHaveBeenCalledWith(['/a/Interviews']));
    expect(pickAudio).toHaveBeenCalledWith({ folder: true });
  });

  it('opens the FILE dialog for the ordinary browse', async () => {
    const { result } = renderHook(() => useAudioImport(() => undefined));
    await act(async () => { result.current.browse(); });
    await waitFor(() => expect(pickAudio).toHaveBeenCalled());
    expect(pickAudio.mock.calls[0]![0]).toBeUndefined();
  });

  it('lets go of the push channel when it unmounts', () => {
    const { unmount } = renderHook(() => useAudioImport(() => undefined));
    expect(push).not.toBeNull();
    unmount();
    expect(push).toBeNull();
  });
});
