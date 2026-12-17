// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalEnginePanel.test.tsx — sixteen models have to stay readable.
 *
 * The panel was shipped with 9.5px muted headings and the categories vanished
 * into the rows (field 2026-08-27, screenshot). Headings are one thing a test
 * cannot judge, so what is held here is the structure underneath: a heading per
 * populated category and none for an empty one, a sort that actually flattens
 * and reorders, and a choice that survives closing the panel.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import LocalEnginePanel from './LocalEnginePanel';
import { mockMnemo } from '../../../../../test/setup';

const model = (over: Partial<{
  id: string; label: string; license: string; category: string;
  approxBytes: number; fit: string; ready: boolean; gated: boolean; repo: string;
}>) => ({
  id: 'm', repo: 'owner/m', label: 'M', license: 'mit', category: 'general',
  approxBytes: 1e9, fit: 'comfortable', ready: false, gated: false, ...over,
});

const CATALOGUE = {
  machine: { totalRamGb: 31, vramGb: 6, gpuUsable: true },
  models: [
    model({ id: 'small', label: 'Small One', category: 'illustration', approxBytes: 2e9, fit: 'comfortable' }),
    model({ id: 'big', label: 'Big One', category: 'photo', approxBytes: 7e9, fit: 'slow' }),
    model({ id: 'huge', label: 'Huge One', category: 'heavy', approxBytes: 47e9, fit: 'tight' }),
    model({ id: 'quick', label: 'Quick One', category: 'fast', approxBytes: 3e9, fit: 'comfortable' }),
  ],
  recommended: 'small',
  custom: [],
  excluded: [],
  engineInstalled: true,
  depsReady: true,
  warm: false,
  device: 'cuda',
  activeJob: null,
  lastFailure: null,
  cancelledModel: null,
};

async function mount() {
  await act(async () => { render(<LocalEnginePanel onChanged={() => {}} />); });
}

/** The studio's shape: folds, and its list may not grow past a ceiling. */
async function mountInStudio() {
  await act(async () => { render(<LocalEnginePanel collapsible onChanged={() => {}} />); });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: CATALOGUE });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the three states', () => {
  it('waits with the page own loader, not with a studio label', async () => {
    // 🪤 It used to say "Drawing…" while loading a list of models on a settings
    // page: the generation label, borrowed because it was the nearest string.
    let release: (v: unknown) => void = () => {};
    mockMnemo.forge.catalogue.mockReturnValue(new Promise(r => { release = r; }));
    await mount();
    expect(screen.getByText('Loading the models…')).toBeInTheDocument();
    expect(screen.queryByText(/Drawing/)).not.toBeInTheDocument();
    await act(async () => { release({ success: true, data: CATALOGUE }); });
  });

  it('offers a way out of a failure instead of a dead line', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: false, error: 'no_engine' });
    await mount();
    const retry = screen.getByRole('button', { name: 'Retry' });
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: CATALOGUE });
    await act(async () => { fireEvent.click(retry); });
    expect(screen.getByText('Illustration')).toBeInTheDocument();
  });
});

describe('browsing by category', () => {
  it('shows a heading for every category that has a model', async () => {
    await mount();
    expect(screen.getByText('Illustration')).toBeInTheDocument();
    expect(screen.getByText('Photographic')).toBeInTheDocument();
    expect(screen.getByText('Fast, less detail')).toBeInTheDocument();
    expect(screen.getByText('Top tier, for a workstation')).toBeInTheDocument();
  });

  it('shows no heading for a category with nothing in it', async () => {
    // An empty heading reads as a broken filter.
    await mount();
    expect(screen.queryByText('Anime and manga')).not.toBeInTheDocument();
  });

  it('counts what is under each heading', async () => {
    await mount();
    expect(screen.getAllByText('1').length).toBeGreaterThan(0);
  });
});

