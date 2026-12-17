// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SecurityAdvisoryCard.test.tsx — the WIRING, not the rules.
 *
 * `securityAdvisories.test.ts` already holds who deserves an advisory. What is
 * exercised here is what a real press does: which key is dismissed, that the
 * Hub is actually asked to open, and — the one that matters most — that the two
 * ways out mean different things on disk. Every piece of this was green before
 * anyone had pressed a button (doc 96 §11).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import SecurityAdvisoryCard from './SecurityAdvisoryCard';
import { OPEN_HUB_EVENT } from '../../lib/hubDeepLink';
import { setDevMode, setDevValue, DEV_FLAG_HUB_ADVISORY } from '../../lib/devMode';

const ADVISORY = {
  appId: 'oikos', appName: 'Oikos',
  installedVersion: '1.0.0', latestVersion: '2.0.0', criticalSince: '2.0.0',
  key: 'oikos@2.0.0',
};

function serve(advisories: unknown[], over: Record<string, unknown> = {}): void {
  window.mnemo.hubSecurity.status = vi.fn().mockResolvedValue({
    success: true,
    data: { advisories, source: 'network', verified: true, ...over },
  });
}

/** Mount, then let the deliberate boot-path delay elapse. */
async function mountAndWait(): Promise<void> {
  render(<SecurityAdvisoryCard />);
  await act(async () => { vi.advanceTimersByTime(5_000); });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.hubSecurity.dismiss = vi.fn().mockResolvedValue({ success: true, data: { dismissed: [] } });
  serve([]);
});

afterEach(() => { vi.useRealTimers(); });

describe('what it shows', () => {
  it('renders nothing when there is nothing to warn about', async () => {
    await mountAndWait();
    expect(screen.queryByTestId('security-advisory')).toBeNull();
  });

  it('names the cartridge and BOTH versions — the fix, and the one being run', async () => {
    // Asserted on the interpolated DATA, not on the copy: a reworded sentence
    // must not fail this, and a sentence that lost a version must.
    serve([ADVISORY]);
    await mountAndWait();
    const body = await screen.findByTestId('security-advisory-body');
    expect(body.textContent).toContain('Oikos');
    expect(body.textContent).toContain('2.0.0');
    expect(body.textContent).toContain('1.0.0');
    expect(body.textContent).not.toContain('{{');
  });

  it('renders NOTHING when the catalog could not be verified', async () => {
    // Not a card saying "we could not check": silence. The refusal being tested
    // is main's — this only pins that the renderer never invents one.
    serve([], { verified: false, source: 'empty' });
    await mountAndWait();
    expect(screen.queryByTestId('security-advisory')).toBeNull();
  });

  it('does not even ASK on a secondary window', async () => {
    const original = window.location.search;
    Object.defineProperty(window, 'location', { value: { search: '?display=1' }, writable: true });
    serve([ADVISORY]);
    await mountAndWait();
    expect(window.mnemo.hubSecurity.status).not.toHaveBeenCalled();
    expect(screen.queryByTestId('security-advisory')).toBeNull();
    Object.defineProperty(window, 'location', { value: { search: original }, writable: true });
  });

  it('waits before asking, so the ask is never on the boot path', async () => {
    serve([ADVISORY]);
    render(<SecurityAdvisoryCard />);
    expect(window.mnemo.hubSecurity.status).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(3_000); });
    expect(window.mnemo.hubSecurity.status).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(2_000); });
    expect(window.mnemo.hubSecurity.status).toHaveBeenCalledTimes(1);
  });

  it('asks nothing after an unmount that beat the delay', async () => {
    serve([ADVISORY]);
    const { unmount } = render(<SecurityAdvisoryCard />);
    unmount();
    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(window.mnemo.hubSecurity.status).not.toHaveBeenCalled();
  });
});

