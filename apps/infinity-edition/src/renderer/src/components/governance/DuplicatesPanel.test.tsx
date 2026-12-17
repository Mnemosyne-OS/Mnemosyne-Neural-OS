// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DuplicatesPanel.test.tsx — Governance Layer arbitration UI.
 * Covers the 3 states (loading→data, empty, error) and the "source of truth" action.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import DuplicatesPanel from './DuplicatesPanel';
import { mockMnemo } from '../../../../test/setup';

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

const clusterReport = {
  clusters: [{
    key: 'modelHandlers.ts',
    signal: 'semantic' as const,
    members: [
      { id: 1, filePath: 'apps/infinity-edition/src/main/ipc/modelHandlers.ts', vaultId: 'dev', displayName: 'DEV', updatedAt: '2026-06-09T18:00:00Z', simInCluster: 0.94 },
      { id: 2, filePath: 'apps/infinity-development/src/main/ipc/modelHandlers.ts', vaultId: 'dev', displayName: 'DEV', updatedAt: '2026-05-29T18:00:00Z', simInCluster: 0.94 },
    ],
  }],
};

describe('DuplicatesPanel', () => {
  it('renders detected clusters (data state)', async () => {
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: clusterReport });
    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getAllByText('modelHandlers.ts')[0]).toBeInTheDocument());
    // the canonical-hint copy's directory is shown (single text node)
    expect(screen.getByText('apps/infinity-edition/src/main/ipc')).toBeInTheDocument();
  });

  it('shows the empty state when no duplicates', async () => {
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: { clusters: [] } });
    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getByText(/no duplicates/i)).toBeInTheDocument());
  });

  it('shows the error state on failure', async () => {
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: false, error: 'boom' });
    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getByText(/could not load/i)).toBeInTheDocument());
  });

  it('records the source of truth when the user marks a member canonical', async () => {
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: clusterReport });
    mockMnemo.governance.setRelation.mockResolvedValueOnce({ success: true });
    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getAllByText('modelHandlers.ts')[0]).toBeInTheDocument());

    const buttons = screen.getAllByRole('button', { name: /source of truth/i });
    const firstButton = buttons[0];
    if (!firstButton) throw new Error('expected at least one "source of truth" button');
    await act(async () => { fireEvent.click(firstButton); });

    expect(mockMnemo.governance.setRelation).toHaveBeenCalledWith('dev', expect.objectContaining({
      filePath: 'apps/infinity-edition/src/main/ipc/modelHandlers.ts',
      clusterKey: 'modelHandlers.ts',
      relationType: 'canonical',
    }));
  });

  it('runs auto-analysis and applies the LLM proposal (human ratifies)', async () => {
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: clusterReport });
    mockMnemo.governance.analyzeCluster.mockResolvedValueOnce({
      success: true,
      data: {
        notDuplicate: false,
        canonicalPath: 'apps/infinity-edition/src/main/ipc/modelHandlers.ts',
        summary: 'edition copy is the most complete and recent',
        members: [
          { filePath: 'apps/infinity-edition/src/main/ipc/modelHandlers.ts', relation: 'canonical', confidence: 0.9, reason: 'most recent + complete' },
          { filePath: 'apps/infinity-development/src/main/ipc/modelHandlers.ts', relation: 'stale', confidence: 0.8, reason: 'older fork' },
        ],
      },
    });
    mockMnemo.governance.setRelation.mockResolvedValue({ success: true });
    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getAllByText('modelHandlers.ts')[0]).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /auto-analyze/i })); });
    await waitFor(() => expect(screen.getByText(/most complete and recent/i)).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /apply proposal/i })); });
    expect(mockMnemo.governance.setRelation).toHaveBeenCalledWith('dev', expect.objectContaining({
      filePath: 'apps/infinity-edition/src/main/ipc/modelHandlers.ts',
      relationType: 'canonical',
      decidedBy: 'auto',
    }));
  });

  it('applies the proposal to every member even when one setRelation call rejects', async () => {
    // 🚨 A rejecting IPC call for one member must not silently abort the rest of
    // the verdict — an unguarded await in the loop used to do exactly that, with
    // nothing logged and every member after the failure left unruled.
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: clusterReport });
    mockMnemo.governance.analyzeCluster.mockResolvedValueOnce({
      success: true,
      data: {
        notDuplicate: false,
        canonicalPath: 'apps/infinity-edition/src/main/ipc/modelHandlers.ts',
        summary: 'edition copy is the most complete and recent',
        members: [
          { filePath: 'apps/infinity-edition/src/main/ipc/modelHandlers.ts', relation: 'canonical', confidence: 0.9, reason: 'most recent + complete' },
          { filePath: 'apps/infinity-development/src/main/ipc/modelHandlers.ts', relation: 'stale', confidence: 0.8, reason: 'older fork' },
        ],
      },
    });
    mockMnemo.governance.setRelation
      .mockRejectedValueOnce(new Error('vault locked'))
      .mockResolvedValueOnce({ success: true });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getAllByText('modelHandlers.ts')[0]).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /auto-analyze/i })); });
    await waitFor(() => expect(screen.getByText(/most complete and recent/i)).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /apply proposal/i })); });

    // Both members were attempted: the second call is not skipped because the
    // first one threw.
    expect(mockMnemo.governance.setRelation).toHaveBeenCalledTimes(2);
    expect(mockMnemo.governance.setRelation).toHaveBeenCalledWith('dev', expect.objectContaining({
      filePath: 'apps/infinity-development/src/main/ipc/modelHandlers.ts',
      relationType: 'stale',
    }));
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
  it('🚨 an analysis that failed with no reason still speaks the UI language', async () => {
    // The fallback was the bare literal 'failed', drawn straight into the analysis
    // card. It is the only sentence a person gets when the auto-analysis refuses,
    // and an English word in a French panel reads as a crash rather than an answer.
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: clusterReport });
    mockMnemo.governance.analyzeCluster.mockResolvedValueOnce({ success: false });
    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getAllByText('modelHandlers.ts')[0]).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /auto-analyze/i })); });

    await waitFor(() => expect(screen.getByText(/Analysis failed, with no reason given/)).toBeInTheDocument());
    expect(screen.queryByText('failed')).toBeNull();
  });
});

