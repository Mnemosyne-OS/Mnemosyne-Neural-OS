// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebSettings.hermes.test.tsx — the Hermes tile asks before it switches.
 *
 * The page's half of the consent: picking Hermes the first time opens the
 * dialog and saves NOTHING; the confirm button is dead until "I understood"
 * is ticked; cancelling saves nothing. Main's half is webSearchConsent.test.ts.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import WebSettings from './WebSettings';
import en from '../../../i18n/locales/en.json';

type Fn = ReturnType<typeof vi.fn>;
const mnemo = () => (window as unknown as { mnemo: { web: { getConfig: Fn; setConfig: Fn }; hermes: { status: Fn } } }).mnemo;

// A Jina user who set a key: the route is in use, so its tile is always on screen.
const jinaCfg = { enabled: false, provider: 'jina', jinaApiKey: 'jina_k', searxngUrl: '', maxResults: 5, reformulate: true, depth: 'fast', strictRelevance: true, triggerWords: [] };
const settle = async () => { await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); }); };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
  mnemo().web.getConfig.mockResolvedValue({ success: true, data: jinaCfg });
  mnemo().web.setConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'hermes', enabled: true, hermesConsentAt: '2026-09-25T10:00:00Z' } });
  mnemo().hermes.status.mockResolvedValue({ success: true, data: { installed: true, home: '/h', managed: true, apiServer: { enabled: false, keyPresent: false } } });
});

