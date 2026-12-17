// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WalletFar.test.tsx — what the distant wallet may and may not say.
 *
 * The design decision under test: the WINDOW frame goes and the figures keep
 * theirs. A readout with no surface at all is text lying on the plane, illegible
 * the moment a sticker passes under it; a window drawn around it is a box around
 * a box. Both halves have to hold at once.
 *
 * And the licence line, which is two different sentences wearing one control:
 * licensed is a quiet status, unlicensed is information the human needs.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { requestCreditPurchase, takeCreditPurchaseIntent, CREDIT_INTENT_TTL_MS } from '../../../lib/creditPurchaseIntent';
import WalletFar from './WalletFar';
import type { Figure } from './walletFarFigures';

const t = (k: string) => k;
const value = (usdMicro: number): Figure => ({ kind: 'value', usdMicro });

function mount(over: Partial<React.ComponentProps<typeof WalletFar>> = {}) {
  return render(
    <WalletFar
      remaining={value(24_710_000)}
      lastCall={value(4_200)}
      today={value(6_000)}
      grantedUsdMicro={30_000_000}
      license="active"
      t={t}
      {...over}
    />,
  );
}

const root = () => screen.getByTestId('wallet-far');
/** The figure surfaces — the frame that survived, one per group. */
const cards = (c: HTMLElement) => c.querySelectorAll('section');

afterEach(cleanup);

describe('the frame', () => {
  it('is gone from the window itself', async () => {
    // The shell already dropped its own (bareFarView); this must not put a
    // second surface straight back underneath.
    mount();
    expect(root().style.background).toBe('transparent');
  });

  it('is on each figure instead, one card per group', async () => {
    // Two, not three: the remaining credit is the focal point, and the two
    // costs are one group because they are the same level. A third card would
    // claim a third focal point.
    const { container } = mount();
    expect(cards(container)).toHaveLength(2);
    for (const card of cards(container)) {
      expect((card as HTMLElement).style.background).toBe('var(--bg-panel)');
      expect((card as HTMLElement).style.border).toContain('1px solid');
    }
  });

  it('separates the groups by more than it separates their rows', async () => {
    // The gap ratio is what makes the grouping legible without drawing lines
    // between the cards. Inside a card, half. Between cards, double.
    const { container } = mount();
    const gapBetween = parseFloat(root().style.gap);
    const gapInside = parseFloat((cards(container)[0] as HTMLElement).style.gap);
    expect(gapBetween).toBeGreaterThanOrEqual(gapInside * 2);
    // And both stay on the 8pt grid.
    expect(gapBetween % 8).toBe(0);
  });
});

describe('the licence line', () => {
  it('stays quiet when the licence is good', async () => {
    // A licence that works is not news: a dot and a word, no border, no fill.
    mount({ license: 'active' });
    const chip = screen.getByText('wallet.licenseLifetime').parentElement as HTMLElement;
    expect(chip.style.background).toBe('transparent');
    expect(chip.style.border).toContain('transparent');
  });

  it('names the state of the APP, not the state of the paperwork', async () => {
    // "No licence" is a fact about paperwork; "degraded mode" is a fact about
    // your app, and only the second makes anyone ask what they are missing.
    // It is allowed only because it is true: customFaces, hub.launch and
    // hub.install refuse without one.
    mount({ license: 'inactive' });
    const chip = screen.getByText('wallet.far.degraded').parentElement as HTMLElement;
    expect(chip.style.background).toBe('var(--accent-warning-bg)');
    expect(chip.style.border).toContain('var(--accent-warning-border)');
  });

  it('says what is off, and that the rest works', async () => {
    // A scare that overstated itself would be a pressure tactic, and it would
    // be found out the first time someone checked.
    mount({ license: 'inactive' });
    const chip = screen.getByText('wallet.far.degraded').parentElement as HTMLElement;
    expect(chip.title).toBe('wallet.far.degradedWhat');
  });

  it('carries no scare tooltip when the licence is good', async () => {
    mount({ license: 'active' });
    const chip = screen.getByText('wallet.licenseLifetime').parentElement as HTMLElement;
    expect(chip.title).toBe('');
  });

  it('says checking while it is checking, and claims neither verdict', async () => {
    mount({ license: 'checking' });
    expect(screen.getByText('wallet.licenseChecking')).toBeTruthy();
    expect(screen.queryByText('wallet.far.degraded')).toBeNull();
    expect(screen.queryByText('wallet.licenseLifetime')).toBeNull();
  });
});

describe('the credit bar', () => {
  it('is absent without a grant to measure against', async () => {
    // An empty gauge reads as "spent", which is the opposite of "does not
    // apply to you".
    const { container } = mount({ remaining: { kind: 'absent' }, grantedUsdMicro: null });
    expect(container.querySelectorAll('div[style*="border-radius: 999px"]')).toHaveLength(0);
  });

  it('is drawn when there is one', async () => {
    const { container } = mount();
    expect(container.querySelectorAll('div[style*="border-radius: 999px"]').length).toBeGreaterThan(0);
  });
});

