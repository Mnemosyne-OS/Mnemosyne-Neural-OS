// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.offCatalog.test.tsx — the announced cartridges, as cards in
 * the store's own grid.
 *
 * Every piece of this was green on its own before this file existed: the data
 * module, the notice, the card badge. What none of them exercised is the SEAM —
 * that the tiles reach the grid at all, that the filters everyone else obeys
 * also apply to them, and that pressing one opens the door instead of
 * downloading. That is the gap doc 96 §11 was written about: all the parts
 * correct, nobody having run the wiring.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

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

beforeEach(() => {
  // 🪤 `clearAllMocks` forgets CALLS, not implementations: a `mockResolvedValue`
  // set inside one case is still in force in the next one, and the order of the
  // file decides whether a test passes. Every mock this file steers is put back
  // to its default here, by hand.
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({
    success: true,
    data: { apps: [CATALOG_APP], version: '1', verified: true, source: 'network' },
  });
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.dialog.copyText.mockResolvedValue({ success: true });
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

const officialPill = () => screen.getByRole('button', { name: /official/i });

describe('the announced cartridges are cards in the same grid', () => {
  it('🚨 all five are there, beside the catalog card, with no press to reveal them', async () => {
    // "Show all" is the only state: there is no rotation to wait through and no
    // expander to find. A tile nobody scrolls past is a tile nobody installs.
    await renderHub();
    for (const name of ['Ariadne', 'Atlas', 'Molecule', 'Cosmos', 'Oikos']) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    expect(screen.getByText('Demo App')).toBeInTheDocument();
  });

  it('🚨 a cartridge on the machine only as a dev-workspace copy is not offered again', async () => {
    // Field, 2026-10-02: in dev, apps/mnemo-cosmos hides the installed copy
    // under the same id, and the grid drops workspace copies, so the Cosmos
    // tile kept offering « Add… » for a cartridge already installed.
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [{ id: '@mnemosyne-plugins/mnemo-cosmos', version: '0.2.0', dev: true, linked: false, manifest: { displayName: 'Cosmos' } }],
    });
    await renderHub();
    await waitFor(() => expect(screen.queryByText('Cosmos')).not.toBeInTheDocument());
    expect(screen.getByText('Atlas')).toBeInTheDocument();
  });

  it('🚨 an announced tile WEARS the badge, and a catalog tile does not', async () => {
    // The badge is the whole "nothing vouches for this" signal, and the only
    // thing on the tile that says so. Asserting only its absence elsewhere —
    // which is what the dedupe case below does — passes just as well on a badge
    // that never renders at all. (Mutation check, 2026-09-17: it did.)
    await renderHub();
    const announced = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
    expect(within(announced).getByText(/off-catalog/i)).toBeInTheDocument();
    // And the one aimed at developers says so too.
    expect(within(announced).getByText(/for developers/i)).toBeInTheDocument();

    const official = screen.getByText('Demo App').closest('.hub-app-card') as HTMLElement;
    expect(within(official).queryByText(/off-catalog/i)).not.toBeInTheDocument();
    expect(within(official).queryByText(/for developers/i)).not.toBeInTheDocument();
    expect(within(official).getByText(/free/i)).toBeInTheDocument();
  });

  it('🚨 the tile is coloured by TOKEN, not by a hex, so both themes keep it', async () => {
    // A hex chosen against the dark panel is the one that disappears on the
    // light one (cyan: 12.82:1 against dark, 1.41:1 against light), and nothing
    // in a build would report it. Ariadne carries the family measured most
    // visible in either theme — see offCatalog.ts.
    await renderHub();
    const announced = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
    const badge = within(announced).getByText(/off-catalog/i);
    const style = badge.getAttribute('style') ?? '';
    expect(style).toContain('--accent-obsidian-text');
    expect(style).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it('they obey the category rail like every other card', async () => {
    await renderHub();
    const rail = screen.getByTestId('hub-category-rail');
    await act(async () => { fireEvent.click(within(rail).getByRole('button', { name: /^science$/i })); });
    expect(screen.getByText('Cosmos')).toBeInTheDocument();
    expect(screen.getByText('Molecule')).toBeInTheDocument();
    // Atlas is Research, Ariadne System, the demo Productivity: all out.
    expect(screen.queryByText('Atlas')).not.toBeInTheDocument();
    expect(screen.queryByText('Ariadne')).not.toBeInTheDocument();
    expect(screen.queryByText('Demo App')).not.toBeInTheDocument();
  });

  it('they answer the search box', async () => {
    await renderHub();
    const box = screen.getByPlaceholderText(/search/i);
    await act(async () => { fireEvent.change(box, { target: { value: 'oikos' } }); });
    expect(screen.getByText('Oikos')).toBeInTheDocument();
    expect(screen.queryByText('Demo App')).not.toBeInTheDocument();
  });

  it('🎭 no version is printed for a cartridge whose manifest has not been read', async () => {
    await renderHub();
    // The catalog card has one and shows it; an announcement has none and must
    // print nothing at all — never a bare "v", never a number from months ago.
    expect(screen.getByText('v1.0.0')).toBeInTheDocument();
    expect(screen.queryByText(/^v$/)).not.toBeInTheDocument();
  });
});

describe('a press that changes what is listed puts you back at the top', () => {
  it('🚨 every filter scrolls the grid, not just the tab', async () => {
    // It only watched the tab, so picking a category kept the scroll of the
    // list you left: the grid re-renders under you and lands part-way down a
    // shorter list, with the first row sliced by the filter bar.
    await renderHub();
    const scrollTo = Element.prototype.scrollTo as unknown as ReturnType<typeof vi.fn>;

    // The filter bar, by its own pills — not by a label that also matches a
    // card's button ("Installed" is a pill AND a card state).
    const bar = screen.getByRole('button', { name: /official/i }).parentElement as HTMLElement;
    // One of each kind: a category, a type, the source switch, an install
    // state. "All" is skipped — three pills in this bar carry that word.
    for (const name of [/^research$/i, /^widgets?$/i, /official/i, /^installed/i]) {
      const button = within(bar).queryByRole('button', { name });
      if (!button) continue;
      scrollTo.mockClear();
      await act(async () => { fireEvent.click(button); });
      expect(scrollTo, `${String(name)} did not scroll the grid`).toHaveBeenCalledWith({ top: 0 });
    }
    // The categories moved to the side rail: same promise there.
    const rail = screen.getByTestId('hub-category-rail');
    scrollTo.mockClear();
    await act(async () => { fireEvent.click(within(rail).getByRole('button', { name: /^research$/i })); });
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
  });
});

describe('the sign never stands over tiles that are not there', () => {
  it('🚨 silent while the catalog loads, because the grid shows a band', async () => {
    // The notice refuses to render on a count of zero — its own unit proves
    // that. What the wiring handed it was the count of what WOULD be painted,
    // so during the load it announced four cartridges with none in sight.
    let release!: (v: unknown) => void;
    mockMnemo.catalog.get.mockReturnValue(new Promise(r => { release = r; }));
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

    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByText('Ariadne')).not.toBeInTheDocument();

    await act(async () => {
      release({ success: true, data: { apps: [CATALOG_APP], version: '1', verified: true, source: 'network' } });
    });
    await screen.findByText('Demo App');
    expect(screen.getByRole('note')).toBeInTheDocument();
  });

  it('🚨 silent when the catalog came back empty — the hero is there, not the list', async () => {
    mockMnemo.catalog.get.mockResolvedValue({
      success: true, data: { apps: [], version: '1', verified: true, source: 'network' },
    });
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
    await waitFor(() => expect(screen.queryByText(/reading the store/i)).not.toBeInTheDocument());
    expect(screen.queryByText('Ariadne')).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});

describe('the one official switch', () => {
  it('🚨 is OFF at first, so the store opens on everything it knows', async () => {
    await renderHub();
    expect(officialPill()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Ariadne')).toBeInTheDocument();
  });

  it('pressed, it keeps the catalog and drops what nothing vouches for', async () => {
    await renderHub();
    await act(async () => { fireEvent.click(officialPill()); });
    expect(screen.getByText('Demo App')).toBeInTheDocument();
    for (const name of ['Ariadne', 'Atlas', 'Molecule', 'Oikos']) {
      expect(screen.queryByText(name)).not.toBeInTheDocument();
    }
    // And the sign goes with the tiles it is about.
    expect(screen.queryByText(/free external-cartridge slot/i)).not.toBeInTheDocument();

    await act(async () => { fireEvent.click(officialPill()); });
    expect(screen.getByText('Ariadne')).toBeInTheDocument();
  });
});

describe('the price is on screen before the press', () => {
  it('says the slot is about to be spent', async () => {
    await renderHub();
    await waitFor(() => expect(screen.getByText(/spends your one free external-cartridge slot/i)).toBeInTheDocument());
  });

  it('🚨 an unread quota names its own blindness instead of picking a side', async () => {
    mockMnemo.plugins.externalStatus.mockResolvedValue({ success: false, error: 'nope' });
    await renderHub();
    await waitFor(() => expect(screen.getByText(/could not read where yours stands/i)).toBeInTheDocument());
    expect(screen.queryByText(/still open/i)).not.toBeInTheDocument();
  });
});

describe('the repository is on the tile', () => {
  it('🚨 shows the full URL, not just a tooltip', async () => {
    // It is the only thing on an announced tile a person can CHECK before
    // pressing: nothing vouches for it, so the least the card owes them is the
    // address they are about to install from.
    await renderHub();
    const card = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
    expect(within(card).getByText('https://github.com/Mnemosyne-OS/Ariadne')).toBeInTheDocument();
  });

  it('copies it, and never claims a copy that did not land', async () => {
    await renderHub();
    const card = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
    await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /copy the repository link/i })); });
    expect(mockMnemo.dialog.copyText).toHaveBeenCalledWith('https://github.com/Mnemosyne-OS/Ariadne');
    await waitFor(() => expect(within(card).getByText(/copied/i)).toBeInTheDocument());

    mockMnemo.dialog.copyText.mockResolvedValueOnce({ success: false });
    const oikos = screen.getByText('Oikos').closest('.hub-app-card') as HTMLElement;
    await act(async () => { fireEvent.click(within(oikos).getByRole('button', { name: /copy the repository link/i })); });
    await waitFor(() => expect(within(oikos).getByText(/copy failed/i)).toBeInTheDocument());
  });

  it('a catalog tile shows no URL row — it has nothing to check', async () => {
    await renderHub();
    const card = screen.getByText('Demo App').closest('.hub-app-card') as HTMLElement;
    expect(within(card).queryByText('https://github.com/yaka/demo')).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /copy the repository link/i })).not.toBeInTheDocument();
  });
});

