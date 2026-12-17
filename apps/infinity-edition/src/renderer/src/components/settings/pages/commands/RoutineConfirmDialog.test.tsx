// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The first-run confirmation of a routine that launches a program (doc 154
 * lot 5): Annuler, ✕ and Escape run nothing; « Lancer » runs it and the dialog
 * then says what each step did. Mounted on its own root by routineConfirm.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { openRoutineConfirm, __closeRoutineConfirm } from '../../../../lib/routineConfirm';
import type { Routine } from '../../../../lib/routines';
import type { ConfirmOutcome, RoutineReport } from '../../../../lib/routineRun';

const R: Routine = {
  id: 'r1', name: 'Mode travail', phrase: 'mode travail', enabled: true, confirmedPrograms: [],
  steps: [{ kind: 'program', appId: 'discord', label: 'Discord' }],
};
const REPORT: RoutineReport = {
  routineId: 'r1', name: 'Mode travail', total: 1, stoppedAt: 0,
  outcomes: [{ index: 0, step: R.steps[0]!, ok: false, code: 'NOT_ALLOWED' }],
};

afterEach(() => { act(() => { __closeRoutineConfirm(); }); });

describe('RoutineConfirmDialog', () => {
  it('🚨 Annuler and Escape run nothing, and take the dialog away', async () => {
    const run = vi.fn(async (): Promise<ConfirmOutcome> => ({ kind: 'ran', report: REPORT }));
    await act(async () => { expect(await openRoutineConfirm(R, ['Discord'], run)).toBe(true); });
    await waitFor(() => expect(screen.getByTestId('routine-confirm')).toBeTruthy());
    expect(screen.getByTestId('routine-confirm').textContent).toContain('Discord');
    act(() => { fireEvent.click(screen.getByTestId('routine-confirm-cancel')); });
    expect(screen.queryByTestId('routine-confirm')).toBeNull();
    await act(async () => { await openRoutineConfirm(R, ['Discord'], run); });
    await waitFor(() => expect(screen.getByTestId('routine-confirm')).toBeTruthy());
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(screen.queryByTestId('routine-confirm')).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('« Lancer » runs it, then says what each step did, refusal code included', async () => {
    const run = vi.fn(async (): Promise<ConfirmOutcome> => ({ kind: 'ran', report: REPORT }));
    await act(async () => { await openRoutineConfirm(R, ['Discord'], run); });
    await waitFor(() => expect(screen.getByTestId('routine-confirm-go')).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByTestId('routine-confirm-go')); });
    expect(run).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('routine-confirm-report').textContent).toContain('NOT_ALLOWED'));
  });

  it('a second request replaces the first (one dialog at a time)', async () => {
    const run = vi.fn(async (): Promise<ConfirmOutcome> => ({ kind: 'ran', report: REPORT }));
    await act(async () => { await openRoutineConfirm(R, ['Discord'], run); });
    await act(async () => { await openRoutineConfirm({ ...R, name: 'Mode soir' }, ['Spotify'], run); });
    await waitFor(() => expect(screen.getAllByTestId('routine-confirm')).toHaveLength(1));
    expect(screen.getByTestId('routine-confirm').textContent).toContain('Spotify');
  });

  it('🚨 a routine changed while the box was open runs NOTHING: the box shows the new list and asks again', async () => {
    const outcomes: ConfirmOutcome[] = [{ kind: 'reask', programs: ['Discord', 'Spotify'], actions: [] }, { kind: 'ran', report: REPORT }];
    const run = vi.fn(async (): Promise<ConfirmOutcome> => outcomes.shift()!);
    await act(async () => { await openRoutineConfirm(R, ['Discord'], run); });
    await waitFor(() => expect(screen.getByTestId('routine-confirm-go')).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByTestId('routine-confirm-go')); });
    expect(screen.getByTestId('routine-confirm-changed')).toBeTruthy();
    expect(screen.getByTestId('routine-confirm-programs').textContent).toContain('Spotify');
    expect(screen.queryByTestId('routine-confirm-report')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId('routine-confirm-go')); });
    expect(run).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByTestId('routine-confirm-report')).toBeTruthy());
  });
});