describe('the figures', () => {
  it('renders an unknown as nothing, never as zero', async () => {
    mount({ lastCall: { kind: 'unknown' }, today: { kind: 'absent' } });
    expect(screen.getAllByText('—').length).toBe(2);
    expect(screen.queryByText('$0.00')).toBeNull();
  });

  it('never fades text with opacity, which would drop its contrast', async () => {
    // The tokens already carry an alpha; multiplying it is how a muted grey
    // ends up under the floor.
    const { container } = mount({ lastCall: { kind: 'unknown' } });
    for (const el of container.querySelectorAll<HTMLElement>('*')) {
      expect(el.style.opacity, el.textContent ?? '').toBe('');
    }
  });
});

describe('the way out', () => {
  const topUp = () => screen.getByLabelText('wallet.far.addCredit');

  it('offers to add credit', async () => {
    // A window that reports a balance and offers no way to change it is a
    // read-only complaint.
    mount();
    expect(topUp().textContent).toBe('+$');
  });

  it('keeps that offer quiet: a note stuck on the balance, not a call to action', async () => {
    // Topping up is something you do when you decide to. The only control here
    // allowed to nag is the licence.
    mount();
    const btn = topUp();
    expect(btn.style.position).toBe('absolute');
    expect(btn.style.transform).toContain('rotate');
    // Small: well under the figure it sits on.
    const figure = parseFloat(screen.getByText('$24.71').style.fontSize);
    expect(parseFloat(btn.style.fontSize)).toBeLessThan(figure / 2);
  });

  it('scales its controls with everything else', async () => {
    // A 10px control inside a window rendered at 25% zoom is two and a half
    // pixels of screen, which is a button nobody can aim at.
    mount();
    expect(parseFloat(topUp().style.fontSize)).toBeGreaterThan(9);
  });

  it('does not offer a licence to someone who already has one', async () => {
    const { container } = mount({ license: 'active' });
    expect(container.textContent).not.toContain('wallet.buyLicense');
  });
});

describe('the costs card', () => {
  const journal = {
    success: true,
    data: {
      entries: [
        { ts: 2_000, provider: 'p', model: 'model-b', route: 'sponsored', ms: 1, ok: true, costUsd: null, billedUsdMicro: 20_000 },
        { ts: 1_000, provider: 'p', model: 'model-a', route: 'selfhosted', ms: 1, ok: true, costUsd: null },
      ],
      summary: { calls: 2, tokensIn: 0, tokensOut: 0, knownCostUsd: 0, unpricedCalls: 1 },
      sponsoredToday: { spentUsdMicro: 20_000, pricedCalls: 1, sponsoredCalls: 1 },
      rates: {},
    },
  };


  it('opens every call, over the app and not inside the far window', async () => {
    vi.mocked(window.mnemo.model.getCallLog).mockResolvedValueOnce(journal as never);
    const { container } = mount();
    fireEvent.click(screen.getByTestId('wallet-far-costs'));
    const sheet = await screen.findByTestId('call-history-sheet');
    expect(container.contains(sheet)).toBe(false);
    await waitFor(() => expect(screen.getByText('model-a')).toBeTruthy());
    expect(screen.getByText('model-b')).toBeTruthy();
    // The self-hosted call has no price: a dashed marker, never a zero bar.
    expect(screen.getAllByTestId('bar-unknown')).toHaveLength(1);
    expect(screen.getAllByTestId('bar')).toHaveLength(1);
  });

  it('opens from the keyboard too', async () => {
    vi.mocked(window.mnemo.model.getCallLog).mockResolvedValueOnce(journal as never);
    mount();
    fireEvent.keyDown(screen.getByTestId('wallet-far-costs'), { key: 'Enter' });
    expect(await screen.findByTestId('call-history-sheet')).toBeTruthy();
  });

  it('says the journal could not be read, never an empty list', async () => {
    vi.mocked(window.mnemo.model.getCallLog).mockResolvedValueOnce({ success: false, error: 'EACCES' } as never);
    mount();
    fireEvent.click(screen.getByTestId('wallet-far-costs'));
    await waitFor(() => expect(screen.getByTestId('call-history-sheet').textContent).toContain('EACCES'));
    expect(screen.queryByTestId('call-history-chart')).toBeNull();
  });

  it('closes on Escape', async () => {
    vi.mocked(window.mnemo.model.getCallLog).mockResolvedValueOnce(journal as never);
    mount();
    fireEvent.click(screen.getByTestId('wallet-far-costs'));
    await screen.findByTestId('call-history-sheet');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('call-history-sheet')).toBeNull());
  });
});


describe('a purchase asked from elsewhere (the chat after a credit refusal)', () => {
  it('opens the « Add credit » sheet at mount, once', async () => {
    requestCreditPurchase();
    mount();
    expect(await screen.findByRole('dialog', { name: 'wallet.addCredit.title' })).toBeInTheDocument();
    expect(takeCreditPurchaseIntent(), 'the press was not consumed').toBe(false);
  });

  it('opens it while already on screen', async () => {
    mount();
    expect(screen.queryByRole('dialog', { name: 'wallet.addCredit.title' })).toBeNull();
    act(() => { requestCreditPurchase(); });
    expect(await screen.findByRole('dialog', { name: 'wallet.addCredit.title' })).toBeInTheDocument();
  });

  it('a press nobody took in time opens nothing later', () => {
    requestCreditPurchase(Date.now() - CREDIT_INTENT_TTL_MS - 1);
    mount();
    expect(screen.queryByRole('dialog', { name: 'wallet.addCredit.title' })).toBeNull();
  });
});
