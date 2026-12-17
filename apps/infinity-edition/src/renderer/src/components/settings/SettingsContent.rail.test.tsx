// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsContent.rail.test.tsx — the rail of Settings (2026-11-14, audit SH-02
 * and SH-03): Reset stays at the foot out of the scrolling list, a fade says the
 * list goes on, and a label cut by the rail's width ends in an ellipsis and
 * shows whole on hover.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import SettingsContent from './SettingsContent';
import { setLang } from '../../i18n/useI18n';
import { consumeSettingsDeepLink } from '../../lib/settingsDeepLink';

const model = () => window.mnemo.model as unknown as Record<'getConfig' | 'saveConfig', ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  model().getConfig.mockResolvedValue({});
  model().saveConfig.mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.useRealTimers(); });

async function mountSettings() {
  await act(async () => { render(<SettingsContent onClose={() => {}} onReset={() => {}} />); });
}

/** Gives the list a geometry jsdom does not compute. */
function setGeometry(el: HTMLElement, { scrollHeight, clientHeight, scrollTop }: { scrollHeight: number; clientHeight: number; scrollTop: number }) {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
  Object.defineProperty(el, 'scrollTop', { configurable: true, writable: true, value: scrollTop });
}

describe('the rail of Settings', () => {
  it('every opening starts with the list open, whatever was folded before (2026-11-17)', async () => {
    // A fold left by an older version, which remembered it: no longer read.
    localStorage.setItem('mnemo:settings-nav-collapsed', 'true');
    await mountSettings();
    expect(screen.getByRole('searchbox')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Collapse panel' })).toBeTruthy();
    // Folded now, open again at the next opening.
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Collapse panel' })); });
    expect(screen.queryByRole('searchbox')).toBeNull();
    cleanup();
    await mountSettings();
    expect(screen.getByRole('searchbox')).toBeTruthy();
  });

  it('🚨 Reset sits at the foot, out of the list that scrolls (audit SH-02)', async () => {
    await mountSettings();
    const list = screen.getByTestId('settings-rail-list');
    const reset = screen.getByTestId('settings-rail-reset');
    expect(list.contains(reset), 'Reset scrolls away with the list').toBe(false);
    // And the pages are in the list.
    expect(list.contains(screen.getByRole('button', { name: 'Appearance' }))).toBe(true);
  });

  it('a fade says the list goes on, and goes once its end is reached', async () => {
    await mountSettings();
    const list = screen.getByTestId('settings-rail-list');
    setGeometry(list, { scrollHeight: 1200, clientHeight: 600, scrollTop: 0 });
    fireEvent.scroll(list);
    expect(screen.getByTestId('settings-rail-more')).toBeTruthy();

    setGeometry(list, { scrollHeight: 1200, clientHeight: 600, scrollTop: 600 });
    fireEvent.scroll(list);
    expect(screen.queryByTestId('settings-rail-more')).toBeNull();
  });

  it('a long label ends in an ellipsis, and shows whole on hover only when it is cut (audit SH-03)', async () => {
    await mountSettings();
    const button = screen.getByRole('button', { name: 'Appearance' });
    const span = button.querySelector<HTMLElement>('[data-rail-label]')!;
    expect(span.style.textOverflow).toBe('ellipsis');
    expect(span.style.minWidth).toBe('0px');

    vi.useFakeTimers();
    // Not cut: no tip.
    Object.defineProperty(span, 'scrollWidth', { configurable: true, value: 80 });
    Object.defineProperty(span, 'clientWidth', { configurable: true, value: 120 });
    fireEvent.mouseEnter(button);
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseLeave(button);

    // Cut: the whole label in a tip.
    Object.defineProperty(span, 'scrollWidth', { configurable: true, value: 200 });
    fireEvent.mouseEnter(button);
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.getByRole('tooltip').textContent).toContain('Appearance');
  });
});

describe('the rail marks a failed automatic backup (audit backup-status-tiny-and-invisible)', () => {
  const status = () => (window.mnemo.backup as unknown as { status: ReturnType<typeof vi.fn> }).status;
  let saved: unknown;
  beforeEach(() => { saved = status().getMockImplementation(); });
  afterEach(() => { status().mockImplementation(saved as never); });
  const run = (ok: boolean) => ({
    success: true,
    data: { configured: true, lastRun: { at: '2026-11-13T03:00:00.000Z', ok }, running: null },
  });

  it('🚨 the last run failed: « Backup » carries a mark, and says why to a screen reader', async () => {
    status().mockResolvedValue(run(false));
    await mountSettings();
    expect(await screen.findByTestId('settings-rail-backup-failed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Backup & Restore · Last backup failed' })).toBeTruthy();
  });

  it('the last run worked: no mark', async () => {
    status().mockResolvedValue(run(true));
    await mountSettings();
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('settings-rail-backup-failed')).toBeNull();
    expect(screen.getByRole('button', { name: 'Backup & Restore' })).toBeTruthy();
  });

  it('🚨 a backup set up and never run yet draws no mark: absent is not failed', async () => {
    status().mockResolvedValue({ success: true, data: { configured: true, lastRun: null, running: null } });
    await mountSettings();
    await waitFor(() => expect(status()).toHaveBeenCalled());
    // Past the read: the timeout race and its `finally` settle before a macrotask.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(screen.queryByTestId('settings-rail-backup-failed')).toBeNull();
    expect(screen.getByRole('button', { name: 'Backup & Restore' })).toBeTruthy();
  });

  it('an unreadable state draws no mark, and says so in the log', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    status().mockResolvedValue({ success: false, error: 'BOOM' });
    await mountSettings();
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('settings-rail-backup-failed')).toBeNull();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
