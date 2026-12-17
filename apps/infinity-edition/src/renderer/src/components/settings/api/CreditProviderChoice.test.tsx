// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreditProviderChoice } from './CreditProviderChoice';
import { CreditPriceTable } from './CreditPriceTable';

const credits = () => window.mnemo.credits as unknown as {
  prices: ReturnType<typeof vi.fn>;
  doorsGet: ReturnType<typeof vi.fn>;
  doorsSet: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  credits().doorsSet.mockClear();
  credits().doorsGet.mockResolvedValue({ success: true, data: { accepted: null } });
});

describe('CreditPriceTable', () => {
  it('shows the gate prices per million tokens, per provider', async () => {
    render(<CreditPriceTable />);
    expect(await screen.findByText('$0.405')).toBeTruthy();
    expect(screen.getByText('$1.62')).toBeTruthy();
    expect(screen.getByText('deepseek-flash')).toBeTruthy();
  });

  it('a gate that cannot be read shows no figure at all', async () => {
    credits().prices.mockResolvedValueOnce({ success: false, error: 'PRICES_HTTP_500' });
    render(<CreditPriceTable />);
    await screen.findByRole('button');
    expect(screen.queryByText(/\$\d/)).toBeNull();
  });
});

describe('CreditPriceTable, compact (the buy screen)', () => {
  const googleOpen = {
    success: true,
    data: {
      asOf: '2026-11-27T00:00:00.000Z', currency: 'USD', markup: 1.2, images: [], imagesAvailable: true,
      providers: [
        { door: 'google', company: 'Google', country: 'United States', open: true, usedByDefault: true, textOnly: false,
          models: [
            { model: 'gemini-3.5-flash', inputPerMTokUsd: 2.025, outputPerMTokUsd: 12.15 },
            { model: 'gemini-3.1-flash-lite', inputPerMTokUsd: 0.3375, outputPerMTokUsd: 2.025 },
          ] },
        { door: 'minimax', company: 'MiniMax', country: 'China', open: false, usedByDefault: false, textOnly: true,
          models: [{ model: 'MiniMax-M3.1-Flash', inputPerMTokUsd: 0.2025, outputPerMTokUsd: 0.81 }] },
      ],
    },
  };

  it('lists open providers only', async () => {
    credits().prices.mockResolvedValueOnce(googleOpen);
    render(<CreditPriceTable compact />);
    await screen.findByText('$12.15');
    expect(screen.queryByText('$0.81')).toBeNull();
  });

  it('a provider with two models names each row, so two prices are never two identical lines', async () => {
    credits().prices.mockResolvedValueOnce(googleOpen);
    render(<CreditPriceTable compact />);
    expect(await screen.findByText('gemini-3.5-flash')).toBeTruthy();
    expect(screen.getByText('gemini-3.1-flash-lite')).toBeTruthy();
  });
});

describe('CreditProviderChoice', () => {
  it('a save the disk refused says it failed, never "saved"', async () => {
    credits().doorsSet.mockResolvedValueOnce({ success: false, error: 'DOORS_NOT_SAVED' });
    credits().prices.mockResolvedValueOnce({
      success: true,
      data: {
        asOf: '2026-11-27T00:00:00.000Z', currency: 'USD', markup: 1.2, images: [], imagesAvailable: false,
        providers: [
          { door: 'deepseek', company: 'DeepSeek', country: 'China', open: true, usedByDefault: true, textOnly: true, models: [{ model: 'deepseek-flash', inputPerMTokUsd: 0.405, outputPerMTokUsd: 1.62 }] },
          { door: 'minimax', company: 'MiniMax', country: 'China', open: true, usedByDefault: false, textOnly: true, models: [{ model: 'MiniMax-M3.1-Flash', inputPerMTokUsd: 0.2025, outputPerMTokUsd: 0.81 }] },
        ],
      },
    });
    render(<CreditProviderChoice />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'MiniMax' }));
    expect(await screen.findByText('The choice could not be saved.')).toBeTruthy();
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('"back to the recommended providers" forgets the choice (null), never saves an empty list', async () => {
    credits().doorsGet.mockResolvedValueOnce({ success: true, data: { accepted: ['google', 'deepseek'] } });
    render(<CreditProviderChoice />);
    fireEvent.click(await screen.findByText('Use the recommended providers'));
    await waitFor(() => expect(credits().doorsSet).toHaveBeenCalledWith(null));
  });

  it('never chose: DeepSeek is ticked because the gate uses it by default, and nothing was saved', async () => {
    render(<CreditProviderChoice />);
    const box = await screen.findByRole('checkbox', { name: 'DeepSeek' }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(credits().doorsSet).not.toHaveBeenCalled();
  });

  it('unticking the only open provider asks first, and saves only on confirmation', async () => {
    render(<CreditProviderChoice />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'DeepSeek' }));
    const alert = await screen.findByRole('alert');
    expect(credits().doorsSet).not.toHaveBeenCalled();
    fireEvent.click(alert.querySelectorAll('button')[0]!);
    await waitFor(() => expect(credits().doorsSet).toHaveBeenCalledWith(['google']));
  });
});