/**
 * GOV-4 (2026-11-14): a row showed the folder alone, so two copies in one
 * folder were two identical rows; a group of copies with different names was
 * titled « cluster-7 »; and the ages were English letters written in the code.
 */
describe('DuplicatesPanel — every copy says which file it is (GOV-4)', () => {
  const DAY = 86_400_000;
  const semanticPair = () => ({
    clusters: [{
      key: 'cluster-7',
      signal: 'semantic' as const,
      members: [
        { id: 1, filePath: 'C:/docs/notes/plan-v2.md', vaultId: 'notes', updatedAt: new Date(Date.now() - 3 * DAY).toISOString(), simInCluster: 0.91 },
        { id: 2, filePath: 'C:/docs/notes/plan-final.md', vaultId: 'notes', updatedAt: new Date(Date.now() - 20 * DAY).toISOString(), simInCluster: 0.91 },
      ],
    }],
  });

  it('two names in one folder: each row names its file, the group is titled by the freshest', async () => {
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: semanticPair() });
    await act(async () => { render(<DuplicatesPanel />); });
    // The title and the freshest copy's own row.
    await waitFor(() => expect(screen.getAllByText('plan-v2.md')).toHaveLength(2));
    expect(screen.getByText('plan-final.md')).toBeInTheDocument();
    expect(screen.queryByText('cluster-7')).toBeNull();
    // The whole path is one hover away.
    expect(screen.getByTitle('C:/docs/notes/plan-final.md')).toBeInTheDocument();
  });

  it('ages are words of the app language, not letters written in the code', async () => {
    mockMnemo.governance.getDuplicateClusters.mockResolvedValueOnce({ success: true, data: semanticPair() });
    await act(async () => { render(<DuplicatesPanel />); });
    await waitFor(() => expect(screen.getByText(/3 days ago/)).toBeInTheDocument());
    expect(screen.getByText(/3 weeks ago/)).toBeInTheDocument();
  });
});
