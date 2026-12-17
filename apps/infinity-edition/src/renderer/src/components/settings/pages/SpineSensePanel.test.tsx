// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineSensePanel — the CABLE, not the pieces.
 *
 * The sorter itself is unit-tested in core-engine. What this pins is the wiring
 * the units cannot see, and one bug in particular: `spine:llmScan:start`
 * resolves its vault by NAME (core vaultName or displayName), while every vault
 * list in the renderer is keyed by id. Passing the id would fail with
 * `Vault "…" is not mounted` for every user, with all unit tests green.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SpineSensePanel from './SpineSensePanel';
import { OPEN_SETTINGS_EVENT, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

const listVaults = vi.fn();
const spineStats = vi.fn();
const llmScanStart = vi.fn();
const llmScanStatus = vi.fn();
const llmScanStop = vi.fn();

/** The shape `spine:llmScan:status` returns, with sane zeros. */
const snapshot = (over: Record<string, unknown> = {}) => ({
  success: true,
  data: {
    running: false, vault: 'Notes', error: null,
    startedAt: '2026-09-01T10:00:00Z', finishedAt: '2026-09-01T10:01:00Z',
    stats: {
      scanned: 0, total: 0, updated: 0, createdSubspines: [],
      failedBatches: 0, refused: 0, refusedExamples: [],
    },
    ...over,
  },
});

beforeEach(() => {
  listVaults.mockReset().mockResolvedValue({
    success: true,
    vaults: [
      { id: 'ws-notes',   name: 'Notes',   state: 'ACTIVE',    chronicleCount: 10 },
      { id: 'ws-old',     name: 'Archive', state: 'SUSPENDED', chronicleCount: 3 },
    ],
  });
  spineStats.mockReset().mockResolvedValue({
    success: true,
    stats: [{ spine_type: 'SESSION', total: 42, vectorized: 42 }],
  });
  llmScanStart.mockReset().mockResolvedValue({ success: true });
  llmScanStatus.mockReset().mockResolvedValue({ success: true, data: null });
  llmScanStop.mockReset().mockResolvedValue({ success: true });
  (window as unknown as { mnemo: unknown }).mnemo = {
    conversation: { listVaults },
    vault: { spineStats },
    spineStudio: { llmScanStart, llmScanStatus, llmScanStop },
  };
});

describe('SpineSensePanel — the door exists and reaches the sorter', () => {
  it('offers only ACTIVE vaults — the handler refuses any other', async () => {
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
    expect(screen.getByRole('option', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Archive' })).not.toBeInTheDocument();
  });

  it('opens on the vault that HAS conversation memory to sort, never on an empty app sandbox (18/10)', async () => {
    listVaults.mockResolvedValue({
      success: true,
      vaults: [
        { id: 'ws-app', name: 'app-mnemosyne-plugins-ariadne', state: 'ACTIVE', chronicleCount: 0 },
        { id: 'ws-code', name: 'Code', state: 'ACTIVE', chronicleCount: 29000 },
        { id: 'ws-conv', name: 'Conversations', state: 'ACTIVE', chronicleCount: 275 },
      ],
    });
    spineStats.mockImplementation(async (id: string) => ({
      success: true,
      stats: [{ spine_type: 'SESSION', total: id === 'ws-conv' ? 30 : 0, vectorized: 0 }],
    }));
    render(<SpineSensePanel />);
    await waitFor(() => expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('ws-conv'));
    // The sandbox is listed after the person's vaults, and never counted (it holds nothing).
    const names = screen.getAllByRole('option').map(o => o.textContent);
    expect(names.indexOf('app-mnemosyne-plugins-ariadne')).toBe(names.length - 1);
    expect(spineStats).not.toHaveBeenCalledWith('ws-app');
  });

  it('between two vaults of the person with memory to sort, opens on the bigger one', async () => {
    listVaults.mockResolvedValue({
      success: true,
      vaults: [
        { id: 'ws-a', name: 'Alpha', state: 'ACTIVE', chronicleCount: 10 },
        { id: 'ws-z', name: 'Zeta', state: 'ACTIVE', chronicleCount: 5000 },
      ],
    });
    spineStats.mockResolvedValue({ success: true, stats: [{ spine_type: 'SESSION', total: 3, vectorized: 0 }] });
    render(<SpineSensePanel />);
    await waitFor(() => expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('ws-z'));
  });

  it('says how many memories the button will read, from the real count', async () => {
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('button', { name: /42/ })).toBeInTheDocument());
  });

  it('🚨 starts the scan with the vault NAME, never its id', async () => {
    render(<SpineSensePanel />);
    const button = await screen.findByRole('button', { name: /42/ });
    await userEvent.click(button);
    await waitFor(() => expect(llmScanStart).toHaveBeenCalledTimes(1));
    expect(llmScanStart).toHaveBeenCalledWith({ vault: 'Notes' });
    expect(llmScanStart).not.toHaveBeenCalledWith(expect.objectContaining({ vault: 'ws-notes' }));
  });

  it('refuses to start on an empty bucket instead of billing a call for nothing', async () => {
    spineStats.mockResolvedValue({ success: true, stats: [{ spine_type: 'SESSION', total: 0, vectorized: 0 }] });
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
    // By its name: the model line under it carries a « Change » link (review of SPINE-9).
    const button = screen.getByRole('button', { name: /Sort/ });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(llmScanStart).not.toHaveBeenCalled();
  });

  it('shows a dash, never 0, while nobody has measured the bucket', async () => {
    // A count that failed to load is an UNKNOWN. Printing 0 would assert the
    // bucket is empty, which is exactly the claim nobody made.
    spineStats.mockResolvedValue({ success: false, error: 'nope' });
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
    expect(screen.getByText(/—/)).toBeInTheDocument();
  });

  it('says the call is metered BEFORE it is made', async () => {
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
    expect(screen.getByText(/8/)).toBeInTheDocument();
  });

  // 2026-11-14 audit, SPINE-9: « the chosen model » was never named, nor where it is chosen.
  it('names the model the sort calls, local or cloud, and where it is chosen (SPINE-9)', async () => {
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.tasks = {
      getRouting: vi.fn().mockResolvedValue({ success: true, data: {
        tasks: {}, localModels: [{ id: 'qwen3-4b', label: 'Qwen3 4B', ready: true }],
        resolved: [{ id: 'spine.sort', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen3-4b', mode: 'local' }],
      } }),
    };
    render(<SpineSensePanel />);
    expect(await screen.findByTestId('spine-sort-model')).toHaveTextContent('Uses Qwen3 4B (local) for “Spine sorting”. Chosen in Dream › Models.');
  });

  // Review of SPINE-9: the line said where the model is chosen, with no way there.
  it('« Change » opens Settings › Dream, where that model is chosen', async () => {
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.tasks = {
      getRouting: vi.fn().mockResolvedValue({ success: true, data: {
        tasks: {}, localModels: [{ id: 'qwen3-4b', label: 'Qwen3 4B', ready: true }],
        resolved: [{ id: 'spine.sort', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen3-4b', mode: 'local' }],
      } }),
    };
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    try {
      render(<SpineSensePanel />);
      const line = await screen.findByTestId('spine-sort-model');
      await userEvent.click(within(line).getByRole('button', { name: 'Change' }));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(consumeSettingsDeepLink()).toEqual({ page: 'dream' });
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
      consumeSettingsDeepLink();
    }
  });
});

describe('SpineSensePanel — a run that moved nothing says so', () => {
  it('reports refusals next to the filed count, with their reasons', async () => {
    llmScanStatus.mockResolvedValue(snapshot({
      running: false,
      stats: {
        scanned: 8, total: 8, updated: 0, createdSubspines: [],
        failedBatches: 0, refused: 8,
        refusedExamples: ['unknown id "SHOPPING"', 'the model left it in SESSION'],
      },
    }));
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByText(/unknown id "SHOPPING"/)).toBeInTheDocument());
    expect(screen.getByText(/the model left it in SESSION/)).toBeInTheDocument();
  });

  it('surfaces a scan already running, started from somewhere else', async () => {
    llmScanStatus.mockResolvedValue(snapshot({
      running: true, vault: 'Journal', finishedAt: null,
      stats: {
        scanned: 4, total: 20, updated: 3, createdSubspines: ['RESTAURANT_EQUIPMENT'],
        failedBatches: 0, refused: 1, refusedExamples: [],
      },
    }));
    render(<SpineSensePanel />);
    // Two different sentences, and both earn their place: one says the machine
    // is busy on ANOTHER vault, the other reports that job's real progress.
    await waitFor(() => expect(screen.getByText(/already running on Journal/)).toBeInTheDocument());
    expect(screen.getByText(/Journal: 4 of 20 read \(20%\), 3 filed\./)).toBeInTheDocument();
    // Start is gone while a job is live, so nothing can queue a second one.
    expect(screen.queryByRole('button', { name: /Sort/ })).not.toBeInTheDocument();
    expect(llmScanStart).not.toHaveBeenCalled();
  });

  it('refreshes the taxonomy once a run has finished', async () => {
    const onDone = vi.fn();
    llmScanStatus.mockResolvedValue(snapshot());
    render(<SpineSensePanel onDone={onDone} />);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('does not call onDone while the job is still running', async () => {
    const onDone = vi.fn();
    llmScanStatus.mockResolvedValue(snapshot({ running: true, finishedAt: null }));
    render(<SpineSensePanel onDone={onDone} />);
    await waitFor(() => expect(llmScanStatus).toHaveBeenCalled());
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('SpineSensePanel — the three states, and the cleanup', () => {
  it('says it could not load the vault list, and offers a retry', async () => {
    listVaults.mockResolvedValue({ success: false, vaults: [], error: 'boom' });
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('button')).toBeInTheDocument());
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('says so when there is no active vault, rather than showing a dead control', async () => {
    listVaults.mockResolvedValue({ success: true, vaults: [{ id: 'x', name: 'X', state: 'SUSPENDED', chronicleCount: 0 }] });
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument());
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('stops polling on unmount — rule 10, a listener with no cleanup', async () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<SpineSensePanel />);
      await vi.advanceTimersByTimeAsync(25_000);
      const callsWhileMounted = llmScanStatus.mock.calls.length;
      expect(callsWhileMounted).toBeGreaterThan(1);
      unmount();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(llmScanStatus.mock.calls.length).toBe(callsWhileMounted);
    } finally {
      vi.useRealTimers();
    }
  });

  it('polls slowly when idle — the page can sit open for hours', async () => {
    vi.useFakeTimers();
    try {
      render(<SpineSensePanel />);
      // One tick on mount, then the 10s cadence: three calls in 25s, not twenty.
      await vi.advanceTimersByTimeAsync(25_000);
      expect(llmScanStatus.mock.calls.length).toBeLessThanOrEqual(4);
      expect(llmScanStatus.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('polls fast while a job is live, so its counters actually move', async () => {
    llmScanStatus.mockResolvedValue(snapshot({ running: true, finishedAt: null }));
    vi.useFakeTimers();
    try {
      render(<SpineSensePanel />);
      await vi.advanceTimersByTimeAsync(12_000);
      // At 1.2s the same window carries roughly ten ticks, not one.
      expect(llmScanStatus.mock.calls.length).toBeGreaterThan(5);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('SpineSensePanel — real names, three groups (Tony, 18/10)', () => {
  const ROWS = [
    { id: 'ws-clio', name: 'kp-mnemosyne-plugins-mnemo-clio-france', state: 'ACTIVE', chronicleCount: 89, knowledgePack: { appId: 'mnemosyne-plugins/mnemo-clio', pack: 'france' } },
    { id: 'ws-ariadne', name: 'app-mnemosyne-plugins-ariadne', state: 'ACTIVE', chronicleCount: 12, appSandbox: { appId: 'mnemosyne-plugins/ariadne' } },
    { id: 'ws-notes', name: 'Notes', state: 'ACTIVE', chronicleCount: 10 },
  ];
  const getInstalled = vi.fn();

  beforeEach(() => {
    listVaults.mockResolvedValue({ success: true, vaults: ROWS });
    getInstalled.mockReset().mockResolvedValue({
      success: true,
      plugins: [
        { id: 'mnemosyne-plugins/mnemo-clio', manifest: { displayName: 'MnemoClio' } },
        { id: 'mnemosyne-plugins/ariadne', manifest: { displayName: 'Ariadne' } },
      ],
    });
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.plugins = { getInstalled };
  });

  it('shows the apps and packs by their real names, in My vaults / Apps / Memory Packs', async () => {
    const { container } = render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'MnemoClio · france' })).toBeInTheDocument());
    const groups = [...container.querySelectorAll('optgroup')].map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.textContent)]);
    expect(groups).toEqual([
      ['My vaults', ['Notes']],
      ['Apps', ['Ariadne']],
      ['Memory Packs', ['MnemoClio · france']],
    ]);
  });

  it('never opens on a Memory Pack, even the one with the most to sort', async () => {
    spineStats.mockImplementation(async (id: string) => ({
      success: true,
      stats: [{ spine_type: 'SESSION', total: id === 'ws-clio' ? 500 : 0, vectorized: 0 }],
    }));
    render(<SpineSensePanel />);
    await waitFor(() => expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('ws-notes'));
    expect(spineStats).not.toHaveBeenCalledWith('ws-clio');
  });

  it("still sends the vault's raw name to the sorter: the label is only what is shown", async () => {
    render(<SpineSensePanel />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Ariadne' })).toBeInTheDocument());
    await userEvent.selectOptions(screen.getByRole('combobox'), 'ws-ariadne');
    await waitFor(() => expect(screen.getByRole('button', { name: /42/ })).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /42/ }));
    await waitFor(() => expect(llmScanStart).toHaveBeenCalledWith({ vault: 'app-mnemosyne-plugins-ariadne' }));
  });

  it("an app list it could not read keeps the app's id, never an empty or made-up name", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      getInstalled.mockRejectedValue(new Error('boom'));
      render(<SpineSensePanel />);
      await waitFor(() => expect(screen.getByRole('option', { name: 'Mnemo Clio · france' })).toBeInTheDocument());
      expect(screen.getByRole('option', { name: 'Ariadne' })).toBeInTheDocument();
      expect(warn.mock.calls.map(c => c.join(' ')).join('\n')).toMatch(/could not read the apps' names/);
    } finally {
      warn.mockRestore();
    }
  });
});
