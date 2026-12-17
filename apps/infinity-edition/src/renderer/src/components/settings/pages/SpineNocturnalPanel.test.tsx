// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineNocturnalPanel.test.tsx — the four buttons that could do nothing.
 *
 * Save, Run now, Approve and Dismiss all called an `ipcMain.handle` and read
 * the answer as `if (res.success) …` with no else. Those handlers report a
 * refusal as `{ success: false }` and never throw, so a config that would not
 * write, a run that would not start and a proposal that would not be approved
 * all ended identically: the button un-spun, the screen did not move, and the
 * next visit disagreed with what the human thought they had done.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SpineNocturnalPanel from './SpineNocturnalPanel';

const getConfig = vi.mocked(window.mnemo.nocturnal.getConfig);
const setConfig = vi.mocked(window.mnemo.nocturnal.setConfig);
const runNow = vi.mocked(window.mnemo.nocturnal.runNow);
const nocturnalStatus = vi.mocked(window.mnemo.nocturnal.status);
const proposals = vi.mocked(window.mnemo.spineStudio.proposals);
const approveProposal = vi.mocked(window.mnemo.spineStudio.approveProposal);
const dismissProposal = vi.mocked(window.mnemo.spineStudio.dismissProposal);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const CONFIG = { enabled: false, model: 'local', startHour: 2, endHour: 6 };

async function panel(pending: unknown[] = []): Promise<void> {
  getConfig.mockResolvedValue({ success: true, data: CONFIG } as never);
  proposals.mockResolvedValue({ success: true, data: pending } as never);
  nocturnalStatus.mockResolvedValue({
    success: true, data: { pending: pending.length, lastRunAt: null, busy: false },
  } as never);
  render(<SpineNocturnalPanel />);
  await waitFor(() => expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument());
}

describe('SpineNocturnalPanel', () => {
  it('says why the config was not saved', async () => {
    await panel();
    setConfig.mockResolvedValue({ success: false, error: 'CONFIG_LOCKED' } as never);

    await userEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() =>
      expect(screen.getByTestId('nocturnal-action-error')).toHaveTextContent('CONFIG_LOCKED'));
  });

  it('says why a run did not start', async () => {
    await panel();
    runNow.mockResolvedValue({ success: false, error: 'NO_MODEL' } as never);

    await userEvent.click(screen.getByRole('button', { name: /run now/i }));

    await waitFor(() =>
      expect(screen.getByTestId('nocturnal-action-error')).toHaveTextContent('NO_MODEL'));
  });

  it('says why a proposal was not approved, and leaves it in the inbox', async () => {
    await panel([{ id: 'p1', label: 'Recipes', parentNature: 'IDEA', size: 12 }]);
    approveProposal.mockResolvedValue({ success: false, error: 'PARENT_GONE' } as never);

    await userEvent.click(screen.getByRole('button', { name: /approve/i }));

    await waitFor(() =>
      expect(screen.getByTestId('nocturnal-action-error')).toHaveTextContent('PARENT_GONE'));
    expect(screen.getByText('Recipes')).toBeInTheDocument();
  });

  it('names the nature a proposal sits under, never its raw id (SPINE-8)', async () => {
    await panel([{ id: 'p1', label: 'Recipes', parentNature: 'THOUGHT', size: 12 }]);
    expect(await screen.findByText('under Thought')).toBeInTheDocument();
    expect(screen.queryByText(/THOUGHT/)).not.toBeInTheDocument();
  });

  it('tells its host how many proposals wait, on reading and after an approval (SPINE-8)', async () => {
    getConfig.mockResolvedValue({ success: true, data: CONFIG } as never);
    proposals.mockResolvedValue({ success: true, data: [{ id: 'p1', label: 'Recipes', parentNature: 'IDEA', size: 12 }] } as never);
    nocturnalStatus.mockResolvedValue({ success: true, data: { pending: 1, lastRunAt: null, busy: false } } as never);
    approveProposal.mockResolvedValue({ success: true, data: { tree: [], pending: [] } } as never);
    const onPending = vi.fn();
    render(<SpineNocturnalPanel onPending={onPending} />);

    await waitFor(() => expect(onPending).toHaveBeenLastCalledWith(1));
    await userEvent.click(await screen.findByRole('button', { name: /approve/i }));
    await waitFor(() => expect(onPending).toHaveBeenLastCalledWith(0));
  });

  it('the status line counts what still waits after each answer, as the inbox does (review F6)', async () => {
    const RECIPES = { id: 'p1', label: 'Recipes', parentNature: 'IDEA', size: 12 };
    const TRAVEL = { id: 'p2', label: 'Travel', parentNature: 'IDEA', size: 3 };
    await panel([RECIPES, TRAVEL]);
    expect(screen.getByTestId('nocturnal-status')).toHaveTextContent('2 pending');

    approveProposal.mockResolvedValueOnce({ success: true, data: { tree: [], pending: [TRAVEL] } } as never);
    await userEvent.click(screen.getAllByRole('button', { name: /approve/i })[0]!);
    await waitFor(() => expect(screen.getByTestId('nocturnal-status')).toHaveTextContent('1 pending'));

    dismissProposal.mockResolvedValueOnce({ success: true, data: { pending: [] } } as never);
    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    await waitFor(() => expect(screen.getByTestId('nocturnal-status')).toHaveTextContent('0 pending'));
  });

  it('says nothing when the save landed', async () => {
    await panel();
    setConfig.mockResolvedValue({ success: true, data: CONFIG } as never);

    await userEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(setConfig).toHaveBeenCalled());
    expect(screen.queryByTestId('nocturnal-action-error')).not.toBeInTheDocument();
  });
});

