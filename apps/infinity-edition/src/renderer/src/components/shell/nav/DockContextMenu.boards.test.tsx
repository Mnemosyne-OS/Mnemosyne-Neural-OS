// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The dock offers the boards a cartridge DECLARES (doc 143 §7.1), and opens them without the
 * cartridge: a right-click on its tile, « Exploded view », and the canvas hears the board.
 * A full pager says so in the menu and offers « on this desktop ».
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { DockContextMenu } from './DockContextMenu';
import type { DockConfig } from '../../../lib/dockConfig';
import { CARTRIDGE_BOARD_EVENT, type CartridgeBoardDetail } from '../../../lib/cartridgeBoard';

const PID = '@mnemosyne-plugins/mnemo-clio';
const CONFIG: DockConfig = { version: 1, entries: [{ kind: 'item', item: { id: 'clio', icon: '🕰️', label: 'MnemoClio', type: 'plugin', pluginId: PID, launchMode: 'widget' } }] };
const MANIFEST = {
  name: PID, displayName: 'MnemoClio',
  widgets: [{ id: 'main' }, { id: 'map', openOnLaunch: false }, { id: 'panel', openOnLaunch: false }],
  boards: [{ id: 'exploded', name: 'Exploded view', nameI18n: { fr: 'Vue éclatée' }, zoom: 0.8, windows: [{ id: 'map', x: 0, y: 0, w: 0.6, h: 1 }, { id: 'panel', x: 0.6, y: 0, w: 0.4, h: 1 }] }],
};

function open(onClose = vi.fn()) {
  vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: true, plugins: [{ id: PID, manifest: MANIFEST }] } as never);
  render(
    <DockContextMenu
      menu={{ x: 30, y: 300, kind: 'item', itemId: 'clio' }} dockConfig={CONFIG}
      onUnpin={vi.fn()} onAddItem={vi.fn()} onCreateFolder={vi.fn()} onDeleteFolder={vi.fn()} onRenameFolder={vi.fn()}
      onSetFolderIcon={vi.fn()} onSetFolderColor={vi.fn()} onSetItemIcon={vi.fn()} onSetItemColor={vi.fn()}
      onSetItemLaunchMode={vi.fn()} onLaunchItem={vi.fn()} onResetDock={vi.fn()} onClose={onClose}
    />,
  );
  return onClose;
}

let off: (() => void) | null = null;
function canvasAnswers(outcome: CartridgeBoardDetail['outcome']) {
  const seen: CartridgeBoardDetail[] = [];
  const on = (e: Event) => { const d = (e as CustomEvent<CartridgeBoardDetail>).detail; seen.push(d); d.outcome = outcome; };
  window.addEventListener(CARTRIDGE_BOARD_EVENT, on);
  off = () => window.removeEventListener(CARTRIDGE_BOARD_EVENT, on);
  return seen;
}
afterEach(() => { off?.(); off = null; cleanup(); vi.restoreAllMocks(); });

describe('the dock opens a declared board', () => {
  it('offers it under its name, and the canvas hears its windows in shares at its zoom', async () => {
    const seen = canvasAnswers('opened');
    const onClose = open();
    const entry = await screen.findByText('Exploded view');
    fireEvent.click(entry);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(seen[0]).toMatchObject({ pluginId: PID, desktopName: 'MnemoClio', fill: { zoom: 0.8 } });
    expect(seen[0]?.windows.map(w => w.id)).toEqual(['map', 'panel']);
    expect(seen[0]?.here).toBeUndefined();
  });

  it('a full pager is said in the menu, and « on this desktop » opens it here', async () => {
    const seen = canvasAnswers('full');
    const onClose = open();
    fireEvent.click(await screen.findByText('Exploded view'));
    const here = await screen.findByText(/Exploded view,/);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBeTruthy();
    fireEvent.click(here);
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[1]).toMatchObject({ here: true, replace: true });
  });

  it('🚨 a board refused for want of a license closes the menu and never says « full » (doc 95 §12)', async () => {
    canvasAnswers('license');
    const onClose = open();
    fireEvent.click(await screen.findByText('Exploded view'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(/Exploded view,/)).toBeNull();
  });

  it('a cartridge that declares no board offers none', async () => {
    vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: true, plugins: [{ id: PID, manifest: { ...MANIFEST, boards: undefined } }] } as never);
    render(
      <DockContextMenu
        menu={{ x: 30, y: 300, kind: 'item', itemId: 'clio' }} dockConfig={CONFIG}
        onUnpin={vi.fn()} onAddItem={vi.fn()} onCreateFolder={vi.fn()} onDeleteFolder={vi.fn()} onRenameFolder={vi.fn()}
        onSetFolderIcon={vi.fn()} onSetFolderColor={vi.fn()} onSetItemIcon={vi.fn()} onSetItemColor={vi.fn()}
        onSetItemLaunchMode={vi.fn()} onLaunchItem={vi.fn()} onResetDock={vi.fn()} onClose={vi.fn()}
      />,
    );
    await waitFor(() => expect(window.mnemo.plugins.getInstalled).toHaveBeenCalled());
    expect(screen.queryByText('Exploded view')).toBeNull();
  });
});
