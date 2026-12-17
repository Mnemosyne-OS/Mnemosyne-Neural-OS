// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BuyLicenseButton.test.tsx — where the confirmation appears, and when it does
 * not appear at all.
 *
 * The bug this pins: in the wallet's distance view the confirmation expanded IN
 * PLACE, and it is taller than that window — so it pushed itself out through
 * the bottom edge and the buy button became a way to break the layout (field
 * 2026-08-28). The content is the same either way; only the frame changes.
 *
 * And the older rule underneath it, which matters more: no offer from the gate
 * means NO BUTTON. A shop window with no till is a tease, and a button that
 * leads nowhere is worse than no button.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup, fireEvent, screen } from '@testing-library/react';
import { BuyLicenseButton } from './BuyLicenseButton';
import { mockMnemo } from '../../../../../test/setup';
import { requestLicensePurchase, takeLicensePurchaseIntent } from '../../../lib/licensePurchaseIntent';

const OFFER = {
  success: true,
  data: { enabled: true, packs: [], license: { usdMicro: 70_000_000, url: 'https://pay.example/x' } },
};
const NO_OFFER = { success: true, data: { enabled: false, packs: [], license: null } };
/** The real labels: the locale resolves in this suite, so a key would never match. */
const GO = 'Continue';

async function mount(props: Parameters<typeof BuyLicenseButton>[0] = {}) {
  const view = render(<BuyLicenseButton {...props} />);
  // The offer arrives on a promise; the button does not exist before it lands.
  await act(async () => { await Promise.resolve(); });
  return view;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.credits.purchaseOptions.mockResolvedValue(OFFER);
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.clearAllMocks(); });

describe('with nothing on sale', () => {
  it('renders no button at all', async () => {
    // Remote-activated: pulling the price from the gate hides this on every
    // install at once. A button that leads nowhere is worse than none.
    mockMnemo.credits.purchaseOptions.mockResolvedValue(NO_OFFER);
    const { container } = await mount();
    expect(container.querySelector('button')).toBeNull();
  });

  it('renders no button when the gate cannot be reached', async () => {
    mockMnemo.credits.purchaseOptions.mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = await mount();
    expect(container.querySelector('button')).toBeNull();
  });
});

describe('the confirmation', () => {
  it('expands in place by default, where the panel has the room', async () => {
    const { container } = await mount();
    await act(async () => { fireEvent.click(container.querySelector('button') as HTMLElement); });
    // Still inside the caller's own tree.
    expect(container.textContent).toContain(GO);
  });

  it('opens over the app as a sheet when asked, not inside its window', async () => {
    // The distance view is shorter than this content; in place, it left the box.
    const { container } = await mount({ presentation: 'sheet' });
    await act(async () => { fireEvent.click(container.querySelector('button') as HTMLElement); });
    expect(container.textContent).not.toContain(GO);
    expect(screen.getByText(GO)).toBeTruthy();
  });

  it('closes on the backdrop without buying anything', async () => {
    const { container } = await mount({ presentation: 'sheet' });
    await act(async () => { fireEvent.click(container.querySelector('button') as HTMLElement); });
    const backdrop = screen.getByText(GO).closest('div[style*="position: fixed"]');
    await act(async () => { fireEvent.click(backdrop as HTMLElement); });
    expect(screen.queryByText(GO)).toBeNull();
    expect(mockMnemo.openExternal).not.toHaveBeenCalled();
  });

  it('sends the payment to the browser, on the gate-built URL', async () => {
    // The renderer never assembles a payment URL; it opens the one main built.
    const { container } = await mount({ presentation: 'sheet' });
    await act(async () => { fireEvent.click(container.querySelector('button') as HTMLElement); });
    await act(async () => { fireEvent.click(screen.getByText(GO)); });
    expect(mockMnemo.openExternal).toHaveBeenCalledWith('https://pay.example/x');
  });
});

describe('sizing', () => {
  it('takes the size it is given, for a window rendered far away', async () => {
    // 10px inside a window at 25% zoom is two and a half pixels of screen.
    const { container } = await mount({ compact: true, fontPx: 18 });
    expect((container.querySelector('button') as HTMLElement).style.fontSize).toBe('18px');
  });

  it('keeps its own sizes when none is given', async () => {
    const { container } = await mount({ compact: true });
    expect((container.querySelector('button') as HTMLElement).style.fontSize).toBe('10px');
  });
});

describe('a license wall elsewhere asked for the purchase', () => {
  afterEach(() => { takeLicensePurchaseIntent(); });

  it('opens its confirmation once the offer is known', async () => {
    // The Hub's spent slot: the press lands on the purchase, not on a wallet to search.
    requestLicensePurchase();
    await mount();
    expect(screen.getByText(GO)).toBeTruthy();
  });

  it('opens it when already on screen', async () => {
    await mount();
    expect(screen.queryByText(GO)).toBeNull();
    await act(async () => { requestLicensePurchase(); });
    expect(screen.getByText(GO)).toBeTruthy();
  });

  it('stays a plain button without a request', async () => {
    await mount();
    expect(screen.queryByText(GO)).toBeNull();
  });

  it('leaves the request alone when told not to take it (the compact banner)', async () => {
    // The wallet opens its full view for this request; the full view's
    // button must still find it there.
    requestLicensePurchase();
    await mount({ takesIntent: false });
    expect(screen.queryByText(GO)).toBeNull();
    await act(async () => { requestLicensePurchase(); });
    expect(screen.queryByText(GO)).toBeNull();
    expect(takeLicensePurchaseIntent()).toBe(true);
  });
});

describe("the licence's bonus credit", () => {
  it('names it in the confirmation when the gate announces it', async () => {
    mockMnemo.credits.purchaseOptions.mockResolvedValue({
      success: true,
      data: { enabled: true, packs: [], license: { usdMicro: 70_000_000, url: 'https://pay.example/x', bonusCreditUsdMicro: 10_000_000 } },
    });
    const onOffer = vi.fn();
    const { container } = await mount({ onOffer });
    expect(onOffer).toHaveBeenLastCalledWith({ usdMicro: 70_000_000, bonusCreditUsdMicro: 10_000_000 });
    fireEvent.click(container.querySelector('button') as HTMLElement);
    expect(screen.getByText('$10 of cloud credit included, added at payment.')).toBeTruthy();
  });

  it('says nothing of a bonus the gate does not announce', async () => {
    const onOffer = vi.fn();
    const { container } = await mount({ onOffer });
    expect(onOffer).toHaveBeenLastCalledWith({ usdMicro: 70_000_000, bonusCreditUsdMicro: 0 });
    fireEvent.click(container.querySelector('button') as HTMLElement);
    expect(screen.queryByText(/cloud credit included/)).toBeNull();
  });
});

describe('drawn by a class', () => {
  it('drops the inline look and keeps the label and the confirmation', async () => {
    const { container } = await mount({ className: 'wpr-cta', presentation: 'sheet' });
    const button = container.querySelector('button') as HTMLElement;
    expect(button.className).toBe('wpr-cta');
    expect(button.getAttribute('style')).toBeNull();
    expect(button.textContent).toBe('Buy the license · $70');
    fireEvent.click(button);
    expect(screen.getByText(GO)).toBeTruthy();
  });
});