describe('the suggestion', () => {
  it('marks the row the panel recommends', async () => {
    await mount();
    expect(screen.getByText('suggested')).toBeInTheDocument();
  });

  it('says nothing on a model already downloaded', async () => {
    // Suggesting what is already on disk is noise on the one row that needs none.
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...CATALOGUE, models: CATALOGUE.models.map(m => (m.id === 'small' ? { ...m, ready: true } : m)) },
    });
    await mount();
    expect(screen.queryByText('suggested')).not.toBeInTheDocument();
  });
});

describe('sorting', () => {
  it('flattens the list, headings and all', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'For this machine' }));
    expect(screen.queryByText('Illustration')).not.toBeInTheDocument();
    // …and the category follows each row instead, so the information stays.
    expect(screen.getByText(/Illustration/)).toBeInTheDocument();
  });

  it('puts what this machine runs best at the top', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'For this machine' }));
    const rows = screen.getByTestId('local-engine-panel').textContent ?? '';
    expect(rows.indexOf('Small One')).toBeLessThan(rows.indexOf('Big One'));
    // The one it cannot load sinks to the bottom rather than disappearing.
    expect(rows.indexOf('Big One')).toBeLessThan(rows.indexOf('Huge One'));
  });

  it('puts the distilled family first when asked for speed', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Fastest' }));
    const rows = screen.getByTestId('local-engine-panel').textContent ?? '';
    expect(rows.indexOf('Quick One')).toBeLessThan(rows.indexOf('Small One'));
  });

  it('puts the heaviest first when asked for quality, except what will not load', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Best quality' }));
    const rows = screen.getByTestId('local-engine-panel').textContent ?? '';
    expect(rows.indexOf('Big One')).toBeLessThan(rows.indexOf('Small One'));
    expect(rows.indexOf('Big One')).toBeLessThan(rows.indexOf('Huge One'));
  });

  it('remembers the choice across a remount', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Fastest' }));
    cleanup();
    await mount();
    expect(screen.getByRole('button', { name: 'Fastest' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('falls back to the categories when the stored sort is nonsense', async () => {
    localStorage.setItem('mnemo_studio_model_sort', 'by-vibes');
    await mount();
    expect(screen.getByText('Illustration')).toBeInTheDocument();
  });
});

describe('a job that outlived the panel', () => {
  it('adopts the download the HOST says is running, on a fresh mount', async () => {
    // 🚨 The field bug: a download of gigabytes is exactly what a person walks
    // away from. The panel kept "which model" in its own state, so coming back
    // showed an untouched Download button on a model already at 40 %.
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...CATALOGUE, activeJob: { kind: 'model', modelId: 'big', pct: 40, stage: '2.8/7.1 GB' } },
    });
    await mount();
    expect(screen.getByText('40% · 2.8/7.1 GB')).toBeInTheDocument();
  });

  it('says why the other rows cannot start, rather than greying them out', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...CATALOGUE, activeJob: { kind: 'model', modelId: 'big', pct: 40 } },
    });
    await mount();
    const others = screen.getAllByText('Download');
    expect(others.length).toBeGreaterThan(0);
    for (const label of others) {
      expect(label.closest('button')).toBeDisabled();
      expect(label.closest('button')?.getAttribute('title')).toContain('One job at a time');
    }
  });

  it('shows a download that DIED as interrupted, with a retry on its own row', async () => {
    // 🚨 The error used to land on a component that had unmounted, so a
    // download that died at 17:47 came back looking like one nobody started.
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: {
        ...CATALOGUE,
        lastFailure: { kind: 'model', modelId: 'big', error: 'terminated', at: 1 },
      },
    });
    await mount();
    expect(screen.getByText('Download interrupted')).toBeInTheDocument();
    const retry = screen.getByText('Retry').closest('button');
    expect(retry?.getAttribute('title')).toBe('terminated');
    // Every other row is still an ordinary download.
    expect(screen.getAllByText('Download').length).toBe(CATALOGUE.models.length - 1);
  });

  it('does not dress a running job as a failure', async () => {
    // A failure kept from last time must not shout over a job in flight.
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: {
        ...CATALOGUE,
        activeJob: { kind: 'model', modelId: 'big', pct: 5 },
        lastFailure: { kind: 'model', modelId: 'big', error: 'terminated', at: 1 },
      },
    });
    await mount();
    expect(screen.queryByText('Download interrupted')).not.toBeInTheDocument();
    expect(screen.queryByText('terminated')).not.toBeInTheDocument();
  });
});

