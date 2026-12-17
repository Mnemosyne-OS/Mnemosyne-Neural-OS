// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.knowledgeRoot.test.tsx — the first Memory Pack asks where
 * knowledge goes (doc 135 §6.6).
 *
 * Exercised on the mounted widget: the gate is wired at the widget's install
 * entry point, and that seam is what these tests hold.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';
import { openHub } from '../../lib/hubDeepLink';

function catalogApp(id: string, displayName: string, category: string) {
  return {
    id, name: id.split('/')[1], displayName, developer: 'yaka', version: '1.0.0', icon: '◆',
    description: `${displayName} description.`, category, type: 'widget', gitUrl: `https://github.com/yaka/${id}`,
  };
}

const APP = catalogApp('@mnemo/demo', 'Demo App', 'Productivity');
const PACK = catalogApp('@mnemo/law', 'Law Pack', 'Memory');
const SUGGESTED = '/home/test/Mnemosyne Knowledge';

const unset = () => mockMnemo.knowledge.getRoot.mockResolvedValue({
  success: true, data: { reading: { state: 'unset' }, suggested: SUGGESTED },
});

beforeEach(() => {
  // 🪤 `clearAllMocks` forgets CALLS, not implementations: every mock this
  // file steers is put back to its default here, by hand.
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({
    success: true, data: { apps: [APP, PACK], version: '1', verified: true, source: 'network' },
  });
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.plugins.install.mockResolvedValue({ success: true });
  unset();
  mockMnemo.knowledge.setRoot.mockImplementation(async (path: string) => ({ success: true, data: { path } }));
  mockMnemo.dialog.selectFolder.mockResolvedValue(null);
});
afterEach(() => { cleanup(); });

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

async function getPack() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^memory packs$/i })); });
  const card = screen.getByText('Law Pack').closest('.hub-app-card') as HTMLElement;
  await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /get app/i })); });
}

const dialog = () => screen.queryByRole('dialog', { name: /where should knowledge go/i });

