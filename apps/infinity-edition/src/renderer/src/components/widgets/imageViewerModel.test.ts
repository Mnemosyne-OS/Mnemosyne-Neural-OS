// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { classifyRefusal, usesCanvasReader, viewFromRead } from './imageViewerModel';

describe('imageViewerModel', () => {
  it('a file that is not on disk is MISSING, any other refusal is an error', () => {
    expect(classifyRefusal('File does not exist')).toEqual({ url: null, missing: true });
    expect(classifyRefusal('Access denied: path outside user home directory')).toEqual({ url: null, missing: false });
    expect(classifyRefusal(undefined)).toEqual({ url: null, missing: false });
  });

  it('the view keeps the verdict: missing stays missing after it is cached', () => {
    // The first draft cached only the URL, so a missing file re-read from the
    // cache became "could not read this image" on the way back.
    expect(viewFromRead(undefined)).toEqual({ state: 'loading' });
    expect(viewFromRead({ url: 'data:image/png;base64,AA==', missing: false })).toEqual({ state: 'ok', url: 'data:image/png;base64,AA==' });
    expect(viewFromRead({ url: null, missing: true })).toEqual({ state: 'missing' });
    expect(viewFromRead({ url: null, missing: false })).toEqual({ state: 'error' });
  });
});

describe('usesCanvasReader — images on another drive (field 2026-10-21)', () => {
  it('sends displayable images to the unfenced canvas reader, tif to the fenced one', () => {
    expect(usesCanvasReader(String.raw`D:\Obsidian\pot.JPG`)).toBe(true);
    expect(usesCanvasReader('/home/a/b.webp')).toBe(true);
    expect(usesCanvasReader(String.raw`D:\scans\page.tif`)).toBe(false);
    expect(usesCanvasReader(String.raw`D:\notes.md`)).toBe(false);
  });
  it('reads the canvas reader\'s missing file as missing, not as a broken viewer', () => {
    expect(classifyRefusal(String.raw`ENOENT: no such file or directory, stat 'D:\a.jpg'`).missing).toBe(true);
  });
});
