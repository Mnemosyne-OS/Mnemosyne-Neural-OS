// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.addCartridge.test.tsx — the « Add a cartridge » button (field, 07/10):
 * « for the first click, if there is no license, warn: you have only one slot ».
 *
 * The question is asked from main's MEASURED quota, exactly like a press on an announced
 * tile: free or unread → asked first; taken → said, with nothing to confirm; lifted by a
 * license → the door opens. Assertions on sentences from the real en.json.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [], version: '1', verified: true, source: 'network' } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.license.getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
});
afterEach(() => { cleanup(); });

async function renderHub(slot: { count: number; allowed: boolean } | null) {
  if (slot) mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: slot });
  else mockMnemo.plugins.externalStatus.mockRejectedValue(new Error('NO_BRIDGE'));
  await act(async () => {
    render(
      <MnemohubWidget
        id={'mnemohub' as never}
        initialX={0} initialY={0} zIndex={1}
        canvasRef={createRef<HTMLDivElement>()} others={[]}
        onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()}
        onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    );
  });
}
// the tab row's button (the Apps hero carries the same words and the same door)
const press = async () => { await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Add a cartridge' })[0]!); }); };

describe('« Add a cartridge »', () => {
  it('🚨 with the free slot still there, the first press warns there is only one, says what can come in and that nobody reviewed it', async () => {
    await renderHub({ count: 0, allowed: true });
    await press();
    expect(screen.getByText(/spends your one free external-cartridge slot\. There is only one/)).toBeInTheDocument();
    expect(screen.getByText(/a folder on this machine, or a public repository/)).toBeInTheDocument();
    expect(screen.getByText(/Nobody has reviewed a cartridge from outside the store/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Use my free slot' })); });
    // the external door, and the question is gone
    expect(screen.queryByText(/spends your one free/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Two ways in/)).toBeInTheDocument();
  });

  it('🎭 an unread quota asks in its own words, never « you have one »', async () => {
    await renderHub(null);
    await press();
    expect(screen.getByText(/we could not read where yours stands/)).toBeInTheDocument();
  });

  it('a slot already taken is SAID, with nothing to confirm', async () => {
    await renderHub({ count: 1, allowed: false });
    await press();
    expect(screen.getByText('Your free slot is taken')).toBeInTheDocument();
    expect(screen.getByText(/external cartridges added: 1/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use my free slot' })).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).find(b => b.dataset.testid !== 'widget-close')!); });
    expect(screen.queryByText('Your free slot is taken')).not.toBeInTheDocument();
  });

  it('with the limit lifted by a license there is nothing to ask: the door opens', async () => {
    await renderHub({ count: 2, allowed: true });
    await press();
    expect(screen.queryByText(/free external-cartridge slot/)).not.toBeInTheDocument();
    expect(screen.queryByText('Use your free slot?')).not.toBeInTheDocument();
  });
});