describe('the knowledge root question', () => {
  it('🚨 the first pack asks, proposes the folder main resolved, and installs only after the save', async () => {
    await renderHub();
    await getPack();
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByText(SUGGESTED)).toBeInTheDocument();
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /use this folder/i })); });
    expect(mockMnemo.knowledge.setRoot).toHaveBeenCalledWith(SUGGESTED);
    expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/law', PACK.gitUrl);
    expect(dialog()).not.toBeInTheDocument();
  });

  it('saves the folder the person picked instead', async () => {
    mockMnemo.dialog.selectFolder.mockResolvedValue('/mnt/big/Knowledge');
    await renderHub();
    await getPack();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /choose another folder/i })); });
    expect(screen.getByText('/mnt/big/Knowledge')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /use this folder/i })); });
    expect(mockMnemo.knowledge.setRoot).toHaveBeenCalledWith('/mnt/big/Knowledge');
  });

  it('🚨 a refused folder says why in words, and nothing is installed', async () => {
    mockMnemo.knowledge.setRoot.mockResolvedValue({ success: false, error: 'KNOWLEDGE_ROOT_NOT_EMPTY' });
    await renderHub();
    await getPack();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /use this folder/i })); });
    expect(screen.getByRole('alert')).toHaveTextContent(/already has files/i);
    expect(screen.queryByText('KNOWLEDGE_ROOT_NOT_EMPTY')).not.toBeInTheDocument();
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
    expect(dialog()).toBeInTheDocument();
  });

  it('cancel installs nothing', async () => {
    await renderHub();
    await getPack();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^cancel$/i })); });
    expect(dialog()).not.toBeInTheDocument();
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
    expect(mockMnemo.knowledge.setRoot).not.toHaveBeenCalled();
  });

  it('a root already chosen asks nothing', async () => {
    mockMnemo.knowledge.getRoot.mockResolvedValue({ success: true, data: { reading: { state: 'set', path: '/k' }, suggested: '/k' } });
    await renderHub();
    await getPack();
    expect(dialog()).not.toBeInTheDocument();
    expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/law', PACK.gitUrl);
  });

  // 🎭 Not knowing is not a refusal, and nothing writes into the root yet.
  it('🎭 an unanswered question installs anyway', async () => {
    mockMnemo.knowledge.getRoot.mockResolvedValue({ success: false, error: 'boom' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await renderHub();
    await getPack();
    expect(dialog()).not.toBeInTheDocument();
    expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/law', PACK.gitUrl);
    warn.mockRestore();
  });

  // 🎭 Unreadable is not unset: the reason is SAID, and picking again is the way out
  // (the old folder is recognised by its marker if chosen back).
  it('🎭 an unreadable choice says why, then lets the person choose again and installs', async () => {
    mockMnemo.knowledge.getRoot.mockResolvedValue({
      success: true, data: { reading: { state: 'unreadable', error: 'Unexpected token' }, suggested: SUGGESTED },
    });
    await renderHub();
    await getPack();
    expect(screen.getByText(/could not be read \(Unexpected token\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /choose another folder/i })).toBeInTheDocument();
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /use this folder/i })); });
    expect(mockMnemo.knowledge.setRoot).toHaveBeenCalledWith(SUGGESTED);
    expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/law', PACK.gitUrl);
  });

  // A closed Hub is UNMOUNTED: « Add knowledge » reaches it only through the tab
  // it reads when it mounts (verification 06/10, M164).
  it('🚨 a Hub mounted after openHub("packs") opens on Memory Packs', async () => {
    openHub('packs');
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
    expect(await screen.findByRole('dialog', { name: /where should knowledge go/i })).toBeInTheDocument();
  });

  // 🎭 Rule 14, the « too slow » half: a question that never answers must not
  // hold the install forever (verification 06/10, M166).
  it('🎭 a question that never answers lets the install go after 15 s', async () => {
    mockMnemo.knowledge.getRoot.mockReturnValue(new Promise(() => {}));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await renderHub();
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^memory packs$/i })); });
      const card = screen.getByText('Law Pack').closest('.hub-app-card') as HTMLElement;
      await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /get app/i })); });
      expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(15_001); });
      expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/law', PACK.gitUrl);
    } finally {
      vi.useRealTimers();
      warn.mockRestore();
    }
  });

  // Tony, 06/10: the question comes first, when the Memory Packs tab opens.
  it('🚨 opening the Memory Packs tab asks at once, and saving installs nothing', async () => {
    await renderHub();
    expect(dialog()).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^memory packs$/i })); });
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByText(/memory packs will be stored in this folder/i)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /use this folder/i })); });
    expect(mockMnemo.knowledge.setRoot).toHaveBeenCalledWith(SUGGESTED);
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
    expect(dialog()).not.toBeInTheDocument();
  });

  // « Add knowledge » in the vault pad: the Hub, already open, switches to Memory Packs.
  it('🚨 openHub("packs") puts an open Hub on Memory Packs, which then asks', async () => {
    await renderHub();
    expect(dialog()).not.toBeInTheDocument();
    await act(async () => { openHub('packs'); });
    expect(dialog()).toBeInTheDocument();
  });

  it('the tab asks nothing once a root is chosen', async () => {
    mockMnemo.knowledge.getRoot.mockResolvedValue({ success: true, data: { reading: { state: 'set', path: '/k' }, suggested: '/k' } });
    await renderHub();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^memory packs$/i })); });
    expect(dialog()).not.toBeInTheDocument();
  });

  it('an ordinary app never asks', async () => {
    await renderHub();
    const card = screen.getByText('Demo App').closest('.hub-app-card') as HTMLElement;
    await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /get app/i })); });
    expect(mockMnemo.knowledge.getRoot).not.toHaveBeenCalled();
    expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/demo', APP.gitUrl);
  });
});
