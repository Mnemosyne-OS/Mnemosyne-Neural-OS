// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Google line of the Agenda (doc 153): the three states told apart, the
 * button saying what it will do, and each refusal named with its next step.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AgendaGoogleSection from './AgendaGoogleSection';
import { connectErrorCode, googleErrorText, useGoogleCalendar, SYNC_INTERVAL_MS } from './useGoogleCalendar';
import { resetAgendaStore } from './agendaStore';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);

function Harness({ status = 'ready' }: { status?: string }) {
  const google = useGoogleCalendar(status);
  return <AgendaGoogleSection google={google} lang="fr" t={t} />;
}

beforeEach(() => {
  resetAgendaStore();
  vi.clearAllMocks();
  mock(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
  mock(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events: [] }) });
  mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true });
});

describe('AgendaGoogleSection', () => {
  it('not connected: offers to connect, and a missing client is named with where to set it', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: false, connected: false, canRead: false, canWrite: false } });
    mock(window.mnemo.calendar.connect).mockResolvedValue({ success: false, error: 'GOOGLE_NO_CLIENT' });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.disconnected'));
    expect(screen.getByTestId('agenda-google-button').textContent).toContain('agenda.google.connect');
    fireEvent.click(screen.getByTestId('agenda-google-button'));
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.err.NO_CLIENT'));
    expect(window.mnemo.calendar.listEvents).not.toHaveBeenCalled();
  });

  it('connected: syncs on open and says what came in', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: true } });
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: { events: [{ id: 'a', calendarId: 'primary', title: 'A', startAt: Date.now() + 3_600_000, allDay: false }], from: 0, to: 1, truncated: false } });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toContain('agenda.google.sum.changed'));
    expect(screen.getByTestId('agenda-google-button').textContent).toContain('agenda.google.sync');
  });

  it('connected: a quieter button signs the Agenda alone out, and the section says « not connected »', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: true } });
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: { events: [], from: 0, to: 1, truncated: false } });
    mock(window.mnemo.calendar.disconnect).mockResolvedValue({ success: true, data: { hasClient: true, connected: false, canRead: false, canWrite: false } });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('agenda-google-disconnect').textContent).toBe('agenda.google.disconnect'));
    await waitFor(() => expect((screen.getByTestId('agenda-google-disconnect') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('agenda-google-disconnect'));
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.disconnected'));
    expect(window.mnemo.calendar.disconnect).toHaveBeenCalledTimes(1);
    expect(window.mnemo.google.disconnect).not.toHaveBeenCalled();
    expect(screen.queryByTestId('agenda-google-disconnect')).toBeNull();
    expect(screen.getByTestId('agenda-google-button').textContent).toContain('agenda.google.connect');
  });

  it('not connected: no disconnect button', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: false, canRead: false, canWrite: false } });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.disconnected'));
    expect(screen.queryByTestId('agenda-google-disconnect')).toBeNull();
  });

  it('an expired sign-in offers to reconnect, not to retry', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: true } });
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'TOKEN_EXPIRED' });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.err.TOKEN_EXPIRED'));
    expect(screen.getByTestId('agenda-google-button').textContent).toContain('agenda.google.reconnect');
  });
});

describe('AgendaGoogleSection — the states the verifier pass found unguarded', () => {
  it('a consent given WITHOUT the calendar box is SCOPE_MISSING, and no sync runs', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: false, canRead: false, canWrite: false } });
    mock(window.mnemo.calendar.connect).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: false, canWrite: false } });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.disconnected'));
    fireEvent.click(screen.getByTestId('agenda-google-button'));
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.err.SCOPE_MISSING'));
    expect(window.mnemo.calendar.listEvents).not.toHaveBeenCalled();
  });

  it('a local agenda that cannot be read is a NAMED state, never an endless « checking »', async () => {
    render(<Harness status="noVault" />);
    await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.unavailable'));
    expect((screen.getByTestId('agenda-google-button') as HTMLButtonElement).disabled).toBe(true);
    expect(window.mnemo.calendar.accountState).not.toHaveBeenCalled();
  });

  it('after TOKEN_EXPIRED the 10-minute interval stops asking Google until the person reconnects', async () => {
    const ticks: Array<() => void> = [];
    const real = globalThis.setInterval;
    // Only the hook's 10-minute timer is captured; waitFor's own polling runs.
    const spy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms === SYNC_INTERVAL_MS) { ticks.push(fn); return 0 as unknown as ReturnType<typeof setInterval>; }
      return real(fn, ms);
    }) as typeof setInterval);
    try {
      mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: true } });
      mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'TOKEN_EXPIRED' });
      render(<Harness />);
      await waitFor(() => expect(screen.getByTestId('agenda-google-line').textContent).toBe('agenda.google.err.TOKEN_EXPIRED'));
      expect(window.mnemo.calendar.listEvents).toHaveBeenCalledTimes(1);
      ticks.forEach((fn) => fn());
      await new Promise((r) => setTimeout(r, 20));
      expect(window.mnemo.calendar.accountState).toHaveBeenCalledTimes(1);
      expect(window.mnemo.calendar.listEvents).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the words of a refusal', () => {
  it('the API switched off is named; an unknown code keeps its code', () => {
    expect(googleErrorText('API_NOT_ENABLED', t)).toBe('agenda.google.err.API_NOT_ENABLED');
    expect(googleErrorText('WEIRD', t)).toBe('agenda.google.err.generic (WEIRD)');
  });
  it('the connector\'s words map to the Agenda\'s codes', () => {
    expect(connectErrorCode('GOOGLE_NO_CLIENT')).toBe('NO_CLIENT');
    expect(connectErrorCode('GOOGLE_CONSENT_access_denied')).toBe('CONSENT_REFUSED');
    expect(connectErrorCode('GOOGLE_CONSENT_TIMEOUT')).toBe('CONSENT_TIMEOUT');
    expect(connectErrorCode('GOOGLE_CONSENT_IN_PROGRESS')).toBe('CONSENT_IN_PROGRESS');
    expect(connectErrorCode('boom')).toBe('CONNECT_FAILED');
  });
});
