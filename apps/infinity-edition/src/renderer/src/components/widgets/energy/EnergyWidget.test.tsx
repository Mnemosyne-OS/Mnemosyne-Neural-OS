// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EnergyWidget.test.tsx — the Energy window and its model (doc 219).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import EnergyWidget from '../EnergyWidget';
import { errorKey, formatPercent, formatRemain, formatWatts, rawValue } from './energyModel';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));
const props = {} as ComponentProps<typeof EnergyWidget>;

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.ecoflow as unknown as Record<'state' | 'setKeys' | 'removeKeys' | 'devices' | 'read' | 'command', Fn>;

const KEYS_ON = { present: true, region: 'eu', savedAt: 1, seal: 'sealed' };
const DEVICE = { sn: 'R331ZEXAMPLE0001', name: 'Garage', productName: 'DELTA 2', online: true, model: 'delta2' };
const READING = {
  sn: DEVICE.sn, model: 'delta2',
  headline: { soc: 64, inWatts: 0, outWatts: null, remainMin: -95 },
  controls: { acOut: { kind: 'switch' }, maxChargeSoc: { kind: 'percent', min: 50, max: 100 } },
  current: { acOut: 0, maxChargeSoc: 90 },
  quotas: { 'pd.soc': 64, 'mppt.cfgAcEnabled': 0 },
  readAt: 1,
};

beforeEach(() => {
  api().state.mockResolvedValue({ success: true, data: { present: false, region: null, savedAt: null, seal: 'sealed' } });
  api().devices.mockResolvedValue({ success: false, error: 'NO_KEYS' });
  api().read.mockResolvedValue({ success: false, error: 'NO_KEYS' });
  api().command.mockReset();
});

describe('energyModel', () => {
  it('🚨 writes a dash for a missing value, never 0', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatWatts(null)).toBe('—');
    expect(formatWatts(0)).toBe('0 W');
    expect(formatRemain(null)).toBeNull();
    expect(formatRemain(0)).toBeNull();
  });
  it('reads the sign of the remaining time as its direction', () => {
    expect(formatRemain(95)).toEqual({ text: '1 h 35', toward: 'full' });
    expect(formatRemain(-42)).toEqual({ text: '42 min', toward: 'empty' });
  });
  it('turns codes into keys, with the API code kept', () => {
    expect(errorKey('NO_KEYS')).toEqual({ key: 'energy.err.NO_KEYS' });
    expect(errorKey('API_8521')).toEqual({ key: 'energy.err.API', params: { code: '8521' } });
    expect(errorKey('HTTP_502')).toEqual({ key: 'energy.err.HTTP', params: { code: '502' } });
    expect(errorKey('what')).toEqual({ key: 'energy.err.unknown', params: { code: 'what' } });
  });
  it('never prints [object Object] for a nested quota', () => {
    expect(rawValue({ a: 1 })).toBe('{"a":1}');
    expect(rawValue('')).toBe('—');
  });
});

describe('EnergyWidget', () => {
  it('asks for the keys when there are none, and sends both with the region', async () => {
    api().setKeys.mockResolvedValue({ success: true, data: KEYS_ON });
    render(<EnergyWidget {...props} />);
    const inputs = await screen.findAllByRole('textbox');
    fireEvent.change(inputs[0]!, { target: { value: 'AK' } });
    const secret = document.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(secret, { target: { value: 'SK' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save the keys' }));
    await waitFor(() => expect(api().setKeys).toHaveBeenCalledWith({ accessKey: 'AK', secretKey: 'SK', region: 'eu' }));
  });

  it('shows the device, its battery, and a dash where a value is missing', async () => {
    api().state.mockResolvedValue({ success: true, data: KEYS_ON });
    api().devices.mockResolvedValue({ success: true, data: [DEVICE] });
    api().read.mockResolvedValue({ success: true, data: READING });
    render(<EnergyWidget {...props} />);
    expect(await screen.findByText('64 %')).toBeTruthy();
    expect(screen.getByText('Garage')).toBeTruthy();
    expect(screen.getByText('0 W')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(api().read).toHaveBeenCalledWith({ sn: DEVICE.sn });
  });

  it('🚨 shows the device verdict after a command, not the API "Success"', async () => {
    api().state.mockResolvedValue({ success: true, data: KEYS_ON });
    api().devices.mockResolvedValue({ success: true, data: [DEVICE] });
    api().read.mockResolvedValue({ success: true, data: READING });
    api().command.mockResolvedValue({ success: true, data: { verdict: 'not_applied', observed: 0, expected: 1 } });
    render(<EnergyWidget {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(api().command).toHaveBeenCalledWith({ sn: DEVICE.sn, command: 'acOut', value: 1 }));
    expect((await screen.findByRole('status')).textContent).toContain('the device still shows 0');
  });

  it('a read-only model draws no control at all', async () => {
    api().state.mockResolvedValue({ success: true, data: KEYS_ON });
    api().devices.mockResolvedValue({ success: true, data: [{ ...DEVICE, productName: 'DELTA Pro', model: null }] });
    api().read.mockResolvedValue({ success: true, data: { ...READING, model: null, controls: {}, current: {} } });
    render(<EnergyWidget {...props} />);
    expect(await screen.findByTestId('energy-readonly')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });

  it('says why the device list failed, with EcoFlow\'s message', async () => {
    api().state.mockResolvedValue({ success: true, data: KEYS_ON });
    api().devices.mockResolvedValue({ success: false, error: 'API_8521', message: 'signature is wrong' });
    render(<EnergyWidget {...props} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('EcoFlow refused (code 8521)');
    expect(alert.textContent).toContain('signature is wrong');
  });
});
