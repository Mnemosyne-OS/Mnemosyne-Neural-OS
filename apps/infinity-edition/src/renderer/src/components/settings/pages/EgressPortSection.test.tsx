// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The diagnostic port's switch in Settings (doc 284 lot 5): closed by default,
 * an unreadable switch is said, never shown as « closed ».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import EgressPortSection from './EgressPortSection';

type Egress = Window['mnemo']['egress'];

function mockEgress(over: Partial<Egress> = {}): Egress {
  const egress: Egress = {
    portStatus: vi.fn(async () => ({ success: true, data: { enabled: false, changedAt: null } })),
    portSet: vi.fn(async ({ enabled }: { enabled: boolean }) => ({ success: true, data: { enabled, changedAt: '2026-12-04T10:00:00.000Z' } })),
    onPortChanged: vi.fn(() => () => {}),
    ...over,
  } as Egress;
  (window.mnemo as unknown as { egress: Egress }).egress = egress;
  return egress;
}

beforeEach(() => { vi.restoreAllMocks(); });

describe('EgressPortSection', () => {
  it('shows the port closed, and opens it on the switch', async () => {
    const egress = mockEgress();
    render(<EgressPortSection />);
    const sw = await screen.findByTestId('egress-port-switch');
    expect((sw as HTMLInputElement).checked).toBe(false);
    expect(screen.getByTestId('egress-port-state').textContent).toBe('Closed');

    fireEvent.click(sw);
    await waitFor(() => expect(egress.portSet).toHaveBeenCalledWith({ enabled: true }));
    await waitFor(() => expect((screen.getByTestId('egress-port-switch') as HTMLInputElement).checked).toBe(true));
  });

  it('says an unreadable switch instead of showing it closed', async () => {
    mockEgress({ portStatus: vi.fn(async () => ({ success: false, error: 'EACCES' })) as never });
    render(<EgressPortSection />);
    expect(await screen.findByTestId('egress-port-error')).toHaveTextContent('EACCES');
    expect(screen.queryByTestId('egress-port-switch')).toBeNull();
  });

  it('says a refused change and keeps the switch as it was', async () => {
    mockEgress({ portSet: vi.fn(async () => ({ success: false, error: 'NOT_A_SHELL_FRAME' })) as never });
    render(<EgressPortSection />);
    fireEvent.click(await screen.findByTestId('egress-port-switch'));
    expect(await screen.findByTestId('egress-port-error')).toHaveTextContent('NOT_A_SHELL_FRAME');
    expect((screen.getByTestId('egress-port-switch') as HTMLInputElement).checked).toBe(false);
  });
});
