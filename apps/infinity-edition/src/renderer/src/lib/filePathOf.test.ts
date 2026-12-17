// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { filePathOf } from './filePathOf';
import { mockMnemo } from '../../../test/setup';

const file = (extra: Record<string, unknown> = {}) => Object.assign(new File(['x'], 'a.wav'), extra) as File;

describe('filePathOf', () => {
  const original = mockMnemo.dialog.pathForFile;
  afterEach(() => { mockMnemo.dialog.pathForFile = original; });

  it('reads the path through the preload bridge first (Electron 32+ has no File.path)', () => {
    mockMnemo.dialog.pathForFile = vi.fn(() => 'C:\\rec\\a.wav');
    expect(filePathOf(file())).toBe('C:\\rec\\a.wav');
  });

  it('falls back to the legacy File.path when the bridge gives nothing (Electron 31)', () => {
    mockMnemo.dialog.pathForFile = vi.fn(() => '');
    expect(filePathOf(file({ path: 'D:\\old\\a.wav' }))).toBe('D:\\old\\a.wav');
  });

  it('falls back when the bridge throws, and logs it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.dialog.pathForFile = vi.fn(() => { throw new Error('not a File'); });
    expect(filePathOf(file({ path: 'D:\\x.wav' }))).toBe('D:\\x.wav');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('says null, never "", for a File with no path on disk', () => {
    mockMnemo.dialog.pathForFile = vi.fn(() => '');
    expect(filePathOf(file())).toBeNull();
  });
});
