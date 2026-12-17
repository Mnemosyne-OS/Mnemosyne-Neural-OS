// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AssistantConfirmCard.test.tsx — doc 123 §10.2-10.4: the card asks before a
 * run, a click decides, « ne plus demander » exists only for trustable kinds,
 * and a missing engine is offered, never installed in silence.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AssistantConfirmCard, resetAnsweredRequestsForTests, type AssistantOutcome } from './AssistantConfirmCard';
import { TRUST_STORAGE_KEY, readTrustedKinds } from '../../../lib/assistantDelegate';

const t = (k: string, v?: Record<string, string | number>) => (v?.name ? `${k}:${v.name}` : k);

function makeDoors(opts: { installed?: boolean; running?: boolean } = {}) {
  let installed = opts.installed ?? true;
  return {
    status: vi.fn(async () => ({ success: true, data: { installed, gatewayRunning: installed ? (opts.running ?? true) : null } })),
    gatewayStart: vi.fn(async () => ({ success: true })),
    runStart: vi.fn(async () => ({ success: true, data: { runId: 'run_1', status: 'running' } })),
    managedInstall: vi.fn(async () => { installed = true; return { success: true, data: undefined }; }),
    managedInstallStatus: vi.fn(async () => ({ success: true, data: { running: false, installed: { version: 'x' }, error: null, cancelled: false } })),
  };
}

function renderCard(request: string, doors = makeDoors()) {
  const outcomes: AssistantOutcome[] = [];
  render(
    <AssistantConfirmCard
      name="Irina"
      request={request}
      t={t}
      locale="fr"
      onOutcome={o => outcomes.push(o)}
      doors={doors as never}
    />,
  );
  return { doors, outcomes };
}

describe('AssistantConfirmCard', () => {
  beforeEach(() => { window.localStorage.removeItem(TRUST_STORAGE_KEY); resetAnsweredRequestsForTests(); });

  it('shows what will be done and starts NOTHING before the click', async () => {
    const { doors } = renderCard('cherche les horaires du musée');
    expect(screen.getByText('assistant.willDo:Irina')).toBeTruthy();
    expect(screen.getByText('cherche les horaires du musée')).toBeTruthy();
    await new Promise(r => setTimeout(r, 20));
    expect(doors.status).not.toHaveBeenCalled();
    expect(doors.runStart).not.toHaveBeenCalled();
  });

  it('Valider starts the run with the request as said', async () => {
    const { doors, outcomes } = renderCard('cherche les horaires du musée');
    fireEvent.click(screen.getByText('assistant.validate'));
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(doors.runStart).toHaveBeenCalledWith({ input: 'cherche les horaires du musée', memory: true });
    expect(outcomes[0]?.kind).toBe('started');
  });

  it('Refuser starts nothing', async () => {
    const { doors, outcomes } = renderCard('cherche les horaires du musée');
    fireEvent.click(screen.getByText('assistant.refuse'));
    expect(outcomes).toEqual([{ kind: 'refused' }]);
    expect(doors.runStart).not.toHaveBeenCalled();
  });

  it('the box is offered for a web search, warns when ticked, and is remembered on Valider', async () => {
    const { outcomes } = renderCard('cherche les horaires du musée');
    expect(screen.queryByText('assistant.rememberWarning:Irina')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText('assistant.rememberWarning:Irina')).toBeTruthy();
    fireEvent.click(screen.getByText('assistant.validate'));
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect([...readTrustedKinds()]).toEqual(['web']);
  });

  it('a ticked box with Refuser remembers nothing', () => {
    renderCard('cherche les horaires du musée');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText('assistant.refuse'));
    expect(readTrustedKinds().size).toBe(0);
  });

  it('an action that leaves the machine has no box, and says it will always ask', () => {
    renderCard('envoie un mail à Paul');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText('assistant.alwaysAsks:Irina')).toBeTruthy();
  });

  it('an unknown action has no box either', () => {
    renderCard('range mon bureau');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('a trusted kind skips the question and starts the chain on its own', async () => {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(['web']));
    const { doors, outcomes } = renderCard('cherche les horaires du musée');
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(doors.runStart).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('assistant.validate')).toBeNull();
  });

  it('a sentence from the agent door always asks, even for a trusted kind (doc 149 §18)', async () => {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(['web']));
    const doors = makeDoors();
    render(<AssistantConfirmCard name="Irina" request="cherche les horaires du musée" t={t} locale="fr" onOutcome={() => {}} doors={doors as never} alwaysAsk />);
    expect(screen.getByText('assistant.validate')).toBeTruthy();
    await new Promise(r => setTimeout(r, 20));
    expect(doors.runStart).not.toHaveBeenCalled();
  });

  it('a trusted web search does not make an external one skip', () => {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(['web']));
    renderCard('cherche un hôtel et réserve-le');
    expect(screen.getByText('assistant.validate')).toBeTruthy();
  });

  it('a missing engine is OFFERED: nothing installs until Installer is clicked', async () => {
    const doors = makeDoors({ installed: false });
    const { outcomes } = renderCard('cherche les horaires du musée', doors);
    fireEvent.click(screen.getByText('assistant.validate'));
    await screen.findByText('assistant.install');
    expect(doors.managedInstall).not.toHaveBeenCalled();
    expect(doors.runStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('assistant.later'));
    expect(outcomes).toEqual([{ kind: 'refused' }]);
  });

  it('a gateway refusal is reported with its code, never as started', async () => {
    const doors = makeDoors({ running: false });
    doors.gatewayStart.mockResolvedValue({ success: false, error: 'INSTALL_INCOMPLETE' } as never);
    const { outcomes } = renderCard('cherche les horaires du musée', doors);
    fireEvent.click(screen.getByText('assistant.validate'));
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(outcomes[0]).toMatchObject({ kind: 'failed', error: 'INSTALL_INCOMPLETE' });
    expect(doors.runStart).not.toHaveBeenCalled();
  });
});

