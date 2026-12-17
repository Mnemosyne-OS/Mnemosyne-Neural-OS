// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatCreditDoors.test.tsx — the three ways on under a credit refusal each lead
 * where they say, and the local door names only what was measured.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { ChatCreditDoors } from './ChatCreditDoors';
import { OPEN_SETTINGS_EVENT, consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { CREDIT_PURCHASE_EVENT, takeCreditPurchaseIntent } from '../../../lib/creditPurchaseIntent';
import { adviseLocalChatModel } from './localModelAdvice';
import { LLM_LOCAL_OPTIONS } from '../../settings/api/models.catalog';

// llama-server's verdict is its own hook's business (tested there): pinned to
// « does not run » so the expected model below is computed on the same rows.
vi.mock('../../settings/api/useLocalServerRuns', () => ({ useLocalServerRuns: () => false }));
vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k),
    tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {},
  }),
}));

const model = () => window.mnemo.model as unknown as {
  getSystemRam: ReturnType<typeof vi.fn>;
  getGpu: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  consumeSettingsDeepLink();
  takeCreditPurchaseIntent();
  model().getSystemRam.mockResolvedValue({ totalGb: 32, freeGb: 20 });
  model().getGpu.mockResolvedValue({ available: true, backend: 'cuda', name: 'RTX', vramMb: 6144 });
});
afterEach(() => { cleanup(); });

describe('buying, right under the refusal', () => {
  const credits = () => window.mnemo.credits as unknown as {
    purchaseOptions: ReturnType<typeof vi.fn>;
    status: ReturnType<typeof vi.fn>;
  };
  const openExternal = () => window.mnemo.openExternal as unknown as ReturnType<typeof vi.fn>;
  const PACKS = [
    { id: 'p5', usdMicro: 5_000_000, url: 'https://checkout.example/p5' },
    { id: 'p20', usdMicro: 20_000_000, url: 'https://checkout.example/p20' },
  ];

  beforeEach(() => {
    openExternal().mockClear();
    credits().purchaseOptions.mockResolvedValue({ success: true, data: { enabled: true, packs: PACKS, license: null } });
  });
  afterEach(() => {
    credits().purchaseOptions.mockResolvedValue({ success: true, data: { enabled: false, packs: [], license: null } });
  });

  it('the packs on sale are shown, and a press asks before any browser opens', async () => {
    render(<ChatCreditDoors />);
    fireEvent.click(await screen.findByRole('button', { name: '$20' }));
    expect(openExternal(), 'a pack opened the browser without its confirmation').not.toHaveBeenCalled();
    expect(screen.getByText('wallet.addCredit.confirm.browser')).toBeInTheDocument();

    fireEvent.click(screen.getByText('wallet.addCredit.confirm.go'));
    expect(openExternal()).toHaveBeenCalledWith('https://checkout.example/p20');
    // Main is told a person is buying, so the balance is re-read on their return.
    expect(credits().status).toHaveBeenCalledWith({ fresh: true });
  });

  it('cancel opens nothing and brings the packs back', async () => {
    render(<ChatCreditDoors />);
    fireEvent.click(await screen.findByRole('button', { name: '$5' }));
    fireEvent.click(screen.getByText('wallet.addCredit.confirm.cancel'));
    expect(openExternal()).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '$5' })).toBeInTheDocument();
  });

  it('packs unreadable: the door to the wallet instead, never an empty box', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    credits().purchaseOptions.mockRejectedValue(new Error('gate down'));
    render(<ChatCreditDoors />);
    await waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('packs unreadable'), expect.anything()));
    expect(screen.queryByTestId('chat-credit-packs')).toBeNull();
    expect(screen.getByText('chat.creditDoors.buy')).toBeInTheDocument();
    warn.mockRestore();
  });
});

describe('the three doors', () => {
  it('Buy fronts the wallet with its « Add credit » sheet asked for', () => {
    const wallet = vi.fn();
    const sheet = vi.fn();
    window.addEventListener('mnemo:open-wallet', wallet);
    window.addEventListener(CREDIT_PURCHASE_EVENT, sheet);
    render(<ChatCreditDoors />);
    fireEvent.click(screen.getByText('chat.creditDoors.buy'));
    expect(wallet).toHaveBeenCalledTimes(1);
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(takeCreditPurchaseIntent()).toBe(true);
    window.removeEventListener('mnemo:open-wallet', wallet);
    window.removeEventListener(CREDIT_PURCHASE_EVENT, sheet);
  });

  it('Own key opens Settings › Intelligence › Keys', () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    render(<ChatCreditDoors />);
    fireEvent.click(screen.getByText('chat.gate.doorKeys'));
    expect(opened).toHaveBeenCalled();
    expect(peekSettingsDeepLink()).toEqual({ page: 'api', tab: 'keys' });
    window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
  });

  it('Local model opens Settings › Model with the model THIS machine can hold selected', async () => {
    render(<ChatCreditDoors />);
    const expected = adviseLocalChatModel(LLM_LOCAL_OPTIONS, 20, { backend: 'cuda', vramGb: 6 }, false);
    expect(expected?.model).toBeTruthy();
    // The hint names it, with the card it was measured against.
    await screen.findByText(new RegExp(`chat\\.creditDoors\\.localCard.*${expected!.model!.label.replace(/[()]/g, '\\$&')}.*6\\.0 GB`));
    fireEvent.click(screen.getByText('chat.gate.doorLocal'));
    expect(peekSettingsDeepLink()).toEqual({ page: 'api', tab: 'model', localModel: expected!.model!.id });
  });

  it('the card read changes the model named', async () => {
    model().getGpu.mockResolvedValue({ available: false, backend: 'cpu' });
    render(<ChatCreditDoors />);
    const onCpu = adviseLocalChatModel(LLM_LOCAL_OPTIONS, 20, { backend: 'cpu' }, false);
    const onCard = adviseLocalChatModel(LLM_LOCAL_OPTIONS, 20, { backend: 'cuda', vramGb: 6 }, false);
    expect(onCpu?.model?.id).not.toBe(onCard?.model?.id);
    await screen.findByText(/chat\.creditDoors\.localCpu/);
    fireEvent.click(screen.getByText('chat.gate.doorLocal'));
    expect(peekSettingsDeepLink()).toEqual({ page: 'api', tab: 'model', localModel: onCpu!.model!.id });
  });

  it('memory unread: no model named, and the link carries none', async () => {
    model().getSystemRam.mockRejectedValue(new Error('probe down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<ChatCreditDoors />);
    // The failed probe was read (and said), not merely still pending.
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.getByText('chat.gate.doorLocalHint')).toBeInTheDocument();
    fireEvent.click(screen.getByText('chat.gate.doorLocal'));
    expect(peekSettingsDeepLink()).toEqual({ page: 'api', tab: 'model' });
    warn.mockRestore();
  });
});
