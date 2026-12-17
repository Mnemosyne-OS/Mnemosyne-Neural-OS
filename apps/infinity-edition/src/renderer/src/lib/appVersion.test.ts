// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The version label the dev panels show.
 *
 * Pinned because both dev widgets displayed a hardcoded `v1.0.0-dev` for the
 * app's whole life: they guarded on `'version' in v`, but `version:get` returns
 * `{ app, core, electron, … }` — no `version` key — so the guard never passed and
 * the placeholder stayed. The compiler could not see it (`in` is legal on any
 * object, and a cast silenced the rest), so a test is the only real guard.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  formatAppVersion,
  fetchAppVersionLabel,
  APP_VERSION_UNKNOWN,
  APP_VERSION_PENDING,
} from './appVersion';

/** The exact shape `version:get` returns — note: no `version` key, that was the bug. */
const info = (app: string) => ({
  app,
  core: '1.0.0',
  electron: '31.0.0',
  node: '20.0.0',
  chrome: '126',
  platform: 'win32',
  arch: 'x64',
});

afterEach(() => { vi.restoreAllMocks(); });

describe('formatAppVersion', () => {
  it('reads the APP field — the exact key the old code never looked at', () => {
    expect(formatAppVersion(info('1.3.5-infinity'))).toBe('v1.3.5-infinity');
  });

  it('never returns the old placeholder for a real version', () => {
    expect(formatAppVersion(info('1.3.5-infinity'))).not.toBe('v1.0.0-dev');
  });

  it('says unknown rather than inventing a number', () => {
    expect(formatAppVersion(null)).toBe(APP_VERSION_UNKNOWN);
    expect(formatAppVersion(undefined)).toBe(APP_VERSION_UNKNOWN);
    expect(formatAppVersion(info('   '))).toBe(APP_VERSION_UNKNOWN);
  });

  it('does not double the v prefix', () => {
    expect(formatAppVersion(info('1.3.5'))).toBe('v1.3.5');
  });
});

describe('fetchAppVersionLabel', () => {
  it('returns the running version', async () => {
    vi.mocked(window.mnemo.version.get).mockResolvedValue(info('1.3.5-infinity'));
    await expect(fetchAppVersionLabel()).resolves.toBe('v1.3.5-infinity');
  });

  it('survives a failing IPC — a dev panel must not break on a diagnostic read', async () => {
    vi.mocked(window.mnemo.version.get).mockRejectedValue(new Error('no handler'));
    await expect(fetchAppVersionLabel()).resolves.toBe(APP_VERSION_UNKNOWN);
  });

  it('the pending placeholder is not a version number', () => {
    // What the panels show before the first answer. It must never look like a
    // real version, which is exactly how the bug hid for so long.
    expect(APP_VERSION_PENDING).not.toMatch(/\d/);
  });
});
