// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WalletPromoRotator.test.tsx — the compact wallet's banner.
 *
 * What is pinned: it says nothing while the verdict is unknown; the licence
 * deck carries the purchase, and that button leaves a licence wall's request
 * to the full view's button (the request is taken once); the rotation is
 * driven by the progress bar's end, so it cannot drift from the bar; each
 * holder's banner opens what it names.
 *
 * And, read from the stylesheet: the pauses (hover, keyboard focus, reduced
 * motion) and the theme-only colours, which jsdom cannot see.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import WalletPromoRotator from './WalletPromoRotator';
import { mockMnemo } from '../../../../../test/setup';
import { setCreditOptOut } from '../../../lib/creditPreference';
import { OPEN_HUB_EVENT } from '../../../lib/hubDeepLink';
import {
  requestLicensePurchase, hasLicensePurchaseIntent, takeLicensePurchaseIntent,
} from '../../../lib/licensePurchaseIntent';
import type { LicenseUiState } from './walletShared';

const OFFER = {
  success: true,
  data: { enabled: true, packs: [], license: { usdMicro: 70_000_000, url: 'https://pay.example/x' } },
};
const NO_OFFER = { success: true, data: { enabled: false, packs: [], license: null } };

async function mount(license: LicenseUiState, onOpenFull = vi.fn()) {
  const view = render(<WalletPromoRotator license={license} onOpenFull={onOpenFull} />);
  // The Buy button's offer arrives on a promise.
  await act(async () => { await Promise.resolve(); });
  return { ...view, onOpenFull };
}

/**
 * The bar's end is what turns the slide. jsdom has no CSS animations, and
 * React may listen to the prefixed name there, so both are sent (the same
 * recipe as the other animated cards): React hears exactly one.
 */
function endProgress() {
  const el = screen.getByTestId('wallet-promo-progress');
  act(() => {
    el.dispatchEvent(new Event('animationend', { bubbles: true }));
    el.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }));
  });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.credits.purchaseOptions.mockResolvedValue(OFFER);
});
afterEach(() => {
  cleanup();
  takeLicensePurchaseIntent();
  vi.clearAllMocks();
});

describe('while the verdict is unknown', () => {
  it('draws nothing', async () => {
    const { container } = await mount('checking');
    expect(container.innerHTML).toBe('');
  });
});

describe('without a licence', () => {
  it('names the licence and its first benefit, with the purchase and its price', async () => {
    await mount('inactive');
    expect(screen.getByText('Infinity license')).toBeTruthy();
    expect(screen.getByText('Premium apps')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Buy the license · $70' })).toBeTruthy();
  });

  it('opens on the bonus credit the gate announces, with its amount', async () => {
    mockMnemo.credits.purchaseOptions.mockResolvedValue({
      success: true,
      data: { enabled: true, packs: [], license: { usdMicro: 70_000_000, url: 'https://pay.example/x', bonusCreditUsdMicro: 10_000_000 } },
    });
    await mount('inactive');
    expect(screen.getByText('$10 of cloud credit included')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Banner 1 of 7' }).getAttribute('aria-current')).toBe('true');
  });

  it('keeps the benefits and shows no button when nothing is on sale', async () => {
    mockMnemo.credits.purchaseOptions.mockResolvedValue(NO_OFFER);
    await mount('inactive');
    expect(screen.getByText('Premium apps')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Buy the license/ })).toBeNull();
  });

  it('opens the confirmation over the app, not inside the banner', async () => {
    await mount('inactive');
    fireEvent.click(screen.getByRole('button', { name: /Buy the license/ }));
    expect(screen.getByText('Continue')).toBeTruthy();
    expect(screen.getByTestId('wallet-promo').contains(screen.getByText('Continue'))).toBe(false);
  });

  it("leaves a licence wall's request to the full view's button", async () => {
    // The wallet turns to its full view on this request and unmounts the
    // banner: had the banner's button taken it, the full view would open
    // with no confirmation (the request is taken once).
    requestLicensePurchase();
    await mount('inactive');
    expect(screen.queryByText('Continue')).toBeNull();
    expect(hasLicensePurchaseIntent()).toBe(true);
  });

  it('turns to the next benefit when the progress bar ends, and loops', async () => {
    await mount('inactive');
    endProgress();
    expect(screen.getByText('A face for the assistant')).toBeTruthy();
    // Six slides without a bonus: five more turns come back to the first.
    for (let i = 0; i < 5; i++) endProgress();
    expect(screen.getAllByText('Premium apps').length).toBeGreaterThan(0);
  });

  it('goes to the slide whose dot is pressed', async () => {
    await mount('inactive');
    fireEvent.click(screen.getByRole('button', { name: 'Banner 4 of 6' }));
    expect(screen.getByText('A note becomes a video')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Banner 4 of 6' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Banner 5 of 6' }));
    expect(screen.getByText('Priority support')).toBeTruthy();
  });
});

