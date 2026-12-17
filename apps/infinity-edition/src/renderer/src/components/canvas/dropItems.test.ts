// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dropItems.test.ts — what a drop is carrying, read once for every surface.
 *
 * It had no test while it lived inside CanvasCapture, and a mutation check found
 * out: stripping the cap off the file branch killed nothing. The rule this file
 * holds is now shared by two doors (the capture flow and the link chips' icon),
 * so a change here reaches both.
 *
 * 🚨 The load-bearing claim is that NOTHING here reads a filesystem path.
 * `File.path` is Electron-31-only, empty for anything that was never on disk,
 * and asking for it is what broke the icon drop on screen (doc 119 §11).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  collectFromDataTransfer, readFileToItem, readFilesToItems, extOfName, itemExt,
} from './dropItems';

/** The slice of DataTransfer this module reads, as a plain object. */
function dt(payload: { files?: File[]; data?: Record<string, string> }): DataTransfer {
  return {
    files: payload.files ?? [],
    getData: (t: string) => payload.data?.[t] ?? '',
  } as unknown as DataTransfer;
}

const png = (name: string) => new File(['xy'], name, { type: 'image/png' });

describe('readFileToItem', () => {
  it('🚨 yields BYTES, a name and a mime — and never a path', async () => {
    const item = await readFileToItem(png('logo.png'));
    expect(item.bytesBase64).toBeTruthy();
    expect(item.suggestedName).toBe('logo.png');
    expect(item.mime).toBe('image/png');
    expect(item).not.toHaveProperty('path');
    expect(item.url).toBeUndefined();
  });

  it('names a nameless file rather than sending an empty one', async () => {
    const item = await readFileToItem(new File(['x'], '', { type: 'image/png' }));
    expect(item.suggestedName).toBe('capture.png');
  });

  it('leaves the mime absent when the runtime declared none', async () => {
    // 🎭 undefined, not 'application/octet-stream' — main reads the bytes and
    // is the authority; a guessed mime here would out-rank a measured one.
    const item = await readFileToItem(new File(['x'], 'mystery', { type: '' }));
    expect(item.mime).toBeUndefined();
  });
});

describe('collectFromDataTransfer', () => {
  it('takes the files when there are files', async () => {
    const got = await collectFromDataTransfer(dt({ files: [png('a.png'), png('b.png')] }), 24);
    expect(got.items).toHaveLength(2);
    expect(got.items[0]?.suggestedName).toBe('a.png');
    expect(got.dropped).toBe(0);
  });

  it('🚨 prefers the FILE when the drag carries both', async () => {
    // A drag out of a web page often has both. The file needs no second fetch,
    // no referrer, and cannot 403 on a hotlink.
    const got = await collectFromDataTransfer(dt({
      files: [png('a.png')],
      data: { 'text/uri-list': 'https://example.com/b.png' },
    }), 24);
    expect(got.items).toHaveLength(1);
    expect(got.items[0]?.bytesBase64).toBeTruthy();
    expect(got.items[0]?.url).toBeUndefined();
  });

  it('🚨 falls back to the dragged URL — the only thing most web drags carry', async () => {
    const got = await collectFromDataTransfer(dt({
      data: { 'text/uri-list': 'https://example.com/logo.png' },
    }), 24);
    expect(got.items).toEqual([{ url: 'https://example.com/logo.png' }]);
  });

  it('reads text/plain when there is no uri-list', async () => {
    const got = await collectFromDataTransfer(dt({
      data: { 'text/plain': 'https://example.com/logo.png' },
    }), 24);
    expect(got.items).toHaveLength(1);
  });

  it('takes every URL of a multi-line list', async () => {
    const got = await collectFromDataTransfer(dt({
      data: { 'text/uri-list': 'https://a.example/1.png\r\nhttps://a.example/2.png' },
    }), 24);
    expect(got.items).toHaveLength(2);
  });

  it('🚨 only http(s) — a dragged path or a javascript: is not a URL to fetch', async () => {
    const got = await collectFromDataTransfer(dt({
      data: { 'text/plain': 'C:/pics/local.png\njavascript:alert(1)\nfile:///etc/passwd' },
    }), 24);
    expect(got.items).toHaveLength(0);
  });

  it('🚨 caps the files and COUNTS what it left — never a silent slice', async () => {
    const files = Array.from({ length: 5 }, (_, i) => png(`f${i}.png`));
    const got = await collectFromDataTransfer(dt({ files }), 2);
    expect(got.items).toHaveLength(2);
    expect(got.dropped).toBe(3);
  });

  it('caps the URLs and counts them the same way', async () => {
    const urls = Array.from({ length: 5 }, (_, i) => `https://a.example/${i}.png`).join('\n');
    const got = await collectFromDataTransfer(dt({ data: { 'text/uri-list': urls } }), 2);
    expect(got.items).toHaveLength(2);
    expect(got.dropped).toBe(3);
  });

  it('a drag of plain words yields nothing, and says nothing was dropped', async () => {
    const got = await collectFromDataTransfer(dt({ data: { 'text/plain': 'just some words' } }), 24);
    expect(got.items).toHaveLength(0);
    expect(got.dropped).toBe(0);
  });
});

