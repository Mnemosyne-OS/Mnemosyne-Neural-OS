// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * bootOnce.test.ts — the renderer entry boots once per page; a hot re-run
 * reloads instead of mounting a second App (doc 194 §1.2).
 */
import { describe, it, expect, vi } from 'vitest';
import { bootOnce } from './bootOnce';

describe('bootOnce', () => {
  it('boots on the first run and leaves its mark in the HMR data', () => {
    const data: Record<string, unknown> = {};
    const boot = vi.fn();
    const reload = vi.fn();
    expect(bootOnce(data, boot, reload)).toBe('booted');
    expect(boot).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(data.booted).toBe(true);
  });

  it('a hot re-run of the entry reloads the page and never boots a second App', () => {
    const data: Record<string, unknown> = {};
    const boot = vi.fn();
    const reload = vi.fn();
    bootOnce(data, boot, reload);
    expect(bootOnce(data, boot, reload)).toBe('reloaded');
    expect(boot).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a build without HMR boots every time it is asked (once per page there)', () => {
    const boot = vi.fn();
    const reload = vi.fn();
    expect(bootOnce(undefined, boot, reload)).toBe('booted');
    expect(reload).not.toHaveBeenCalled();
  });
});