describe('with a licence', () => {
  it('offers free credit first, and hands the ask to the full wallet', async () => {
    const { onOpenFull } = await mount('active');
    expect(screen.getByText('Free cloud credit')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ask/ }));
    expect(onOpenFull).toHaveBeenCalledTimes(1);
    // A holder is never sold the licence.
    expect(screen.queryByRole('button', { name: /Buy the license/ })).toBeNull();
  });

  it('leaves the free credit out for a person who opted out of it', async () => {
    setCreditOptOut(true);
    await mount('active');
    expect(screen.queryByText('Free cloud credit')).toBeNull();
    expect(screen.getByText('A face for the assistant')).toBeTruthy();
  });

  it('opens the Avatar Studio, the Hub, the company site and Discord', async () => {
    const studio = vi.fn();
    const hub = vi.fn();
    window.addEventListener('mnemo:open-avatar-studio', studio);
    window.addEventListener(OPEN_HUB_EVENT, hub);
    try {
      await mount('active');
      endProgress();
      fireEvent.click(screen.getByRole('button', { name: /Open/ }));
      expect(studio).toHaveBeenCalledTimes(1);
      endProgress();
      fireEvent.click(screen.getByRole('button', { name: /Open the Hub/ }));
      expect(hub).toHaveBeenCalledTimes(1);
      endProgress();
      fireEvent.click(screen.getByRole('button', { name: /Contact us/ }));
      expect(mockMnemo.openExternal).toHaveBeenCalledWith('https://mnemosyne-os.com/');
      endProgress();
      fireEvent.click(screen.getByRole('button', { name: /Join/ }));
      expect(mockMnemo.openExternal).toHaveBeenCalledWith('https://mnemosyne-os.io/discord');
    } finally {
      window.removeEventListener('mnemo:open-avatar-studio', studio);
      window.removeEventListener(OPEN_HUB_EVENT, hub);
    }
  });

  it('keeps one button whose label changes, so a keyboard focus survives the turn', async () => {
    await mount('active');
    const before = screen.getByRole('button', { name: /Ask/ });
    endProgress();
    expect(screen.getByRole('button', { name: /Open/ })).toBe(before);
  });
});

describe('the stylesheet', () => {
  const css = readFileSync(join(__dirname, 'walletPromo.css'), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');

  it('pauses the rotation under the pointer and under keyboard focus', () => {
    // :focus-visible, so a mouse click on a dot does not hold the rotation.
    expect(rules).toMatch(/\.wpr:hover \.wpr-fill,\s*\.wpr:has\(:focus-visible\) \.wpr-fill\s*\{\s*animation-play-state: paused;/);
  });

  it('keeps its tone property and selectors inside the banner', () => {
    // `data-tone` is also used by the cockpit cards and the title bar.
    expect(rules).not.toMatch(/(^|\n)\s*\[data-tone/);
    expect(rules).not.toMatch(/--tone\b/);
  });

  it('stops every animation under reduced motion', () => {
    const block = rules.slice(rules.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/animation: none !important;/);
    expect(block).toMatch(/transition: none !important;/);
  });

  it('takes every colour from the theme, with no fallback and no literal', () => {
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toMatch(/rgba?\(/);
    expect(rules).not.toMatch(/var\(--[\w-]+\s*,/);
  });

  it('never animates a filter', () => {
    expect(rules).not.toMatch(/filter/);
  });
});