describe('AssistantConfirmCard — one request, one run, whatever the remounts', () => {
  beforeEach(() => { window.localStorage.removeItem(TRUST_STORAGE_KEY); resetAnsweredRequestsForTests(); });

  function card(doors: ReturnType<typeof makeDoors>, outcomes: AssistantOutcome[]) {
    return (
      <AssistantConfirmCard
        name="Irina" request="cherche les horaires du musée" requestId={42}
        t={t} locale="fr" onOutcome={o => outcomes.push(o)} doors={doors as never}
      />
    );
  }

  it('a card remounted AFTER the start shows its last line, never the question', async () => {
    const doors = makeDoors();
    const outcomes: AssistantOutcome[] = [];
    const first = render(card(doors, outcomes));
    fireEvent.click(screen.getByText('assistant.validate'));
    await waitFor(() => expect(outcomes).toHaveLength(1));
    first.unmount();
    render(card(doors, outcomes));
    expect(screen.queryByText('assistant.validate')).toBeNull();
    expect(screen.getByText('assistant.started:Irina')).toBeTruthy();
    await new Promise(r => setTimeout(r, 20));
    expect(doors.runStart).toHaveBeenCalledTimes(1);
  });

  it('a card remounted DURING the start waits for it, starts nothing, and gets the outcome', async () => {
    const doors = makeDoors();
    let release: () => void = () => {};
    doors.runStart.mockImplementation(() => new Promise(res => { release = () => res({ success: true, data: { runId: 'run_1', status: 'running' } }); }));
    const firstOutcomes: AssistantOutcome[] = [];
    const secondOutcomes: AssistantOutcome[] = [];
    const first = render(card(doors, firstOutcomes));
    fireEvent.click(screen.getByText('assistant.validate'));
    await waitFor(() => expect(doors.runStart).toHaveBeenCalledTimes(1));
    first.unmount();
    render(card(doors, secondOutcomes));
    expect(screen.queryByText('assistant.validate')).toBeNull();
    release();
    await waitFor(() => expect(secondOutcomes).toHaveLength(1));
    expect(secondOutcomes[0]?.kind).toBe('started');
    expect(firstOutcomes).toHaveLength(0);
    expect(doors.runStart).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText('assistant.started:Irina')).toBeTruthy());
  });

  it('starts nothing when every card for the request is gone before the start', async () => {
    const doors = makeDoors();
    let ready: () => void = () => {};
    doors.status.mockImplementation(() => new Promise(res => { ready = () => res({ success: true, data: { installed: true, gatewayRunning: true } }); }));
    const outcomes: AssistantOutcome[] = [];
    const first = render(card(doors, outcomes));
    fireEvent.click(screen.getByText('assistant.validate'));
    await waitFor(() => expect(doors.status).toHaveBeenCalled());
    first.unmount();
    ready();
    await new Promise(r => setTimeout(r, 30));
    expect(doors.runStart).not.toHaveBeenCalled();
  });
});
