// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isWebp } from './thumbPng';

const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

describe('isWebp (doc 244 §9): the bytes, never the file name', () => {
  it('says WebP for RIFF….WEBP, and nothing else', () => {
    expect(isWebp(ascii('RIFF\0\0\0\0WEBPVP8 '))).toBe(true);
    expect(isWebp(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe(false);
    expect(isWebp(ascii('RIFF\0\0\0\0WAVEfmt '))).toBe(false);
    expect(isWebp(ascii('RIFF'))).toBe(false);
  });
});
