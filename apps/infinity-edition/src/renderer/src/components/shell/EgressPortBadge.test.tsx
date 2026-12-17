// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The title-bar pill of the diagnostic port (doc 284 lot 5): visible exactly
 * while the port is open, following main's pushes, and one click closes it.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import EgressPortBadge from './EgressPortBadge';

type Egress = Window['mnemo']['egress'];
type State = { enabled: boolean; changedAt: string | null };

function mockEgress(initial: boolean) {
  let push: ((s: State) => void) | null = null;
  const egress = {
    portStatus: vi.fn(async () => ({ success: true, data: { enabled: initial, changedAt: null } })),
    portSet: vi.fn(async ({ enabled }: { enabled: boolean }) => ({ success: true, data: { enabled, changedAt: null } })),
    onPortChanged: vi.fn((cb: (s: State) => void) => { push = cb; return () => { push = null; }; }),
  };
  (window.mnemo as unknown as { egress: Egress }).egress = egress as unknown as Egress;
  return { egress, push: (s: State) => push?.(s), subscribed: () => push !== null };
}

describe('EgressPortBadge', () => {
  it('draws nothing while the port is closed', async () => {
    const m = mockEgress(false);
    render(<EgressPortBadge />);
    await waitFor(() => expect(m.egress.portStatus).toHaveBeenCalled());
    expect(screen.queryByTestId('egress-port-badge')).toBeNull();
  });

  it('appears when main says the port opened, and closes it in one click', async () => {
    const m = mockEgress(false);
    render(<EgressPortBadge />);
    await waitFor(() => expect(m.subscribed()).toBe(true));
    act(() => m.push({ enabled: true, changedAt: null }));
    const pill = await screen.findByTestId('egress-port-badge');
    expect(pill).toHaveTextContent('Diagnostic port open');

    fireEvent.click(pill);
    await waitFor(() => expect(m.egress.portSet).toHaveBeenCalledWith({ enabled: false }));
    await waitFor(() => expect(screen.queryByTestId('egress-port-badge')).toBeNull());
  });

  it('keeps only the icon in compact mode, the sentence in the tooltip', async () => {
    mockEgress(true);
    render(<EgressPortBadge compact />);
    const pill = await screen.findByTestId('egress-port-badge');
    expect(pill.textContent).toBe('');
    expect(pill.getAttribute('title')).toBe('Agents can read the network journal. Click to close the port.');
  });

  it('says an unreadable switch with a quiet icon, never by vanishing (the port may be open)', async () => {
    const m = mockEgress(false);
    m.egress.portStatus.mockImplementation(async () => ({ success: false, error: 'EACCES' }) as never);
    render(<EgressPortBadge />);
    const icon = await screen.findByTestId('egress-port-badge-error');
    expect(icon.getAttribute('title')).toBe('The setting could not be read or changed: EACCES');
    expect(screen.queryByTestId('egress-port-badge')).toBeNull();
  });

  it('unsubscribes on unmount', async () => {
    const m = mockEgress(false);
    const { unmount } = render(<EgressPortBadge />);
    await waitFor(() => expect(m.subscribed()).toBe(true));
    unmount();
    expect(m.subscribed()).toBe(false);
  });
});