describe('inside the studio, where a board needs the room', () => {
  const ready = {
    ...CATALOGUE,
    models: CATALOGUE.models.map(m => (m.id === 'small' ? { ...m, ready: true } : m)),
  };

  it('leaves the list open while there is nothing on this machine yet', async () => {
    // Folding away the only thing to DO would hide the whole point of the panel.
    await mountInStudio();
    expect(screen.getByText('Big One')).toBeInTheDocument();
  });

  it('folds itself once the machine can actually draw', async () => {
    // 🚨 The field bug: sixteen rows with no ceiling and no shrink pushed the
    // board AND the prompt bar out of the widget.
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: ready });
    await mountInStudio();
    expect(screen.queryByText('Big One')).not.toBeInTheDocument();
    expect(screen.getByText('1 ready')).toBeInTheDocument();
  });

  it('opens on a click, and the choice outlives the panel', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: ready });
    await mountInStudio();
    fireEvent.click(screen.getByText('Generate on this machine'));
    expect(screen.getByText('Big One')).toBeInTheDocument();
    cleanup();
    await mountInStudio();
    expect(screen.getByText('Big One')).toBeInTheDocument();
  });

  it('caps itself to a SHARE of the studio, and scrolls inside it', async () => {
    // 🚨 rootStyle is a column of height 100% with no overflow: a child taller
    // than its share does not scroll, it PUSHES. That is how the board went to
    // zero height and the prompt bar left the window with no way back.
    await mountInStudio();
    const panel = screen.getByTestId('local-engine-panel');
    // A share, not pixels: the widget is resizable, and 300px is a third of a
    // tall studio and all of a short one.
    expect(panel.style.maxHeight).toContain('%');
    const body = panel.querySelector('div[style*="overflow-y: auto"]') as HTMLElement | null;
    expect(body).toBeTruthy();
    expect(body?.contains(screen.getByText('Big One'))).toBe(true);
  });

  it('does not fold on the settings page, where the page already scrolls', async () => {
    // A panel that scrolls inside a page that scrolls is the opposite problem.
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: ready });
    await mount();
    expect(screen.getByText('Big One')).toBeInTheDocument();
    expect(screen.queryByText('1 ready')).not.toBeInTheDocument();
  });
});

describe('the weights parked in RAM', () => {
  const warm = (over = {}) => ({
    success: true, data: { running: true, loaded: true, residentMb: 3664, ...over },
  });

  it('says nothing while nothing is loaded', async () => {
    // A live sidecar costs a few hundred MB of torch. Only a PIPELINE is worth
    // a control, and the two must not be merged.
    mockMnemo.forge.memory.mockResolvedValue({
      success: true, data: { running: true, loaded: false, residentMb: 320 },
    });
    await mountInStudio();
    expect(screen.queryByText('Release')).not.toBeInTheDocument();
  });

  it('shows what is held, on the fold line, so it is visible folded', async () => {
    mockMnemo.forge.memory.mockResolvedValue(warm());
    await mountInStudio();
    expect(screen.getByText('3.6 GB')).toBeInTheDocument();
    expect(screen.getByText('Release')).toBeInTheDocument();
  });

  it('says "in memory" rather than inventing a zero it could not read', async () => {
    // 🚨 residentMb null is unreadable, not empty. A "0.0 GB" on the one
    // control whose job is to justify itself would be a fabricated figure.
    mockMnemo.forge.memory.mockResolvedValue(warm({ residentMb: null }));
    await mountInStudio();
    expect(screen.getByText('In memory')).toBeInTheDocument();
    expect(screen.queryByText('0.0 GB')).not.toBeInTheDocument();
  });

  it('hands the memory back and re-reads the gauge', async () => {
    mockMnemo.forge.memory.mockResolvedValue(warm());
    await mountInStudio();
    mockMnemo.forge.memory.mockResolvedValue({
      success: true, data: { running: true, loaded: false, residentMb: 300 },
    });
    await act(async () => { fireEvent.click(screen.getByText('Release')); });
    expect(mockMnemo.forge.unload).toHaveBeenCalled();
    expect(screen.queryByText('Release')).not.toBeInTheDocument();
  });

  it('gives up the ready count to show the memory, never both at once', async () => {
    // Two muted numbers on one folded line is a line nobody reads.
    mockMnemo.forge.memory.mockResolvedValue(warm());
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...CATALOGUE, models: CATALOGUE.models.map(m => ({ ...m, ready: true })) },
    });
    await mountInStudio();
    expect(screen.getByText('3.6 GB')).toBeInTheDocument();
    expect(screen.queryByText(/ready$/)).not.toBeInTheDocument();
  });
});

