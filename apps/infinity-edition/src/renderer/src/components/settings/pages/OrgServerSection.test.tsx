// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Organisation server (doc 271 §5): connect, see the account and its
 * spaces, search and ask, and every refusal said in words.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import OrgServerSection from './OrgServerSection';

const NOT_CONFIGURED = { state: 'not-configured', origin: null, tokenSet: false, account: null, spaces: [], checkedAt: null, error: null };
const CONNECTED = {
  state: 'connected', origin: 'https://mnemo.example.eu', tokenSet: true,
  account: { id: 'marie.durand', role: 'member', mayIngest: false },
  spaces: [
    { name: 'ORG:RH', id: 'rh', label: 'Ressources humaines', protection: 'NORMAL', chronicles: 18, writable: false },
    { name: 'ORG:DIRECTION', id: 'direction', label: 'Direction', protection: 'MAXIMUM', chronicles: 2, writable: false },
  ],
  checkedAt: 1, error: null,
};
const TOKEN = 'tok_SECRET_4242';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.orgServer as unknown as { status: Fn; connect: Fn; disconnect: Fn; query: Fn; ask: Fn };

beforeEach(() => {
  vi.clearAllMocks();
  api().status.mockResolvedValue({ success: true, data: NOT_CONFIGURED });
});

describe('OrgServerSection', () => {
  it('connects with address and token, then forgets the token and shows the account and spaces', async () => {
    api().connect.mockResolvedValue({ success: true, data: CONNECTED });
    render(<OrgServerSection />);
    const url = await screen.findByPlaceholderText('https://mnemo.example.eu');
    fireEvent.change(url, { target: { value: 'https://mnemo.example.eu' } });
    const token = screen.getByLabelText(/token|jeton/i) as HTMLInputElement;
    expect(token.type).toBe('password');
    fireEvent.change(token, { target: { value: TOKEN } });
    fireEvent.click(screen.getByRole('button', { name: /connect|brancher/i }));
    await waitFor(() => expect(api().connect).toHaveBeenCalledWith({ url: 'https://mnemo.example.eu', token: TOKEN }));
    expect(await screen.findByTestId('org-server-account')).toHaveTextContent('marie.durand');
    const spaces = screen.getByTestId('org-server-spaces');
    expect(spaces).toHaveTextContent('Ressources humaines');
    expect(spaces).toHaveTextContent('ORG:RH');
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it('a refusal is said in words, never as a raw code', async () => {
    api().connect.mockResolvedValue({ success: false, error: 'UNAUTHORIZED', message: 'a valid Bearer token is required', retryAfterSec: null });
    render(<OrgServerSection />);
    fireEvent.change(await screen.findByPlaceholderText('https://mnemo.example.eu'), { target: { value: 'https://s' } });
    fireEvent.change(screen.getByLabelText(/token|jeton/i), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: /connect|brancher/i }));
    const alert = await screen.findByTestId('org-server-error');
    expect(alert.textContent).not.toContain('UNAUTHORIZED');
    expect(alert.textContent?.length ?? 0).toBeGreaterThan(20);
  });

  it('searches and asks in a space, through main', async () => {
    api().status.mockResolvedValue({ success: true, data: CONNECTED });
    api().query.mockResolvedValue({ success: true, data: [{ vault: 'rh', file: 'conges.md', excerpt: 'Seize semaines.', score: 0.8 }] });
    api().ask.mockResolvedValue({ success: true, data: { answer: 'Le congé dure seize semaines.', model: 'qwen', vault: 'rh', sources: [] } });
    render(<OrgServerSection />);
    const box = await screen.findByPlaceholderText(/words|mots/i);
    fireEvent.change(box, { target: { value: 'congé parental' } });
    fireEvent.click(screen.getByRole('button', { name: /^(search|chercher)$/i }));
    expect(await screen.findByTestId('org-server-passages')).toHaveTextContent('conges.md');
    expect(api().query).toHaveBeenCalledWith({ space: 'ORG:RH', text: 'congé parental', limit: 8 });
    fireEvent.click(screen.getByRole('button', { name: /ask the server|demander au serveur/i }));
    expect(await screen.findByTestId('org-server-answer')).toHaveTextContent('Le congé dure seize semaines.');
  });

  it('a server with no engine says so on ask, not the generic refusal (doc 255 §5.10)', async () => {
    api().status.mockResolvedValue({ success: true, data: CONNECTED });
    api().ask.mockResolvedValue({ success: false, error: 'NO_MODEL', message: 'this server runs in retrieval only', retryAfterSec: null });
    render(<OrgServerSection />);
    fireEvent.change(await screen.findByPlaceholderText(/words|mots/i), { target: { value: 'congé parental' } });
    fireEvent.click(screen.getByRole('button', { name: /ask the server|demander au serveur/i }));
    const alert = await screen.findByTestId('org-server-error');
    expect(alert.textContent).toMatch(/no engine|pas de moteur/i);
    expect(alert.textContent).not.toContain('NO_MODEL');
  });

  it('a server it cannot reach says so, and still lists the last known spaces', async () => {
    api().status.mockResolvedValue({ success: true, data: { ...CONNECTED, state: 'unreachable', error: { code: 'UNREACHABLE', message: 'x', retryAfterSec: null } } });
    render(<OrgServerSection />);
    expect(await screen.findByTestId('org-server-state')).toBeInTheDocument();
    expect(screen.getByTestId('org-server-spaces')).toHaveTextContent('Direction');
  });

  it('a refused token brings the form back, so the new token can be pasted (cold review 2026-11-30)', async () => {
    api().status.mockResolvedValue({ success: true, data: { ...CONNECTED, state: 'refused', error: { code: 'UNAUTHORIZED', message: 'x', retryAfterSec: null } } });
    render(<OrgServerSection />);
    expect(await screen.findByTestId('org-server-state')).toBeInTheDocument();
    expect((screen.getByLabelText(/token|jeton/i) as HTMLInputElement).type).toBe('password');
  });

  it('a space no longer listed leaves the search box with the list', async () => {
    api().status.mockResolvedValue({ success: true, data: CONNECTED });
    api().status.mockResolvedValueOnce({ success: true, data: CONNECTED })
      .mockResolvedValueOnce({ success: true, data: { ...CONNECTED, spaces: [CONNECTED.spaces[1]] } });
    api().query.mockResolvedValue({ success: true, data: [] });
    render(<OrgServerSection />);
    fireEvent.click(await screen.findByRole('button', { name: /refresh|actualiser/i }));
    await waitFor(() => expect(screen.getByTestId('org-server-spaces').querySelectorAll('li')).toHaveLength(1));
    fireEvent.change(screen.getByPlaceholderText(/words|mots/i), { target: { value: 'budget' } });
    fireEvent.click(screen.getByRole('button', { name: /^(search|chercher)$/i }));
    await waitFor(() => expect(api().query).toHaveBeenCalledWith({ space: 'ORG:DIRECTION', text: 'budget', limit: 8 }));
  });
});