describe('the Hermes tile', () => {
  it('opens the consent dialog and saves nothing on the first pick', async () => {
    render(<WebSettings />);
    await settle();
    fireEvent.click(screen.getByTestId('web-tile-hermes'));
    expect(screen.getByTestId('hermes-consent-dialog')).toBeTruthy();
    expect(mnemo().web.setConfig).not.toHaveBeenCalled();
  });

  it('keeps confirm dead until "I understood" is ticked, then switches and turns web on', async () => {
    render(<WebSettings />);
    await settle();
    fireEvent.click(screen.getByTestId('web-tile-hermes'));
    const confirm = screen.getByTestId('hermes-consent-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(mnemo().web.setConfig).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('hermes-consent-check'));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await settle();
    expect(mnemo().web.setConfig).toHaveBeenCalledWith({ provider: 'hermes', hermesConsent: true, enabled: true });
    expect(screen.queryByTestId('hermes-consent-dialog')).toBeNull();
    expect(screen.getByTestId('web-tile-hermes').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('hermes-panel-ready')).toBeTruthy();
  });

  it('cancelling saves nothing and leaves the provider as it was', async () => {
    render(<WebSettings />);
    await settle();
    fireEvent.click(screen.getByTestId('web-tile-hermes'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('hermes-consent-dialog')).toBeNull();
    expect(mnemo().web.setConfig).not.toHaveBeenCalled();
    expect(screen.getByTestId('web-tile-jina').getAttribute('aria-checked')).toBe('true');
  });

  it('switches directly once consent exists', async () => {
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, hermesConsentAt: '2026-09-01T00:00:00Z' } });
    render(<WebSettings />);
    await settle();
    fireEvent.click(screen.getByTestId('web-tile-hermes'));
    expect(screen.queryByTestId('hermes-consent-dialog')).toBeNull();
    await settle();
    expect(mnemo().web.setConfig).toHaveBeenCalledWith({ provider: 'hermes' });
  });

  it('a refused save puts the page back on what main holds', async () => {
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, hermesConsentAt: '2026-09-01T00:00:00Z' } });
    mnemo().web.setConfig.mockResolvedValue({ success: false, error: 'HERMES_CONSENT_REQUIRED' });
    render(<WebSettings />);
    await settle();
    fireEvent.click(screen.getByTestId('web-tile-hermes'));
    await settle();
    expect(screen.getByTestId('web-tile-jina').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Search through Hermes needs an agreement first.')).toBeTruthy();
  });

  it('withdraws in one click, shows search as off, and keeps Hermes as the tile', async () => {
    const agreed = { ...jinaCfg, provider: 'hermes', enabled: true, hermesConsentAt: '2026-09-01T00:00:00Z' };
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: agreed });
    mnemo().web.setConfig.mockResolvedValue({ success: true, data: { ...agreed, enabled: false, hermesConsentAt: null } });
    render(<WebSettings />);
    await settle();
    fireEvent.click(screen.getByTestId('hermes-withdraw'));
    await settle();
    expect(mnemo().web.setConfig).toHaveBeenCalledWith({ hermesConsent: false });
    expect(screen.getByTestId('hermes-withdrawn')).toBeTruthy();
    expect(screen.getByTestId('web-tile-hermes').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('hermes-withdraw')).toBeNull();
  });

  it('after a withdrawal, "give my agreement" goes through the dialog again', async () => {
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'hermes', hermesConsentAt: null } });
    render(<WebSettings />);
    await settle();
    fireEvent.click(screen.getByTestId('hermes-agree'));
    expect(screen.getByTestId('hermes-consent-dialog')).toBeTruthy();
    expect(mnemo().web.setConfig).not.toHaveBeenCalled();
  });

  it('an unreadable consent date never prints "Invalid Date"', async () => {
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'hermes', hermesConsentAt: 'garbage' } });
    render(<WebSettings />);
    await settle();
    const row = screen.getByTestId('hermes-consent-row').textContent ?? '';
    expect(row).not.toMatch(/Invalid/);
    expect(row).toContain('Agreement given.');
  });

  it('a failed Hermes probe says so and offers to look again — never "checking" for ever', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'hermes', hermesConsentAt: '2026-09-01T00:00:00Z' } });
    mnemo().hermes.status.mockRejectedValueOnce(new Error('ipc down'));
    render(<WebSettings />);
    await settle();
    expect(screen.getByTestId('hermes-probe-failed')).toBeTruthy();
    expect(screen.queryByTestId('hermes-checking')).toBeNull();
    fireEvent.click(screen.getByText('Check again'));
    await settle();
    expect(mnemo().hermes.status).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('hermes-panel-ready')).toBeTruthy();
    warn.mockRestore();
  });

  it('the status card never asks a Hermes user for a credential', async () => {
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'hermes', hermesConsentAt: null } });
    render(<WebSettings />);
    await settle();
    expect(screen.getByText('Follow the step shown below: give the agreement, or install Hermes.')).toBeTruthy();
  });

  it('the page reader is a choice: Jina by default, "this machine" saves pageReader local', async () => {
    render(<WebSettings />);
    await settle();
    expect(screen.getByTestId('web-reader-jina').getAttribute('aria-checked')).toBe('true');
    // "You are in confidential mode" would be false on the Jina provider.
    expect(screen.queryByTestId('web-reader-searxng-warn')).toBeNull();
    fireEvent.click(screen.getByTestId('web-reader-local'));
    await settle();
    expect(mnemo().web.setConfig).toHaveBeenCalledWith({ pageReader: 'local' });
  });

  it('warns a SearXNG user whose pages are still read through Jina, and only then', async () => {
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'searxng', searxngUrl: 'http://127.0.0.1:8888' } });
    const { unmount } = render(<WebSettings />);
    await settle();
    expect(screen.getByTestId('web-reader-searxng-warn')).toBeTruthy();
    unmount();
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'searxng', searxngUrl: 'http://127.0.0.1:8888', pageReader: 'local' } });
    render(<WebSettings />);
    await settle();
    expect(screen.queryByTestId('web-reader-searxng-warn')).toBeNull();
  });

  it('a Jina or SearXNG user costs no Hermes probe', async () => {
    render(<WebSettings />);
    await settle();
    expect(mnemo().hermes.status).not.toHaveBeenCalled();
  });

  it('an install still running in main is shown as running when the panel comes back', async () => {
    type Fn2 = ReturnType<typeof vi.fn>;
    const hermes = (window as unknown as { mnemo: { hermes: { managedInstallStatus: Fn2; managedInstall: Fn2 } } }).mnemo.hermes;
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'hermes', hermesConsentAt: '2026-09-01T00:00:00Z' } });
    mnemo().hermes.status.mockResolvedValue({ success: true, data: { installed: false, home: null, managed: false, apiServer: { enabled: false, keyPresent: false } } });
    hermes.managedInstallStatus.mockResolvedValueOnce({
      success: true,
      data: { running: true, stage: 'deps', pct: null, startedAt: new Date().toISOString(), finishedAt: null, error: null, cancelled: false, output: [], installed: null, memory: null, home: '', pin: { tag: 'v', version: '0', bytes: 74_685_046 } },
    });
    render(<WebSettings />);
    await settle();
    expect(screen.getByTestId('hermes-install-progress').textContent).toContain('step 6 of 8');
    expect(screen.queryByTestId('hermes-install')).toBeNull();
    expect(hermes.managedInstall).not.toHaveBeenCalled();
  });

  it('offers the install when Hermes is not on the machine', async () => {
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, provider: 'hermes', hermesConsentAt: '2026-09-01T00:00:00Z' } });
    mnemo().hermes.status.mockResolvedValue({ success: true, data: { installed: false, home: null, managed: false, apiServer: { enabled: false, keyPresent: false } } });
    render(<WebSettings />);
    await settle();
    expect(screen.getByTestId('hermes-install')).toBeTruthy();
  });
});