describe("SpineNocturnalPanel — Run now with the chat's model", () => {
  const SPONSORED = { kind: 'sponsored', model: 'gemini-3.5-flash', tier: 'deep', hybrid: false };

  async function chatPanel(): Promise<void> {
    getConfig.mockResolvedValue({ success: true, data: { ...CONFIG, runNowRoute: 'chat' } } as never);
    proposals.mockResolvedValue({ success: true, data: [] } as never);
    nocturnalStatus.mockResolvedValue({
      success: true, data: { pending: 0, lastRunAt: null, busy: false, progress: null, stopping: false, chatRoute: SPONSORED },
    } as never);
    render(<SpineNocturnalPanel />);
    await waitFor(() => expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument());
  }

  it('shows how many calls would leave before anything is sent, and Send hands back that count', async () => {
    await chatPanel();
    runNow.mockResolvedValueOnce({
      success: true,
      data: { added: 0, reason: 'confirm', pending: 0, confirm: { id: 'c1', calls: 4, protectedKept: 1, route: SPONSORED } },
    } as never);

    await userEvent.click(screen.getByRole('button', { name: /run now/i }));

    const card = await screen.findByTestId('nocturnal-confirm');
    expect(card).toHaveTextContent('Groups to name: 4');
    expect(card).toHaveTextContent('Mnemosyne credits');
    expect(card).toHaveTextContent('kept under their computed name: 1');
    expect(runNow).toHaveBeenCalledTimes(1);
    expect(runNow.mock.calls[0]?.[0]).toBeUndefined();

    runNow.mockResolvedValueOnce({
      success: true,
      data: { added: 5, reason: 'ok', pending: 5, clusters: 5, named: 3, cost: { calls: 4, usd: null, floor: false } },
    } as never);
    await userEvent.click(screen.getByTestId('nocturnal-confirm-send'));

    await waitFor(() => expect(runNow).toHaveBeenCalledWith({ confirm: 'c1' }));
    // 🎭 An unpriced run reads « — », never $0.
    const result = await screen.findByTestId('nocturnal-result');
    expect(result).toHaveTextContent('Cost: —');
    expect(result).not.toHaveTextContent('$0');
    expect(screen.queryByTestId('nocturnal-confirm')).not.toBeInTheDocument();
  });

  it('picking the model for "Run now" saves it at once', async () => {
    await panel();
    setConfig.mockResolvedValue({ success: true, data: { ...CONFIG, runNowRoute: 'chat' } } as never);

    await userEvent.click(screen.getByTestId('nocturnal-runnow-chat'));

    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ runNowRoute: 'chat' }));
    expect(screen.getByTestId('nocturnal-runnow-chat')).toHaveAttribute('aria-pressed', 'true');
  });
});
