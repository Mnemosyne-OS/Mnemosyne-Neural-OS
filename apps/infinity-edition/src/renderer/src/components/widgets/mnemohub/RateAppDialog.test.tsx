// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RateAppDialog } from './RateAppDialog';

const APP = { id: '@mnemosyne-plugins/mnemo-reader', displayName: 'MnemoReader' };

beforeEach(() => {
  vi.mocked(window.mnemo.feedback.appReviews).mockResolvedValue({ success: true, data: { reviews: [] } });
  vi.mocked(window.mnemo.feedback.rateApp).mockResolvedValue({
    success: true,
    data: { created: true, vote: { stars: 4, updatedAt: '2026-10-03T10:00:00.000Z' }, rating: { avg: 5, count: 1 }, reviewBlocked: false },
  });
});

describe('RateAppDialog', () => {
  it('keeps Send disabled until a star is chosen', async () => {
    render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getAllByRole('radio')[3]!);
    expect(send).not.toBeDisabled();
  });

  it('sends the chosen stars and text for this app, then tells the store', async () => {
    const onRated = vi.fn();
    render(<RateAppDialog app={APP} onClose={() => {}} onRated={onRated} />);
    fireEvent.click(screen.getAllByRole('radio')[3]!);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  Great  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(onRated).toHaveBeenCalledWith({ avg: 5, count: 1 }));
    expect(window.mnemo.feedback.rateApp).toHaveBeenCalledWith({ app: APP.id, stars: 4, text: 'Great' });
    expect(screen.getByRole('status').textContent).toBe('Thank you. Your rating is saved.');
  });

  it('names a refusal and does not tell the store anything changed', async () => {
    vi.mocked(window.mnemo.feedback.rateApp).mockResolvedValue({ success: false, error: 'WALLET_LOCKED' });
    const onRated = vi.fn();
    render(<RateAppDialog app={APP} onClose={() => {}} onRated={onRated} />);
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The wallet of this install is unavailable');
    expect(alert.textContent).toContain('WALLET_LOCKED');
    expect(onRated).not.toHaveBeenCalled();
  });

  it('says reviews are unavailable when the gate fails, never "no review yet"', async () => {
    vi.mocked(window.mnemo.feedback.appReviews).mockResolvedValue({ success: false, error: 'REVIEWS_FAILED_502' });
    render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    expect(await screen.findByText(/Reviews are unavailable right now/)).toBeTruthy();
    expect(screen.queryByText('Nobody has written a review yet.')).toBeNull();
  });

  it('renders a review as text, never as markup', async () => {
    vi.mocked(window.mnemo.feedback.appReviews).mockResolvedValue({
      success: true,
      data: { reviews: [{ id: 'r1', author: '0xaaaa…aaaa', stars: 5, text: '<img src=x onerror=alert(1)>', updatedAt: '2026-10-01T00:00:00Z' }] },
    });
    const { container } = render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('says the review is public before anything is sent', () => {
    render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    expect(screen.getByText(/Your review is public/)).toBeTruthy();
  });

  it('says a missing route is a server that does not answer yet, never a refusal', async () => {
    vi.mocked(window.mnemo.feedback.rateApp).mockResolvedValue({ success: false, error: 'RATE_FAILED_404' });
    render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    fireEvent.click(screen.getAllByRole('radio')[2]!);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('does not answer this request yet');
    expect(alert.textContent).not.toContain('refused');
  });

  it('says a full review index is full, not "try again in a minute"', async () => {
    vi.mocked(window.mnemo.feedback.rateApp).mockResolvedValue({ success: false, error: 'index_full' });
    render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    fireEvent.click(screen.getAllByRole('radio')[2]!);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('maximum number of written reviews');
  });

  it('shows the review just sent on top of the list', async () => {
    vi.mocked(window.mnemo.feedback.rateApp).mockResolvedValue({
      success: true,
      data: { created: true, vote: { stars: 4, text: 'Mine', updatedAt: 't' }, rating: { avg: 4, count: 1 }, reviewBlocked: false },
    });
    const { container } = render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    fireEvent.click(screen.getAllByRole('radio')[3]!);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(container.querySelector('[data-own-review]')?.textContent).toContain('Mine'));
    expect(screen.queryByText('Nobody has written a review yet.')).toBeNull();
  });

  it('closes on Escape, but not while a vote is in flight', async () => {
    let finish: (v: unknown) => void = () => {};
    vi.mocked(window.mnemo.feedback.rateApp).mockReturnValue(new Promise((r) => { finish = r; }) as never);
    const onClose = vi.fn();
    render(<RateAppDialog app={APP} onClose={onClose} onRated={() => {}} />);
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    finish({ success: true, data: { created: true, vote: { stars: 2, updatedAt: 't' }, rating: null, reviewBlocked: false } });
    await screen.findByRole('status');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says when the text was dropped because this wallet was moderated', async () => {
    vi.mocked(window.mnemo.feedback.rateApp).mockResolvedValue({
      success: true,
      data: { created: false, vote: { stars: 2, updatedAt: 't' }, rating: { avg: 2, count: 1 }, reviewBlocked: true },
    });
    const { container } = render(<RateAppDialog app={APP} onClose={() => {}} onRated={() => {}} />);
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'again' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('removed by moderation');
    expect(container.querySelector('[data-own-review]')).toBeNull();
  });
});