describe('simple and advanced', () => {
  const hermesCfg = { ...jinaCfg, provider: 'hermes', enabled: true, hermesConsentAt: '2026-09-01T00:00:00Z' };

  it('a Hermes user sees Hermes alone: no Docker, no key, until Advanced is opened', async () => {
    localStorage.setItem('mnemo:web_pro_mode', '0');
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: hermesCfg });
    render(<WebSettings />);
    await settle();
    expect(screen.getByTestId('web-tile-hermes')).toBeTruthy();
    expect(screen.queryByTestId('web-tile-searxng')).toBeNull();
    expect(screen.queryByTestId('web-tile-jina')).toBeNull();

    fireEvent.click(screen.getByTestId('web-advanced-toggle'));
    expect(screen.getByTestId('web-tile-searxng')).toBeTruthy();
    expect(screen.getByTestId('web-tile-jina')).toBeTruthy();
    // Opening Advanced shows the choices, never the SearXNG panel of a provider not in use.
    expect(screen.queryByText('Launch SearXNG')).toBeNull();
  });

  it('a fresh install (Jina default, no key, off) opens on Hermes alone', async () => {
    localStorage.setItem('mnemo:web_pro_mode', '0');
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, jinaApiKey: '' } });
    render(<WebSettings />);
    await settle();
    expect(screen.getByTestId('web-tile-hermes')).toBeTruthy();
    expect(screen.queryByTestId('web-tile-jina')).toBeNull();
  });

  it('Advanced cannot close on a Jina user: the provider in use never hides', async () => {
    localStorage.setItem('mnemo:web_pro_mode', '0');
    render(<WebSettings />);
    await settle();
    const toggle = screen.getByTestId('web-advanced-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(screen.getByTestId('web-tile-jina').getAttribute('aria-checked')).toBe('true');
  });

  // WEB-1 (2026-11-14): on a fresh install the status card said « Add the
  // credential below » while that field sat in the folded « Advanced mode ».
  it('a fresh install names where the engines are, not a credential field hidden in the fold', async () => {
    localStorage.setItem('mnemo:web_pro_mode', '0');
    mnemo().web.getConfig.mockResolvedValue({ success: true, data: { ...jinaCfg, jinaApiKey: '' } });
    render(<WebSettings />);
    await settle();
    expect(screen.getByText(en.web.statusNotConfiguredHintPick)).toBeTruthy();
    expect(screen.queryByText(en.web.statusNotConfiguredHint)).toBeNull();
    // Unfolded, the credential field is on screen: the sentence that points at it is right again.
    fireEvent.click(screen.getByTestId('web-advanced-toggle'));
    expect(screen.getByText(en.web.statusNotConfiguredHint)).toBeTruthy();
    localStorage.setItem('mnemo:web_pro_mode', '0');
  });
});
