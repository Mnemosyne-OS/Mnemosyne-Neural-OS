// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Diagnostic port tab (doc 284 §4.3, §11.2, §12.4): one read feeds the
 * journal, the listening ports and the reads through the port; a list main
 * could not read says so, an empty one is a fact.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import EgressDiagnosticCards from './EgressDiagnosticCards';
import { setLang } from '../../../i18n/useI18n';
import { egressLine, egressScreen } from '../../../lib/egressFixtures';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => { setLang('en'); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('EgressDiagnosticCards', () => {
  it('reads nothing while the tab is not on screen', async () => {
    render(<EgressDiagnosticCards active={false} />);
    await screen.findByTestId('egress-port-switch');
    expect(mockMnemo.egress.read).not.toHaveBeenCalled();
    expect(screen.queryByTestId('egress-listening')).toBeNull();
  });

  it('feeds the journal, the ports and the reads from ONE read', async () => {
    mockMnemo.egress.read.mockResolvedValueOnce({
      success: true,
      data: egressScreen({
        entries: [egressLine()],
        listening: {
          known: true,
          ports: [
            { proto: 'tcp', address: '0.0.0.0', port: 7441, beyondMachine: true, name: 'p2p' },
            { proto: 'tcp', address: '127.0.0.1', port: 7799, beyondMachine: false, name: 'sdk-door' },
            { proto: 'tcp', address: '127.0.0.1', port: 51234, beyondMachine: false, name: null },
          ],
        },
        agentReads: {
          known: true, skipped: 0, total: 60,
          reads: [
            { at: '2026-12-07T09:59:00.000Z', appId: 'mnemo-mcp', appName: 'Mnemosyne MCP', method: 'unexpected', answered: 'read', minutes: 60, host: null },
            { at: '2026-12-07T09:00:00.000Z', appId: 'some-app', appName: null, method: 'journal', answered: 'PORT_OFF', minutes: null, host: null },
          ],
        },
      }),
    });
    render(<EgressDiagnosticCards active />);
    await waitFor(() => expect(screen.getAllByTestId('egress-line')).toHaveLength(1));
    expect(mockMnemo.egress.read).toHaveBeenCalledTimes(1);
    expect(mockMnemo.egress.read).toHaveBeenCalledWith({ minutes: 60 });

    const ports = screen.getAllByTestId('egress-listening-port');
    expect(ports).toHaveLength(3);
    expect(ports[0]).toHaveTextContent('0.0.0.0:7441');
    expect(ports[0]).toHaveTextContent('Peer sync');
    expect(ports[0]).toHaveTextContent('reachable from the network');
    expect(ports[1]).toHaveTextContent('Agent and app door');
    expect(ports[1]).toHaveTextContent('this machine only');
    expect(ports[2]).toHaveTextContent('Unnamed');
    // The list covers the main process: said on the card.
    expect(screen.getByTestId('egress-listening')).toHaveTextContent('Ports of the main process.');

    const reads = within(screen.getByTestId('egress-reads')).getAllByRole('listitem');
    expect(reads[0]).toHaveTextContent('Mnemosyne MCP');
    expect(reads[0]).toHaveTextContent('undeclared hosts');
    expect(reads[1]).toHaveTextContent('some-app');
    expect(reads[1]).toHaveTextContent('refused, port closed');
    // Sixty calls in the trace, two listed: the list says it is cut.
    expect(screen.getByTestId('egress-reads-cut')).toHaveTextContent('The 2 most recent of 60 calls.');
  });

  it('says « unknown » for a list main could not read, and « none » for an empty one', async () => {
    mockMnemo.egress.read.mockResolvedValueOnce({
      success: true,
      data: egressScreen({
        listening: { known: false, error: 'HANDLES_UNAVAILABLE' },
        agentReads: { known: false, error: 'EACCES' },
      }),
    });
    const { unmount } = render(<EgressDiagnosticCards active />);
    expect(await screen.findByTestId('egress-listening-unknown')).toHaveTextContent('HANDLES_UNAVAILABLE');
    expect(screen.getByTestId('egress-reads-unknown')).toHaveTextContent('EACCES');
    expect(screen.queryByTestId('egress-reads-none')).toBeNull();
    unmount();

    // The default mock: no port, no read.
    render(<EgressDiagnosticCards active />);
    expect(await screen.findByTestId('egress-reads-none')).toHaveTextContent('No agent has read the journal.');
    expect(screen.getByTestId('egress-listening')).toHaveTextContent('The app listens on no port.');
    expect(screen.queryByTestId('egress-listening-unknown')).toBeNull();
  });

  it('shows neither list while the read failed: the journal says why', async () => {
    mockMnemo.egress.read.mockResolvedValueOnce({ success: false, error: 'NOT_A_SHELL_FRAME' });
    render(<EgressDiagnosticCards active />);
    expect(await screen.findByTestId('egress-journal-error')).toHaveTextContent('NOT_A_SHELL_FRAME');
    expect(screen.queryByTestId('egress-listening')).toBeNull();
    expect(screen.queryByTestId('egress-reads-none')).toBeNull();
  });
});