describe('extOfName / itemExt', () => {
  it('reads the extension, lowercased', () => {
    expect(extOfName('Logo.PNG')).toBe('.png');
    expect(extOfName('  spaced.webp  ')).toBe('.webp');
  });

  it('🎭 answers null when there is none — never a guessed one', () => {
    expect(extOfName('no-extension')).toBeNull();
    expect(extOfName(undefined)).toBeNull();
    expect(extOfName('')).toBeNull();
  });

  it('strips a query and a hash off a URL', () => {
    expect(itemExt({ url: 'https://a.example/logo.png?v=2&w=64' })).toBe('.png');
    expect(itemExt({ url: 'https://a.example/logo.svg#icon' })).toBe('.svg');
  });

  it('prefers the file NAME over the URL when both are there', () => {
    expect(itemExt({ suggestedName: 'real.webp', url: 'https://a.example/x.png' })).toBe('.webp');
  });

  it('answers null for a URL with no extension at all', () => {
    // Most image URLs on the web look like this; a caller must not read the
    // null as "not an image".
    expect(itemExt({ url: 'https://cdn.example.com/i/8f3a21' })).toBeNull();
  });
});

describe('🚨 readFileToItem always SETTLES', () => {
  /**
   * The one uncapped await on the whole drop path, and the reason the icon field
   * could sit on "saving the image" forever (field 2026-09-15, third report).
   * A File dragged out of a web page is sometimes a promised file whose bytes
   * Chromium never materialises: the reader fires NEITHER `load` NOR `error`,
   * so every deadline the callers had put on their IPC guarded the wrong half.
   */
  function deadReader(): { abort: ReturnType<typeof vi.fn> } {
    const abort = vi.fn();
    class DeadReader {
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      result: string | null = null;
      abort = abort;
      readAsDataURL(): void { /* the read that never comes back */ }
    }
    vi.stubGlobal('FileReader', DeadReader);
    return { abort };
  }

  it('a read that never answers becomes a FAILURE, not a wait', async () => {
    deadReader();
    try {
      await expect(readFileToItem(png('stuck.png'), { timeoutMs: 20 })).rejects.toThrow(/timed out/);
    } finally { vi.unstubAllGlobals(); }
  });

  it('and it is ABORTED — a read left running outlives the promise nobody awaits', async () => {
    const { abort } = deadReader();
    try {
      await expect(readFileToItem(png('stuck.png'), { timeoutMs: 20 })).rejects.toThrow();
      expect(abort).toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it('a reader that throws on the spot is a failure too, never a hang', async () => {
    class ThrowingReader {
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      result: string | null = null;
      abort(): void { /* nothing started */ }
      readAsDataURL(): void { throw new Error('blob is gone'); }
    }
    vi.stubGlobal('FileReader', ThrowingReader);
    try {
      await expect(readFileToItem(png('gone.png'))).rejects.toThrow('blob is gone');
    } finally { vi.unstubAllGlobals(); }
  });

  it('🪤 a bare `.map(readFileToItem)` does not COMPILE, and would not bite if it did', async () => {
    // A deadline as a second POSITIONAL argument made `.map(readFileToItem)`
    // hand each read its array index: the first file of every drop got a 0 ms
    // deadline and failed instantly, at both call sites at once. In an options
    // object the mistake is a type error — the line below is pinned by
    // `@ts-expect-error`, which itself fails the build if it ever stops being
    // one — and an index that got past it is ignored rather than obeyed.
    const items = await Promise.all(
      // @ts-expect-error an index is not an options object, and must never be read as one
      [png('a.png'), png('b.png')].map(readFileToItem),
    );
    expect(items[0]?.bytesBase64).toBeTruthy();
    expect(items[1]?.bytesBase64).toBeTruthy();
  });

  it('🎭 a read that WORKS is never aborted behind its own back', async () => {
    const abort = vi.fn();
    const proto = FileReader.prototype as unknown as { abort: () => void };
    const real = proto.abort;
    proto.abort = abort;
    try {
      const item = await readFileToItem(png('fine.png'), { timeoutMs: 20 });
      expect(item.bytesBase64).toBeTruthy();
      await new Promise(r => { setTimeout(r, 60); });
      expect(abort).not.toHaveBeenCalled();
    } finally { proto.abort = real; }
  });

  it('🎭 and it DISARMS its deadline — no timer outlives the read', async () => {
    // The guard that makes the late timer harmless is not the same thing as
    // cancelling it: every drop would still leave one pending, on a path that
    // runs for each file of each drop for the life of the window. Only the
    // clock is faked here, so the reader still completes on its own queue.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const before = vi.getTimerCount();
      await readFileToItem(png('fine.png'));
      expect(vi.getTimerCount()).toBe(before);
    } finally { vi.useRealTimers(); }
  });
});

describe('readFilesToItems — one unreadable file is one failure, not the gesture\'s (verifier pass 2026-09-26)', () => {
  it('keeps the readable files, counts the ghost, and says why', async () => {
    // A non-Blob makes jsdom's FileReader throw before any event — the shape a
    // page-promised File takes when its bytes never come.
    const ghost = { name: 'ghost.png', type: 'image/png' } as unknown as File;
    const out = await readFilesToItems([png('a.png'), ghost, png('b.png')], 10);
    expect(out.items.map(i => i.suggestedName)).toEqual(['a.png', 'b.png']);
    expect(out.unreadable).toBe(1);
    expect(out.unreadableReasons).toHaveLength(1);
    expect(out.unreadableReasons[0]).toBeTruthy();
    expect(out.dropped).toBe(0);
  });

  it('the drop reader carries the same count, and a URL drop reports zero', async () => {
    const ghost = { name: 'ghost.png', type: 'image/png' } as unknown as File;
    const files = await collectFromDataTransfer(dt({ files: [ghost, png('ok.png')] }), 10);
    expect(files.items).toHaveLength(1);
    expect(files.unreadable).toBe(1);
    const urls = await collectFromDataTransfer(dt({ data: { 'text/uri-list': 'https://ex.com/a.png' } }), 10);
    expect(urls.unreadable).toBe(0);
    expect(urls.unreadableReasons).toEqual([]);
  });
});
