// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatOpsDialog.test.tsx — nothing moves until the button is pressed, what
 * cannot be undone is not pre-ticked, and the verdicts land next to the lines
 * the person read.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChatOpsDialog from './ChatOpsDialog';
import type { ProposedChange, OpsPlanDraft } from './chatOpsPlan';
import type { ApplyReport } from './chatOpsApply';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

const changes: ProposedChange[] = [
  { key: 'c1', kind: 'todoOp', verb: 'complete', subject: 'Appeler la banque', op: { op: 'complete', task: 't1', done: true } },
  { key: 'c2', kind: 'agendaOp', verb: 'editEvent', subject: 'Dentiste', detail: '2026-09-18 15:00', op: { op: 'edit', event: 'e1', start: '2026-09-18 15:00' } },
  { key: 'c3', kind: 'todoOp', verb: 'deleteTask', subject: 'Vieille tâche', destructive: true, op: { op: 'remove', task: 't2', permanent: true } },
];

const draft: OpsPlanDraft = { changes, dropped: 0 };

function mount(over: Partial<React.ComponentProps<typeof ChatOpsDialog>> = {}) {
  const report: ApplyReport = {
    lines: [
      { key: 'c1', ok: true, subject: 'Appeler la banque' },
      { key: 'c2', ok: false, subject: 'Dentiste (reporté)', error: 'EVENT_NOT_FOUND' },
    ],
    applied: 1, failed: 1,
  };
  const onApply = vi.fn(async (_c: ProposedChange[]) => report);
  const onClose = vi.fn();
  render(<ChatOpsDialog draft={draft} request="déplace mon rdv" onApply={onApply} onClose={onClose} t={t} {...over} />);
  return { onApply, onClose };
}

describe('ChatOpsDialog', () => {
  it('shows every change on the body, and writes nothing on its own', () => {
    const { onApply } = mount();
    expect(screen.getByTestId('chat-ops-backdrop').parentElement).toBe(document.body);
    expect(screen.getAllByTestId('chat-ops-change')).toHaveLength(3);
    expect(screen.getByTestId('chat-ops-dialog').textContent).toContain('Appeler la banque');
    expect(screen.getByTestId('chat-ops-dialog').textContent).toContain('déplace mon rdv');
    expect(onApply).not.toHaveBeenCalled();
  });

  it('🚨 does not pre-tick what cannot be undone', () => {
    mount();
    expect((screen.getByTestId('chat-ops-pick-c1') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId('chat-ops-pick-c2') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId('chat-ops-pick-c3') as HTMLInputElement).checked).toBe(false);
    // And the button counts what is actually ticked.
    expect(screen.getByTestId('chat-ops-apply').textContent).toContain('{"count":2}');
  });

  it('applies exactly what is ticked, no more and no less', async () => {
    const { onApply } = mount();
    fireEvent.click(screen.getByTestId('chat-ops-pick-c1'));   // off
    fireEvent.click(screen.getByTestId('chat-ops-pick-c3'));   // on, deliberately
    fireEvent.click(screen.getByTestId('chat-ops-apply'));
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(onApply.mock.calls[0]?.[0]?.map(c => c.key)).toEqual(['c2', 'c3']);
  });

  it('cannot apply an empty selection', () => {
    const { onApply } = mount();
    fireEvent.click(screen.getByTestId('chat-ops-pick-c1'));
    fireEvent.click(screen.getByTestId('chat-ops-pick-c2'));
    expect((screen.getByTestId('chat-ops-apply') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('chat-ops-apply'));
    expect(onApply).not.toHaveBeenCalled();
  });

  it('🚨 stays open after the press and puts each verdict next to its line', async () => {
    const { onApply, onClose } = mount();
    fireEvent.click(screen.getByTestId('chat-ops-apply'));
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    const verdicts = await screen.findAllByTestId('chat-ops-verdict');
    expect(verdicts.map(v => v.textContent)).toEqual([
      'chat.ops.applied',
      'chat.ops.refused · EVENT_NOT_FOUND · Dentiste (reporté)',
    ]);
    expect(screen.getByTestId('chat-ops-summary').textContent).toContain('{"applied":1,"failed":1}');
    // The verdict carries the name the FILE now holds when the change renamed
    // it; identical names are not repeated.
    expect(verdicts[0]?.textContent).not.toContain('Appeler la banque');
    // A box that vanished on "done" would be reporting a batch nobody checked.
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByTestId('chat-ops-apply')).toBe(null);
  });

  it('says how many proposals were left out before it was even shown', () => {
    mount({ draft: { changes, dropped: 2 } });
    expect(screen.getByTestId('chat-ops-dropped').textContent).toContain('{"n":2}');
  });

  it('a draft with nothing in it states that, and offers no button that writes', () => {
    mount({ draft: { changes: [], dropped: 0 } });
    expect(screen.getByTestId('chat-ops-empty')).toBeTruthy();
    expect((screen.getByTestId('chat-ops-apply') as HTMLButtonElement).disabled).toBe(true);
  });

  it('closing writes nothing', () => {
    const { onApply, onClose } = mount();
    fireEvent.click(screen.getByTestId('chat-ops-close'));
    expect(onClose).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });
});