describe('the press asks before spending the slot', () => {
  const add = async (name: string) => {
    const card = screen.getByText(name).closest('.hub-app-card') as HTMLElement;
    await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /add…|add\.\.\./i })); });
  };

  it('🚨 a free slot raises the question, NAMES the cartridge, and opens nothing yet', async () => {
    await renderHub();
    await add('Ariadne');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/use your free slot\?/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Installing Ariadne spends your one free/i)).toBeInTheDocument();
    // Nothing has happened: no door, no network, no download.
    expect(screen.queryByPlaceholderText(/github\.com/i)).not.toBeInTheDocument();
    expect(mockMnemo.plugins.checkRepo).not.toHaveBeenCalled();
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
  });

  it('cancelling leaves everything exactly as it was', async () => {
    await renderHub();
    await add('Ariadne');
    const dialog = await screen.findByRole('dialog');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: /^cancel$/i })); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/github\.com/i)).not.toBeInTheDocument();
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
    // And the tile is still there to press again.
    expect(screen.getByText('Ariadne')).toBeInTheDocument();
  });

  it('🚨 Escape cancels, like every other dialog in the app', async () => {
    // The safe answer has to be the reachable one. A confirmation you cannot
    // back out of with the key everything else answers to is one people learn
    // to click through.
    await renderHub();
    await add('Ariadne');
    await screen.findByRole('dialog');
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/github\.com/i)).not.toBeInTheDocument();
  });

  it('confirming opens the door on THAT cartridge', async () => {
    await renderHub();
    await add('Oikos');
    const dialog = await screen.findByRole('dialog');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: /use my free slot/i })); });
    const field = await screen.findByPlaceholderText(/github\.com/i) as HTMLInputElement;
    expect(field.value).toBe('https://github.com/Mnemosyne-OS/Oikos');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('🚨 an unread quota asks in ITS OWN words, never about "your one free slot"', async () => {
    mockMnemo.plugins.externalStatus.mockResolvedValue({ success: false, error: 'nope' });
    await renderHub();
    await add('Ariadne');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/could not read where yours stands/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/your one free/i)).not.toBeInTheDocument();
  });

  it('🚨 a LIFTED limit is not asked about at all — nothing is being spent', async () => {
    // A licensed machine has no free slot to lose. Asking anyway would state
    // something untrue of the person reading it, which is how a confirmation
    // becomes a thing people click through without reading.
    mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 2, allowed: true } });
    await renderHub();
    await waitFor(() => expect(screen.getByText(/already added: 2/i)).toBeInTheDocument());
    await add('Ariadne');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const field = await screen.findByPlaceholderText(/github\.com/i) as HTMLInputElement;
    expect(field.value).toBe('https://github.com/Mnemosyne-OS/Ariadne');
  });
});