describe('the two ways out — and why they are two', () => {
  it('"open the Hub" raises the deep link and dismisses NOTHING', async () => {
    const seen = vi.fn();
    window.addEventListener(OPEN_HUB_EVENT, seen);
    serve([ADVISORY]);
    await mountAndWait();
    fireEvent.click(await screen.findByTestId('security-advisory-open'));
    expect(seen).toHaveBeenCalledTimes(1);
    expect(window.mnemo.hubSecurity.dismiss).not.toHaveBeenCalled();
    // Still on screen: the human has not answered, they have gone to look.
    expect(screen.getByTestId('security-advisory')).toBeTruthy();
    window.removeEventListener(OPEN_HUB_EVENT, seen);
  });

  it('the × hides the card and WRITES NOTHING — it comes back next launch', async () => {
    serve([ADVISORY]);
    await mountAndWait();
    fireEvent.click(await screen.findByTestId('security-advisory-hide'));
    expect(screen.queryByTestId('security-advisory')).toBeNull();
    expect(window.mnemo.hubSecurity.dismiss).not.toHaveBeenCalled();
  });

  it('"don\'t tell me again" records THAT advisory\'s key and takes the card down', async () => {
    serve([ADVISORY]);
    await mountAndWait();
    fireEvent.click(await screen.findByTestId('security-advisory-never'));
    expect(window.mnemo.hubSecurity.dismiss).toHaveBeenCalledWith('oikos@2.0.0');
    await waitFor(() => expect(screen.queryByTestId('security-advisory')).toBeNull());
  });

  it('dismissing one of two advisories leaves the other standing', async () => {
    const second = { ...ADVISORY, appId: 'muse', appName: 'Muse', key: 'muse@3.0.0', criticalSince: '3.0.0' };
    serve([ADVISORY, second]);
    await mountAndWait();
    await waitFor(() => expect(screen.getAllByTestId('security-advisory')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('security-advisory-never')[0]!);
    expect(window.mnemo.hubSecurity.dismiss).toHaveBeenCalledWith('oikos@2.0.0');
    const left = await waitFor(() => {
      const cards = screen.getAllByTestId('security-advisory');
      expect(cards).toHaveLength(1);
      return cards;
    });
    expect(left[0]!.getAttribute('data-advisory-key')).toBe('muse@3.0.0');
  });
});

describe('when the ask itself fails', () => {
  it('journals the failure — a renderer console reaches no file', async () => {
    const journal = vi.fn();
    window.mnemo.logs.error = journal;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.mnemo.hubSecurity.status = vi.fn().mockResolvedValue({ success: false, error: 'gate down' });
    await mountAndWait();
    await waitFor(() => expect(journal).toHaveBeenCalledWith(expect.stringContaining('gate down')));
    expect(screen.queryByTestId('security-advisory')).toBeNull();
  });

  it('survives a preload with no bridge at all', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.mnemo.hubSecurity.status = vi.fn().mockImplementation(() => { throw new Error('no bridge'); });
    await mountAndWait();
    expect(screen.queryByTestId('security-advisory')).toBeNull();
  });
});

describe('the dev preview — the only way anyone can see this surface today', () => {
  it('shows nothing on its own: the value needs dev mode too', async () => {
    setDevValue(DEV_FLAG_HUB_ADVISORY, '2');
    await mountAndWait();
    expect(screen.queryByTestId('security-advisory')).toBeNull();
  });

  it('puts one card up, and two when asked for two', async () => {
    setDevMode(true);
    setDevValue(DEV_FLAG_HUB_ADVISORY, '1');
    const { unmount } = render(<SecurityAdvisoryCard />);
    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(screen.getAllByTestId('security-advisory')).toHaveLength(1);
    unmount();

    setDevValue(DEV_FLAG_HUB_ADVISORY, '2');
    await mountAndWait();
    expect(screen.getAllByTestId('security-advisory')).toHaveLength(2);
  });

  it('NEVER names a real cartridge — the names are invented', async () => {
    // A preview claiming a real app has a security problem is a sentence
    // somebody can screenshot. Both cards carry the fabricated label.
    setDevMode(true);
    setDevValue(DEV_FLAG_HUB_ADVISORY, '2');
    await mountAndWait();
    for (const body of screen.getAllByTestId('security-advisory-body')) {
      expect(body.textContent).toContain('Example cartridge');
    }
  });

  it('writes NOTHING when a previewed advisory is dismissed', async () => {
    // Its key is fabricated: recording it would silence nothing, while leaving
    // a line on disk that outlives the preview.
    setDevMode(true);
    setDevValue(DEV_FLAG_HUB_ADVISORY, '1');
    await mountAndWait();
    fireEvent.click(await screen.findByTestId('security-advisory-never'));
    expect(window.mnemo.hubSecurity.dismiss).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('security-advisory')).toBeNull());
  });

  it('is ADDED to what main reported, never substituted for it', async () => {
    // The trap the beta quest paid for: a dev toggle that overrides what the
    // machine actually said would hide a real warning behind a fake one.
    setDevMode(true);
    setDevValue(DEV_FLAG_HUB_ADVISORY, '1');
    serve([ADVISORY]);
    await mountAndWait();
    const keys = screen.getAllByTestId('security-advisory')
      .map(el => el.getAttribute('data-advisory-key'));
    expect(keys).toContain('oikos@2.0.0');
    expect(keys).toContain('preview:1');
  });

  it('dismissing the REAL one next to a preview still sends the real key', async () => {
    setDevMode(true);
    setDevValue(DEV_FLAG_HUB_ADVISORY, '1');
    serve([ADVISORY]);
    await mountAndWait();
    await waitFor(() => expect(screen.getAllByTestId('security-advisory')).toHaveLength(2));
    // The real advisory is rendered first (main's answer, then the preview).
    fireEvent.click(screen.getAllByTestId('security-advisory-never')[0]!);
    expect(window.mnemo.hubSecurity.dismiss).toHaveBeenCalledWith('oikos@2.0.0');
  });

  it('the card frame takes the danger token, not a red of its own (source check: jsdom drops var() in shorthands)', () => {
    const src = readFileSync(join(__dirname, 'SecurityAdvisoryCard.tsx'), 'utf8');
    expect(src).not.toMatch(/border: '1px solid rgba\(248,113,113/);
    expect(src).toMatch(/var\(--accent-danger-border, rgba\(248,113,113,0\.38\)\)/);
  });
});
