// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Developer › Personal interface (open interface prep, lot 6): the
 * three states, the address sent as typed, main's refusal said in words.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CustomInterfaceSection from './CustomInterfaceSection';

type Api = Window['mnemo']['customInterface'];
const OFF: CustomInterfaceViewT = { enabled: false, url: '', changedAt: null, honoured: true, active: false };

function mockApi(over: Partial<Api> = {}): Api {
  const api: Api = {
    get: vi.fn(async () => ({ success: true, data: OFF })),
    set: vi.fn(async ({ enabled, url }: { enabled: boolean; url?: string }) => ({
      success: true, data: { ...OFF, enabled, url: url ? 'http://localhost:4000/' : '' },
    })),
    ...over,
  } as Api;
  (window.mnemo as unknown as { customInterface: Api }).customInterface = api;
  return api;
}

beforeEach(() => { vi.restoreAllMocks(); });

describe('CustomInterfaceSection', () => {
  it('shows the setting off, then turns it on with the typed address', async () => {
    const api = mockApi();
    render(<CustomInterfaceSection />);
    expect(await screen.findByTestId('custom-interface-status')).toHaveTextContent('Off: the app loads its own interface.');

    fireEvent.change(screen.getByTestId('custom-interface-url'), { target: { value: 'http://localhost:4000' } });
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith({ enabled: true, url: 'http://localhost:4000' }));
    expect(await screen.findByText('On at the next launch, after confirmation.')).toBeInTheDocument();
    expect((screen.getByTestId('custom-interface-url') as HTMLInputElement).value).toBe('http://localhost:4000/');
  });

  it('turning off sends no address, so a bad draft in the field cannot block it', async () => {
    const api = mockApi({ get: vi.fn(async () => ({ success: true, data: { ...OFF, enabled: true, url: 'http://localhost:4000/' } })) as never });
    render(<CustomInterfaceSection />);
    fireEvent.change(await screen.findByTestId('custom-interface-url'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith({ enabled: false }));
  });

  it('switched on with an empty field: asks for the address, sends nothing, and typing clears it', async () => {
    const api = mockApi();
    render(<CustomInterfaceSection />);
    fireEvent.click(await screen.findByRole('switch'));
    expect(await screen.findByTestId('custom-interface-error')).toHaveTextContent('Enter the address first, for example http://localhost:5173.');
    expect(api.set).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('custom-interface-url'), { target: { value: 'http://localhost:4000' } });
    expect(screen.queryByTestId('custom-interface-error')).toBeNull();
  });

  it('says main\'s refusal in words, not as a code', async () => {
    mockApi({ set: vi.fn(async () => ({ success: false, error: 'NOT_LOCALHOST' })) as never });
    render(<CustomInterfaceSection />);
    fireEvent.change(await screen.findByTestId('custom-interface-url'), { target: { value: 'https://example.com' } });
    fireEvent.click(screen.getByTestId('custom-interface-save'));
    expect(await screen.findByTestId('custom-interface-error')).toHaveTextContent('Only an http://localhost: address is accepted.');
  });

  it('says an unreadable setting instead of showing it off', async () => {
    mockApi({ get: vi.fn(async () => ({ success: false, error: 'EACCES' })) as never });
    render(<CustomInterfaceSection />);
    expect(await screen.findByTestId('custom-interface-load-error')).toHaveTextContent('EACCES');
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('tells a dev build that the setting waits for the installed app', async () => {
    mockApi({ get: vi.fn(async () => ({ success: true, data: { ...OFF, honoured: false } })) as never });
    render(<CustomInterfaceSection />);
    expect(await screen.findByTestId('custom-interface-status')).toHaveTextContent('Development build');
  });

  it('says when the personal interface is the one loaded', async () => {
    mockApi({ get: vi.fn(async () => ({ success: true, data: { ...OFF, enabled: true, url: 'http://localhost:4000/', active: true } })) as never });
    render(<CustomInterfaceSection />);
    expect(await screen.findByTestId('custom-interface-status')).toHaveTextContent('Loaded right now.');
  });

  it('saving an address turns the setting on, shows Saved, and offers a Restart button', async () => {
    const api = mockApi();
    const restart = vi.fn(async () => ({ success: true }));
    (window.mnemo as unknown as { system: { restart: typeof restart } }).system = { restart };
    render(<CustomInterfaceSection />);
    fireEvent.change(await screen.findByTestId('custom-interface-url'), { target: { value: 'http://localhost:5179' } });
    fireEvent.click(screen.getByTestId('custom-interface-save'));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith({ enabled: true, url: 'http://localhost:5179' }));
    expect(await screen.findByTestId('custom-interface-saved')).toHaveTextContent('Saved.');
    fireEvent.click(screen.getByTestId('custom-interface-restart'));
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
  });
});
