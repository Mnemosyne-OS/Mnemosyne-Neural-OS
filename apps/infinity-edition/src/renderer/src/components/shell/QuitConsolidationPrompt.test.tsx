// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QuitConsolidationPrompt.test.tsx — what the "always consolidate" checkbox is
 * allowed to promise, and what the progress line is allowed to claim.
 *
 * Field 2026-09-23: ticking "always" silently swapped the engine. AUTO pins the
 * LOCAL route so a silent close never spends cloud credits, so the same sweep
 * that this modal walks in about 100 s on a cloud route queued up behind a 2B
 * model, the first conversation paying its cold load. Nothing on screen said so
 * and it read as the app hanging.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import QuitConsolidationPrompt from './QuitConsolidationPrompt';
import { mockMnemo } from '../../../../test/setup';

const CONFIG = { promptEnabled: true, auto: false, options: { facts: true, dream: false } };

/** Hands the modal the state TitleBar's close flow would hand it. */
const open = async (over: Record<string, unknown> = {}) => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent('mnemo:quit-consolidate', {
      detail: {
        pending: 3,
        config: CONFIG,
        estimate: { conversations: 3, factsSeconds: 5, dreamSeconds: null },
        ...over,
      },
    }));
  });
};

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe('The "always consolidate" checkbox', () => {
  it('says the silent pass runs local when a local model is ready', async () => {
    await act(async () => { render(<QuitConsolidationPrompt />); });
    await open({ localReady: true });
    expect(screen.getByText(/modèle local|local model/i)).toBeInTheDocument();
  });

  it('says the pass will be deferred when none is ready, rather than implying the cloud', async () => {
    await act(async () => { render(<QuitConsolidationPrompt />); });
    await open({ localReady: false });
    expect(screen.getByText(/reporté au rêve|deferred to the nightly dream/i)).toBeInTheDocument();
  });

  it('claims nothing when nobody asked', async () => {
    // 🎭 `undefined` is not `false`. Telling someone they have no local model
    // when the question was never put is an accusation, not a measurement.
    await act(async () => { render(<QuitConsolidationPrompt />); });
    await open({});
    expect(screen.queryByText(/modèle local|local model/i)).toBeNull();
    expect(screen.queryByText(/reporté au rêve|deferred to the nightly dream/i)).toBeNull();
    // The checkbox itself is still offered: the hint is missing, not the choice.
    expect(screen.getByText(/toujours consolider|always consolidate/i)).toBeInTheDocument();
  });
});

describe('The progress line', () => {
  /**
   * Opens the modal, starts the pass, and returns the progress callback main
   * would push to. The run never settles: this is the state the line describes.
   */
  const openRunning = async () => {
    let push: ((p: unknown) => void) | null = null;
    mockMnemo.quit.onProgress.mockImplementation((cb: (p: unknown) => void) => {
      push = cb;
      return () => { push = null; };
    });
    mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
    await act(async () => { render(<QuitConsolidationPrompt />); });
    await open({ localReady: true });
    const go = screen.getByRole('button', { name: /^consolider$|^consolidate$/i });
    await act(async () => { fireEvent.click(go); });
    return () => push as ((p: unknown) => void) | null;
  };

  afterEach(() => {
    // 🪤 mockMnemo is shared and clearAllMocks does not drop implementations.
    mockMnemo.quit.onProgress.mockReset();
    mockMnemo.quit.onProgress.mockReturnValue(() => {});
    mockMnemo.quit.runConsolidation.mockReset();
    mockMnemo.quit.runConsolidation.mockResolvedValue({ success: true, result: {} });
  });

  it('says it is loading the model, because the step counter cannot move then', async () => {
    const get = await openRunning();
    await act(async () => { get()!({ phase: 'facts', stage: 'model_load', detail: 'qwen35-2b-q4' }); });
    expect(screen.getByText(/chargement du modèle|loading the local model/i)).toBeInTheDocument();
  });

  it('goes back to naming the leg once the weights are in', async () => {
    const get = await openRunning();
    await act(async () => { get()!({ phase: 'facts', stage: 'model_load' }); });
    await act(async () => { get()!({ phase: 'facts', detail: '3/59', lines: ['facts — 3/59 conv-x'] }); });
    expect(screen.queryByText(/chargement du modèle|loading the local model/i)).toBeNull();
    expect(screen.getByText(/consolidation des faits|consolidating facts/i)).toBeInTheDocument();
  });
});