describe('stopping a download, and deleting a model', () => {
  const downloading = {
    ...CATALOGUE,
    activeJob: { kind: 'model', modelId: 'big', pct: 40, stage: '2.8/7.1 GB' },
  };
  const ready = {
    ...CATALOGUE,
    models: CATALOGUE.models.map(m => (m.id === 'small' ? { ...m, ready: true } : m)),
  };

  it('offers Stop only on the row that is actually running', async () => {
    // A stop button on a model nobody is fetching is a control that does
    // nothing, on every row of a list of sixteen.
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: downloading });
    await mountInStudio();
    expect(screen.getAllByLabelText('Stop')).toHaveLength(1);
  });

  it('asks the host to stop, and says the bytes are kept', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: downloading });
    await mountInStudio();
    const stop = screen.getByLabelText('Stop');
    expect(stop.getAttribute('title')).toContain('resumes where it left off');
    await act(async () => { fireEvent.click(stop); });
    expect(mockMnemo.forge.cancel).toHaveBeenCalled();
  });

  it('shows a stopped download as stopped, and offers to RESUME — not retry', async () => {
    // 🚨 Same half-downloaded model as a failure, same button, but one is the
    // app reporting a problem and the other is it remembering an instruction.
    // Showing a cancel in red argues with the user who asked for it.
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true, data: { ...CATALOGUE, cancelledModel: 'big' },
    });
    await mountInStudio();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
    expect(screen.getByText('Resume')).toBeInTheDocument();
    expect(screen.queryByText('Download interrupted')).not.toBeInTheDocument();
    expect(screen.queryByText('Retry')).not.toBeInTheDocument();
  });

  it('never deletes on the first click', async () => {
    // 🚨 Gigabytes do not come back. The first click arms and says so in words.
    // Mounted on the settings host: the studio folds itself the moment a model
    // is ready, which is its own behaviour and would hide the list here.
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: ready });
    await mount();
    await act(async () => { fireEvent.click(screen.getByLabelText('Delete')); });
    expect(mockMnemo.forge.deleteModel).not.toHaveBeenCalled();
    expect(screen.getByText('Delete?')).toBeInTheDocument();
  });

  it('deletes on the second click, and reports what actually came back', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: ready });
    mockMnemo.forge.deleteModel.mockResolvedValue({ success: true, data: { freedBytes: 4_012_000_000 } });
    await mount();
    await act(async () => { fireEvent.click(screen.getByLabelText('Delete')); });
    await act(async () => { fireEvent.click(screen.getByLabelText('Delete?')); });
    expect(mockMnemo.forge.deleteModel).toHaveBeenCalledWith('small');
    // The size FREED, not the catalogue's estimate of what it should have been.
    expect(await screen.findByText('4.0 GB freed')).toBeInTheDocument();
  });

  it('offers Delete only on a model that is actually here', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: ready });
    await mount();
    expect(screen.getAllByLabelText('Delete')).toHaveLength(1);
  });

  it('will not delete while anything is downloading', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...downloading, models: ready.models },
    });
    await mount();
    expect(screen.getByLabelText('Delete').closest('button')).toBeDisabled();
  });

  it('says why a delete failed instead of pretending it worked', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: ready });
    mockMnemo.forge.deleteModel.mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' });
    await mount();
    await act(async () => { fireEvent.click(screen.getByLabelText('Delete')); });
    await act(async () => { fireEvent.click(screen.getByLabelText('Delete?')); });
    expect(await screen.findByText('ALREADY_RUNNING')).toBeInTheDocument();
  });
});