describe('pressing an announced tile', () => {
  it('🚨 opens the external door on its URL, and downloads nothing', async () => {
    await renderHub();
    const card = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
    await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /add…|add\.\.\./i })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /use my free slot/i })); });

    const field = await screen.findByPlaceholderText(/github\.com/i) as HTMLInputElement;
    expect(field.value).toBe('https://github.com/Mnemosyne-OS/Ariadne');
    // The store's own install path is never taken: an announcement has a
    // manifest to read and a name and version to confirm first.
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
  });

  it('🚨 what just landed stops being offered without waiting for the 4 s poll', async () => {
    // This window is how the same press arrives twice, and the second one used
    // to answer « Plugin directory already exists: C:\Users\… » in red. The
    // interval does not fire inside this test, so any further read of the
    // installed list is the push from the door.
    mockMnemo.plugins.checkRepo.mockResolvedValueOnce({
      success: true,
      data: { id: '@mnemosyne-plugins/ariadne', displayName: 'Ariadne', version: '0.6.0' },
    });
    mockMnemo.plugins.install.mockResolvedValueOnce({ success: true });
    await renderHub();

    const card = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
    await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /add…|add\.\.\./i })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /use my free slot/i })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /read it/i })); });
    await waitFor(() => expect(screen.getByText(/Ariadne · v0\.6\.0/)).toBeInTheDocument());

    // From the press on, the machine has it.
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [{ id: '@mnemosyne-plugins/ariadne', version: '0.6.0', manifest: { displayName: 'Ariadne', description: 'installed', category: 'System' } }],
    });
    const before = mockMnemo.plugins.getInstalled.mock.calls.length;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^install$/i })); });

    expect(mockMnemo.plugins.getInstalled.mock.calls.length).toBeGreaterThan(before);
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /close/i }).find(b => b.dataset.testid !== 'widget-close')!); });
    await waitFor(() => {
      const now = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
      expect(within(now).queryByRole('button', { name: /add…|add\.\.\./i })).not.toBeInTheDocument();
    });
  });

  it('the catalog card still installs in one press', async () => {
    mockMnemo.plugins.install.mockResolvedValueOnce({ success: true });
    await renderHub();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^get app$/i })); });
    expect(mockMnemo.plugins.install).toHaveBeenCalledWith('@mnemo/demo', 'https://github.com/yaka/demo');
  });

  it('🚨 already installed is not a red bar on THIS door either', async () => {
    // The external door learned this; the store door is the other half. Here
    // the same code would have raised the ⚠️ error bar about nothing AND
    // flipped the card back to "Get" for a cartridge that is on disk.
    // 🚨 A machine where main answers ALREADY_INSTALLED is a machine whose
    // installed list holds it — that is WHY main answers that. The first
    // version of this test mocked the two into disagreeing, and it caught a
    // real defect: the card flipped back to "Get App" with no message at all,
    // a button that did nothing and said nothing. That disagreement now has
    // its own code (FOLDER_TAKEN_BY_OTHER), so this case can be mocked
    // honestly.
    mockMnemo.plugins.install.mockResolvedValueOnce({ success: false, error: 'ALREADY_INSTALLED' });
    await renderHub();
    // From the press on, the installed list holds it — which is WHY main
    // answered that. Set after the render, or the card never offers "Get App".
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [{ id: '@mnemo/demo', version: '1.0.0', manifest: { displayName: 'Demo App', description: 'A demo cartridge.', category: 'Productivity' } }],
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^get app$/i })); });

    await waitFor(() => {
      const card = screen.getByText('Demo App').closest('.hub-app-card') as HTMLElement;
      expect(within(card).queryByRole('button', { name: /^get app$/i })).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/⚠️/)).not.toBeInTheDocument();
    expect(screen.queryByText(/already installed/i)).not.toBeInTheDocument();
  });

  it('🚨 a folder held by ANOTHER cartridge is said out loud, not swallowed', async () => {
    // The card cannot become "installed" here — the app knows that folder's
    // occupant under another name — so silence would leave a button that does
    // nothing forever.
    mockMnemo.plugins.install.mockResolvedValueOnce({ success: false, error: 'FOLDER_TAKEN_BY_OTHER' });
    await renderHub();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^get app$/i })); });
    await waitFor(() => expect(screen.getByText(/another cartridge already occupies/i)).toBeInTheDocument());
    expect(screen.queryByText(/FOLDER_TAKEN_BY_OTHER/)).not.toBeInTheDocument();
  });
});

describe('an announcement stands down once the cartridge is here', () => {
  it('🚨 an installed Ariadne appears ONCE, and not as an announcement', async () => {
    // Two cards for one cartridge is what putting these in `apps` would have
    // produced: the installed sync rebuilds local cards every 4 s and knows
    // nothing about announcements.
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [{ id: '@mnemosyne-plugins/ariadne', version: '0.7.0', linked: true, manifest: { displayName: 'Ariadne', description: 'installed one', category: 'System' } }],
    });
    await renderHub();
    await waitFor(() => expect(screen.getAllByText('Ariadne')).toHaveLength(1));
    const card = screen.getByText('Ariadne').closest('.hub-app-card') as HTMLElement;
    expect(within(card).queryByText(/off-catalog/i)).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /add…|add\.\.\./i })).not.toBeInTheDocument();
  });
});
