// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MachinesSection from './MachinesSection';
import { machineErrorKey, spacedCode, SECOND_PASS_CODES } from './machinesModel';
import en from '../../../../i18n/locales/en.json';

const p2p = window.mnemo.p2p as unknown as Record<string, ReturnType<typeof vi.fn>>;
const agents = (en as unknown as { agents: Record<string, string> }).agents;

const view = (over: Partial<P2PMachinesView> = {}): P2PMachinesView => ({ wallet: '0xme', roles: [], machines: [], incoming: [], outgoing: [], tasks: [], ...over });
const peer = { peerId: '12D3KooWBbbbbbbbbbbbbbbbbbbbbbb', walletAddress: '0x' + 'b'.repeat(40), label: 'PC bureau', addresses: [], addedAt: 'T' };
const ID = '0x' + 'a'.repeat(64);

beforeEach(() => {
  p2p.machines!.mockReset().mockResolvedValue({ success: true, data: view() });
  p2p.peers!.mockReset().mockResolvedValue({ success: true, data: [] });
  p2p.pairMachine!.mockReset().mockResolvedValue({ success: true, data: { code: '482913', id: ID } });
  p2p.acceptMachine!.mockReset().mockResolvedValue({ success: true, data: { label: 'PC bureau' } });
  p2p.declineMachine!.mockReset().mockResolvedValue({ success: true, data: { declined: true } });
  p2p.unpairMachine!.mockReset().mockResolvedValue({ success: true, data: { told: true } });
});

describe('machinesModel', () => {
  it('spaces a 6-digit code and leaves anything else alone', () => {
    expect(spacedCode('482913')).toBe('482 913');
    expect(spacedCode('12')).toBe('12');
  });
  it('names the refusals it knows, through a REFUSED prefix too, and nothing else', () => {
    expect(machineErrorKey('NOT_TRUSTED')).toBe('agents.machineErr_NOT_TRUSTED');
    expect(machineErrorKey('REFUSED: NO_MACHINES')).toBe('agents.machineErr_NO_MACHINES');
    expect(machineErrorKey('SOMETHING_NEW')).toBeNull();
  });
});

