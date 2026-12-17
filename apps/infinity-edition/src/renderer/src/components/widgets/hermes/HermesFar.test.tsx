// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import HermesFar from './HermesFar';
import { hermesFarFigures, type HermesFarStatus } from './hermesFarModel';

const base: HermesFarStatus = {
  installed: true,
  apiServer: { enabled: true },
  gatewayRunning: false,
  gatewayProcess: { managed: false, startedAt: null, lastLine: null },
};
const NOW = Date.parse('2026-09-26T12:00:00Z');

describe('hermesFarFigures', () => {
  it('nothing read is a dash with no button, never « stopped »', () => {
    expect(hermesFarFigures(null, NOW)).toMatchObject({ state: 'unread', action: null });
  });

  it('no install offers no Start', () => {
    expect(hermesFarFigures({ ...base, installed: false }, NOW)).toMatchObject({ state: 'notInstalled', action: null });
  });

  it('probed and silent = stopped, Start offered', () => {
    expect(hermesFarFigures(base, NOW)).toMatchObject({ state: 'stopped', action: 'start' });
  });

  it('api_server off = unknown state, Start still offered', () => {
    expect(hermesFarFigures({ ...base, apiServer: { enabled: false }, gatewayRunning: null }, NOW))
      .toMatchObject({ state: 'unprobed', action: 'start' });
  });

  it('a gateway the app did not start offers no Stop', () => {
    expect(hermesFarFigures({ ...base, gatewayRunning: true }, NOW)).toMatchObject({ state: 'external', action: null });
  });

  it('our process answering = running, Stop, uptime measured', () => {
    const f = hermesFarFigures({
      ...base, gatewayRunning: true,
      gatewayProcess: { managed: true, startedAt: '2026-09-26T11:58:00Z', lastLine: 'ok' },
    }, NOW);
    expect(f).toMatchObject({ state: 'running', action: 'stop', upMs: 120_000, lastLine: 'ok' });
  });

  it('our process not answering yet = starting, Stop still offered', () => {
    const f = hermesFarFigures({ ...base, gatewayProcess: { managed: true, startedAt: null, lastLine: null } }, NOW);
    expect(f).toMatchObject({ state: 'starting', action: 'stop', upMs: null });
  });

  it('a start instant in the future is not an uptime', () => {
    const f = hermesFarFigures({
      ...base, gatewayRunning: true,
      gatewayProcess: { managed: true, startedAt: '2026-09-26T12:05:00Z', lastLine: null },
    }, NOW);
    expect(f.upMs).toBeNull();
  });
});

describe('HermesFar', () => {
  const t = (k: string) => k;
  let hermes: {
    status: ReturnType<typeof vi.fn>; gatewayStart: ReturnType<typeof vi.fn>; gatewayStop: ReturnType<typeof vi.fn>;
    autoStartGet: ReturnType<typeof vi.fn>; autoStartSet: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    hermes = {
      status: vi.fn().mockResolvedValue({ success: true, data: { ...base, home: 'x', managed: true } }),
      gatewayStart: vi.fn().mockResolvedValue({ success: true, data: { pid: 1 } }),
      gatewayStop: vi.fn().mockResolvedValue({ success: true, data: { stopped: true } }),
      autoStartGet: vi.fn().mockResolvedValue({ success: true, data: { enabled: false } }),
      autoStartSet: vi.fn().mockImplementation(async (req: { enabled: boolean }) => ({ success: true, data: { enabled: req.enabled } })),
    };
    Object.assign(window.mnemo.hermes, hermes);
  });

  it('Start calls gatewayStart with the app language', async () => {
    render(<HermesFar lang="fr" t={t} onOpen={() => {}} />);
    const btn = await screen.findByTestId('hermes-far-action');
    expect(btn.textContent).toBe('hermesFar.start');
    fireEvent.click(btn);
    await waitFor(() => expect(hermes.gatewayStart).toHaveBeenCalledWith({ locale: 'fr' }));
    expect(hermes.gatewayStop).not.toHaveBeenCalled();
  });

  it('Stop calls gatewayStop on a gateway the app owns', async () => {
    hermes.status.mockResolvedValue({
      success: true,
      data: { ...base, gatewayRunning: true, gatewayProcess: { managed: true, startedAt: null, lastLine: null } },
    });
    render(<HermesFar lang="en" t={t} onOpen={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('hermes-far-action').textContent).toBe('hermesFar.stop'));
    fireEvent.click(screen.getByTestId('hermes-far-action'));
    await waitFor(() => expect(hermes.gatewayStop).toHaveBeenCalled());
  });

  it('a refusal is said, with its own sentence', async () => {
    hermes.gatewayStart.mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' });
    render(<HermesFar lang="en" t={t} onOpen={() => {}} />);
    fireEvent.click(await screen.findByTestId('hermes-far-action'));
    expect((await screen.findByTestId('hermes-far-error')).textContent).toBe('hermesFar.error.ALREADY_RUNNING');
  });

  it('a failed status read shows a dash and no button', async () => {
    hermes.status.mockResolvedValue({ success: false, error: 'BOOM' });
    render(<HermesFar lang="en" t={t} onOpen={() => {}} />);
    await waitFor(() => expect(hermes.status).toHaveBeenCalled());
    expect(screen.getByTestId('hermes-far-state').textContent).toBe('—');
    expect(screen.queryByTestId('hermes-far-action')).toBeNull();
  });

  it('the auto-start box writes the choice with the app language', async () => {
    render(<HermesFar lang="fr" t={t} onOpen={() => {}} />);
    const box = await screen.findByTestId('hermes-far-autostart') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(hermes.autoStartSet).toHaveBeenCalledWith({ enabled: true, locale: 'fr' }));
    await waitFor(() => expect(box.checked).toBe(true));
  });

  it('a refused save leaves the box as main stored it, and says so', async () => {
    hermes.autoStartSet.mockResolvedValue({ success: false, error: 'EACCES' });
    render(<HermesFar lang="en" t={t} onOpen={() => {}} />);
    const box = await screen.findByTestId('hermes-far-autostart') as HTMLInputElement;
    fireEvent.click(box);
    await screen.findByTestId('hermes-far-autostart-error');
    expect(box.checked).toBe(false);
  });

  it('no box until the choice is read', async () => {
    hermes.autoStartGet.mockResolvedValue({ success: false, error: 'BOOM' });
    render(<HermesFar lang="en" t={t} onOpen={() => {}} />);
    await waitFor(() => expect(hermes.autoStartGet).toHaveBeenCalled());
    expect(screen.queryByTestId('hermes-far-autostart')).toBeNull();
  });
});
