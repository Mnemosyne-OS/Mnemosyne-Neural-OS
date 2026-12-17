// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The appointments dialog (doc 153 §5): nothing filed before the click, the
 * Google box off with its reason when the sign-in cannot write, and once a
 * partial outcome is on screen the only way on is to close (a second press
 * would file the same appointments twice).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AppointmentPlanDialog from './AppointmentPlanDialog';
import type { AppointmentDraft } from './meetingPlan';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);
const drafts: AppointmentDraft[] = [{ title: 'Suivi', startAt: new Date(2026, 9, 20, 10).getTime(), allDay: false }];

describe('AppointmentPlanDialog', () => {
  it('files nothing until the button, then hands over the edited list and closes on full success', async () => {
    const onFile = vi.fn(async () => ({ added: 1, inGoogle: 0, googleFailed: [], localError: null }));
    const onClose = vi.fn();
    render(<AppointmentPlanDialog drafts={drafts} refused={1} canGoogle={false} googleOffReason="off-reason" onFile={onFile} onClose={onClose} t={t} lang="fr" />);
    expect(onFile).not.toHaveBeenCalled();
    expect(screen.getByText('off-reason')).toBeTruthy();
    expect((screen.getByTestId('appointment-plan-google') as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId('appointment-plan-title'), { target: { value: 'Suivi client' } });
    fireEvent.click(screen.getByTestId('appointment-plan-file'));
    await waitFor(() => expect(onFile).toHaveBeenCalledTimes(1));
    expect(onFile).toHaveBeenCalledWith([expect.objectContaining({ title: 'Suivi client' })], false);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('the Google box is the person\'s tick, sent only when ticked', async () => {
    const onFile = vi.fn(async () => ({ added: 1, inGoogle: 1, googleFailed: [], localError: null }));
    render(<AppointmentPlanDialog drafts={drafts} refused={0} canGoogle googleOffReason={null} onFile={onFile} onClose={vi.fn()} t={t} lang="fr" />);
    fireEvent.click(screen.getByTestId('appointment-plan-google'));
    fireEvent.click(screen.getByTestId('appointment-plan-file'));
    await waitFor(() => expect(onFile).toHaveBeenCalledWith(expect.any(Array), true));
  });

  it('Google allowed but the box NOT ticked: nothing goes to Google', async () => {
    const onFile = vi.fn(async () => ({ added: 1, inGoogle: 0, googleFailed: [], localError: null }));
    render(<AppointmentPlanDialog drafts={drafts} refused={0} canGoogle googleOffReason={null} onFile={onFile} onClose={vi.fn()} t={t} lang="fr" />);
    expect((screen.getByTestId('appointment-plan-google') as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId('appointment-plan-file'));
    await waitFor(() => expect(onFile).toHaveBeenCalledWith(expect.any(Array), false));
  });

  it('a partial outcome stays on screen, and the file button is gone', async () => {
    const onFile = vi.fn(async () => ({ added: 1, inGoogle: 0, googleFailed: [{ title: 'Suivi', code: 'API_NOT_ENABLED' }], localError: null }));
    const onClose = vi.fn();
    render(<AppointmentPlanDialog drafts={drafts} refused={0} canGoogle googleOffReason={null} onFile={onFile} onClose={onClose} t={t} lang="fr" />);
    fireEvent.click(screen.getByTestId('appointment-plan-google'));
    fireEvent.click(screen.getByTestId('appointment-plan-file'));
    const report = await screen.findByTestId('appointment-plan-report');
    expect(report.textContent).toContain('API_NOT_ENABLED');
    expect(screen.queryByTestId('appointment-plan-file')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('appointment-plan-close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('says the appointments past the cap, and a throw keeps the dialog open with the failure', async () => {
    const onFile = vi.fn(async () => { throw new Error('boom'); });
    const onClose = vi.fn();
    render(<AppointmentPlanDialog drafts={drafts} refused={0} overflow={3} canGoogle={false} googleOffReason={null} onFile={onFile} onClose={onClose} t={t} lang="fr" />);
    expect(screen.getByTestId('appointment-plan-overflow').textContent).toContain('"count":3');
    fireEvent.click(screen.getByTestId('appointment-plan-file'));
    expect((await screen.findByTestId('appointment-plan-report')).textContent).toContain('boom');
    expect(onClose).not.toHaveBeenCalled();
  });
});