describe('MachinesSection', () => {
  it('says P2P is off when the bridge does not answer, and offers nothing to press', async () => {
    p2p.machines!.mockResolvedValue({ success: false, error: 'P2P_UNAVAILABLE' });
    render(<MachinesSection />);
    expect((await screen.findByTestId('machines-off')).textContent).toBe(agents.machinesP2pOff);
    expect(screen.queryByTestId('machine-pair')).toBeNull();
  });

  it('says to add a contact first when there is nobody to pair with', async () => {
    render(<MachinesSection />);
    expect((await screen.findByTestId('machines-none')).textContent).toBe(agents.machinesNoPeer);
  });

  it('pairs with a trusted contact', async () => {
    p2p.peers!.mockResolvedValue({ success: true, data: [peer] });
    render(<MachinesSection />);
    fireEvent.click(await screen.findByTestId('machine-pair'));
    await waitFor(() => expect(p2p.pairMachine).toHaveBeenCalledWith(peer.peerId));
  });

  it('shows a proposal with its code, and accepts it only on a press', async () => {
    p2p.machines!.mockResolvedValue({ success: true, data: view({ incoming: [{ id: ID, peerId: peer.peerId, label: 'PC bureau', code: '482913', expiresAt: Date.now() + 60_000 }] }) });
    render(<MachinesSection />);
    expect((await screen.findByTestId('machine-code')).textContent).toBe('482 913');
    expect(screen.getByTestId('machine-incoming').textContent).toContain('PC bureau asks to join these machines.');
    expect(p2p.acceptMachine).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(agents.machineAccept!));
    await waitFor(() => expect(p2p.acceptMachine).toHaveBeenCalledWith(ID));
  });

  it('shows the code of its own proposal while the other screen decides', async () => {
    p2p.peers!.mockResolvedValue({ success: true, data: [peer] });
    p2p.machines!.mockResolvedValue({ success: true, data: view({ outgoing: [{ id: ID, peerId: peer.peerId, label: 'PC bureau', code: '000123', expiresAt: Date.now() + 60_000 }] }) });
    render(<MachinesSection />);
    expect((await screen.findByTestId('machine-code')).textContent).toBe('000 123');
    // The peer already waiting is not offered a second time.
    expect(screen.queryByTestId('machine-pair')).toBeNull();
  });

  it('lists paired machines with their connection, and removes one in two presses', async () => {
    p2p.machines!.mockResolvedValue({ success: true, data: view({ machines: [{ id: ID, label: 'PC bureau', peerId: peer.peerId, wallet: peer.walletAddress, pairedAt: 'T', online: false, roles: null, notPaired: false, agentsControl: false }] }) });
    render(<MachinesSection />);
    expect((await screen.findByTestId('machine-offline')).textContent).toBe(agents.machineOffline);
    fireEvent.click(screen.getByText(agents.machineUnpair!));
    expect(p2p.unpairMachine).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(agents.machineUnpairConfirm!));
    await waitFor(() => expect(p2p.unpairMachine).toHaveBeenCalledWith(ID));
  });

  it('P2P-01: driving my agents is a switch per machine, off until pressed, and says what it gives', async () => {
    p2p.setMachineAgentsControl!.mockReset().mockResolvedValue({ success: true, data: { agentsControl: true } });
    p2p.machines!.mockResolvedValue({ success: true, data: view({ machines: [{ id: ID, label: 'PC bureau', peerId: peer.peerId, wallet: peer.walletAddress, pairedAt: 'T', online: true, roles: null, notPaired: false, agentsControl: false }] }) });
    render(<MachinesSection />);
    const box = await screen.findByTestId('machine-agents-control') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByText(agents['machineAgentsControlHint']!)).toBeTruthy();
    expect(p2p.setMachineAgentsControl).not.toHaveBeenCalled();
    fireEvent.click(box);
    await waitFor(() => expect(p2p.setMachineAgentsControl).toHaveBeenCalledWith(ID, true));
  });

  it('P2P-01: a machine allowed to drive shows the box ticked, and unticking it turns driving off', async () => {
    p2p.setMachineAgentsControl!.mockReset().mockResolvedValue({ success: true, data: { agentsControl: false } });
    p2p.machines!.mockResolvedValue({ success: true, data: view({ machines: [{ id: ID, label: 'PC bureau', peerId: peer.peerId, wallet: peer.walletAddress, pairedAt: 'T', online: true, roles: null, notPaired: false, agentsControl: true }] }) });
    render(<MachinesSection />);
    const box = await screen.findByTestId('machine-agents-control') as HTMLInputElement;
    await waitFor(() => expect(box.checked).toBe(true));
    fireEvent.click(box);
    await waitFor(() => expect(p2p.setMachineAgentsControl).toHaveBeenCalledWith(ID, false));
  });

  it('says by name that a machine no longer knows this one, instead of « connected »', async () => {
    p2p.machines!.mockResolvedValue({ success: true, data: view({ machines: [{ id: ID, label: 'PC bureau', peerId: peer.peerId, wallet: peer.walletAddress, pairedAt: 'T', online: true, roles: null, notPaired: true, agentsControl: false }] }) });
    render(<MachinesSection />);
    expect((await screen.findByTestId('machine-not-paired')).textContent).toBe(agents.machineNotPaired!.replace('{{label}}', 'PC bureau'));
    expect(screen.queryByTestId('machine-online')).toBeNull();
  });

  it('has a sentence for every code the review of 2026-10-01 found reaching the screen', () => {
    for (const code of SECOND_PASS_CODES) expect(agents[`machineErr_${code}`], code).toBeTruthy();
  });

  it('shows a refusal in words with its code', async () => {
    p2p.peers!.mockResolvedValue({ success: true, data: [peer] });
    p2p.pairMachine!.mockResolvedValue({ success: false, error: 'REFUSED: NO_MACHINES' });
    render(<MachinesSection />);
    fireEvent.click(await screen.findByTestId('machine-pair'));
    const err = await screen.findByTestId('machine-error');
    expect(err.textContent).toContain(agents.machineErr_NO_MACHINES);
    expect(err.textContent).toContain('REFUSED: NO_MACHINES');
  });
});