/**
 * A gated model, and the door beside it (doc 90).
 *
 * The rule these hold: nothing about a gated row may pretend the gate is not
 * there, and the account field may not appear on a catalogue that has no use
 * for it. A credential box with nothing to unlock is a credential box asking
 * for a credential nothing here needs.
 */
describe('a model behind the user\'s own account', () => {
  const gatedCat = {
    ...CATALOGUE,
    hf: { present: false, savedAt: null, seal: 'sealed', tokenUrl: 'https://huggingface.co/settings/tokens' },
    models: [model({ id: 'fluxschnell', label: 'FLUX.1 schnell', category: 'heavy', approxBytes: 33.7e9, fit: 'tight', gated: true })],
  };

  it('does not show the account field when nothing needs it', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...CATALOGUE, hf: { present: false, savedAt: null, seal: 'sealed', tokenUrl: 'x' } },
    });
    await mount();
    expect(screen.queryByTestId('hf-account-row')).toBeNull();
  });

  it('shows the account field as soon as a gated row is on the list', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: gatedCat });
    await mount();
    expect(screen.getByTestId('hf-account-row')).toBeTruthy();
  });

  it('still shows it once connected, even with no gated row left', async () => {
    // Disconnecting has to stay reachable; a stored token with no visible way
    // to remove it is a credential the user cannot take back.
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...CATALOGUE, hf: { present: true, savedAt: 1, seal: 'sealed', tokenUrl: 'x' } },
    });
    await mount();
    expect(screen.getByTestId('hf-account-row')).toBeTruthy();
  });

  it('disables the download and SAYS why, rather than going quietly grey', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: gatedCat });
    await mount();
    expect(screen.getByText('Download').closest('button')).toBeDisabled();
    expect(screen.getByText('Needs your Hugging Face account')).toBeTruthy();
  });

  it('lets the same row download once an account is connected', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: { ...gatedCat, hf: { ...gatedCat.hf, present: true, savedAt: 1 } },
    });
    await mount();
    expect(screen.getByText('Download').closest('button')).not.toBeDisabled();
    expect(screen.queryByText('Needs your Hugging Face account')).toBeNull();
  });
});

describe('reaching the licence itself', () => {
  it('offers the model page on a gated row, connected or not', async () => {
    // 🚨 The 403 ("your token works, the licence is not accepted") arrives
    // AFTER connecting, so the way to fix it cannot be hidden behind being
    // disconnected. Connecting is only half a gate.
    for (const present of [false, true]) {
      cleanup();
      mockMnemo.forge.catalogue.mockResolvedValue({
        success: true,
        data: {
          ...CATALOGUE,
          hf: { present, savedAt: null, seal: 'sealed', tokenUrl: 'x' },
          models: [model({ id: 'g', repo: 'black-forest-labs/FLUX.1-schnell', label: 'G', gated: true })],
        },
      });
      await mount();
      await act(async () => {
        fireEvent.click(screen.getByLabelText("Open this model's page on Hugging Face"));
      });
      expect(mockMnemo.openExternal)
        .toHaveBeenCalledWith('https://huggingface.co/black-forest-labs/FLUX.1-schnell');
      vi.clearAllMocks();
      mockMnemo.forge.catalogue.mockResolvedValue({ success: true, data: CATALOGUE });
    }
  });

  it('does not put it on an ungated row', async () => {
    await mount();
    expect(screen.queryByLabelText("Open this model's page on Hugging Face")).toBeNull();
  });
});
