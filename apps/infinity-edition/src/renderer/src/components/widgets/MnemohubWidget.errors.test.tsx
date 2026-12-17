// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.errors.test.tsx — what the STORE door says when main refuses.
 *
 * This door had no test at all while it carried four hand-written ternary
 * chains, each wording a few codes and printing the rest. It knew the gates but
 * not the folder diagnostics, so an install main refused with
 * DEV_LINK_LICENSE_REQUIRED (a catalog miss spending the free side-load slot)
 * arrived at the user as that word, in capitals. All four paths now read the
 * shared table in mnemohub/pluginErrors.
 *
 * Every assertion is on the SENTENCE. Asserting the code would pass on the bug.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

// jsdom has no Element.scrollTo; the widget resets the grid on every tab change.
beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({
    success: true,
    data: { apps: [CATALOG_APP], version: '1', verified: true, source: 'network' },
  });
});
afterEach(() => { cleanup(); });

const CATALOG_APP = {
  id: '@mnemo/demo',
  name: 'demo',
  displayName: 'Demo App',
  developer: 'yaka',
  version: '1.0.0',
  icon: '◆',
  description: 'A demo cartridge.',
  category: 'Productivity',
  type: 'widget',
  gitUrl: 'https://github.com/yaka/demo',
};

async function renderHub() {
  const canvasRef = createRef<HTMLDivElement>();
  await act(async () => {
    render(
      <MnemohubWidget
        id={'mnemohub' as never}
        initialX={0} initialY={0} zIndex={1}
        canvasRef={canvasRef} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()}
        onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
  });
  await screen.findByText('Demo App');
}

/** Press the card's Install and let the refusal land. */
async function installRefusedWith(error: string) {
  mockMnemo.plugins.install.mockResolvedValueOnce({ success: false, error });
  await renderHub();
  // The card's primary action is labelled by what it DOES ("Get App"), and the
  // card is in that state only because nothing reports the demo as installed.
  const btn = await screen.findByRole('button', { name: /get app/i });
  await act(async () => { fireEvent.click(btn); });
}

describe('MnemohubWidget — refusals the store door reports', () => {
  it('words the codes it already knew, without printing them', async () => {
    await installRefusedWith('NETWORK_OFFLINE');
    await waitFor(() => expect(screen.getByText(/needs an internet connection/i)).toBeInTheDocument());
    expect(screen.queryByText(/NETWORK_OFFLINE/)).not.toBeInTheDocument();
    cleanup();

    await installRefusedWith('FOUNDERS_REQUIRED');
    await waitFor(() => expect(screen.getByText(/reserved for Mnemosyne OS founders/i)).toBeInTheDocument());
    cleanup();

    await installRefusedWith('WALLET_LOCKED');
    await waitFor(() => expect(screen.getByText(/wallet is locked/i)).toBeInTheDocument());
  });

  // The half it did NOT know: codes the side-load doors owned. A catalog miss
  // and a corrupted download both used to reach the user in capitals.
  it('words the side-load and integrity codes it used to print raw', async () => {
    await installRefusedWith('DEV_LINK_LICENSE_REQUIRED');
    await waitFor(() => expect(screen.getByText(/free dev slot is used/i)).toBeInTheDocument());
    expect(screen.queryByText(/DEV_LINK_LICENSE_REQUIRED/)).not.toBeInTheDocument();
    cleanup();

    await installRefusedWith('SHA256_MISMATCH');
    await waitFor(() => expect(screen.getByText(/does not match the fingerprint/i)).toBeInTheDocument());
    cleanup();

    await installRefusedWith('NO_ROOT_MANIFEST');
    await waitFor(() => expect(screen.getByText(/no mnemo-plugin\.json at its root/i)).toBeInTheDocument());
  });

  // LICENSE_REQUIRED is the one code whose sentence depends on the act. An
  // install must not borrow the launch wording, or the reader is told to buy a
  // license for something they were not doing.
  it('says LICENSE_REQUIRED about installing on the install path', async () => {
    await installRefusedWith('LICENSE_REQUIRED');
    await waitFor(() => expect(screen.getByText(/required to install this cartridge/i)).toBeInTheDocument());
    expect(screen.queryByText(/to launch this cartridge/i)).not.toBeInTheDocument();
  });

  // Main also refuses in plain prose, and with GATE_* codes minted at runtime by
  // the premium path. Neither can be looked up, so both stay visible behind the
  // "install failed for <app>" frame rather than becoming "unknown error".
  it('keeps what it cannot word visible, named with the app it was installing', async () => {
    await installRefusedWith('GATE_403');
    await waitFor(() => expect(screen.getByText(/Demo App: GATE_403/)).toBeInTheDocument());
  });
});
