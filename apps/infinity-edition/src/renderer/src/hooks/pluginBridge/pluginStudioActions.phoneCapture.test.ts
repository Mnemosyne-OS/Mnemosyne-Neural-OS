// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The cartridge door to the phone capture (doc 176 §11). Opening a series
 * opens a page on the person's network, and placing or deleting one moves
 * their photos, so those need a click in the frame; reading the status (1 Hz)
 * and closing do not, or the counter would die the moment focus leaves the
 * frame. A series goes into a vault only if it is a real vault whose watched
 * folder takes photos.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { studioActions } from './pluginStudioActions';
import { HOST_CAPABILITIES } from './hostCapabilities';

const call = (action: string, payload: Record<string, unknown>, fromFocusedFrame: boolean) =>
  studioActions[action]!.handler({ pluginId: 'app-x', payload, fromFocusedFrame } as never);

const PHONE_ACTIONS = [
  'phoneCapture.status', 'phoneCapture.start', 'phoneCapture.stop', 'phoneCapture.destinations',
  'phoneCapture.deliver', 'phoneCapture.deliverToNewVault', 'phoneCapture.deliverToFolder', 'phoneCapture.discard',
];

beforeEach(() => {
  for (const fn of Object.values(window.mnemo.phoneCapture)) vi.mocked(fn).mockClear();
  vi.mocked(window.mnemo.dialog.selectFolder).mockReset();
  vi.mocked(window.mnemo.capture.destinations).mockReset();
});

describe('phoneCapture.* actions', () => {
  it('all sit behind phone:capture, and the host announces the door', () => {
    for (const a of PHONE_ACTIONS) expect(studioActions[a]?.permission, a).toBe('phone:capture');
    expect(HOST_CAPABILITIES).toContain('phone.photos');
  });

  it('start, deliver and discard refuse without a gesture and never reach main', async () => {
    await expect(call('phoneCapture.start', { address: '192.168.1.20' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('phoneCapture.deliver', { seriesId: 's', workspaceId: 'v' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('phoneCapture.deliverToFolder', { seriesId: 's' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('phoneCapture.deliverToNewVault', { seriesId: 's', name: 'Vase' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('phoneCapture.discard', { seriesId: 's' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    // Photos to the bin, and Windows' administrator prompt: never without a click in the frame.
    await expect(call('phoneCapture.removePhotos', { seriesId: 's', names: ['001.jpg'], seen: 3 }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('phoneCapture.allowFirewall', {}, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.phoneCapture.removePhotos).not.toHaveBeenCalled();
    expect(window.mnemo.phoneCapture.allowFirewall).not.toHaveBeenCalled();
    expect(window.mnemo.phoneCapture.start).not.toHaveBeenCalled();
    expect(window.mnemo.phoneCapture.deliver).not.toHaveBeenCalled();
    expect(window.mnemo.phoneCapture.discard).not.toHaveBeenCalled();
    expect(window.mnemo.dialog.selectFolder).not.toHaveBeenCalled();
  });

  it('status and stop answer without a gesture', async () => {
    await expect(call('phoneCapture.status', {}, false)).resolves.toMatchObject({ active: false, series: [] });
    await expect(call('phoneCapture.stop', {}, false)).resolves.toBeNull();
  });

  it("main's refusal comes back as the cartridge's error, with its code", async () => {
    await expect(call('phoneCapture.start', { address: '8.8.8.8' }, true)).rejects.toThrow('NOT_A_LAN_ADDRESS');
  });

  it('offers only real vaults whose watched folder takes photos', async () => {
    vi.mocked(window.mnemo.capture.destinations).mockResolvedValue({
      success: true,
      data: {
        vaults: [
          { workspaceId: 'notes', name: 'Notes', extensions: ['.md'], protection: 'NORMAL', sandbox: false },
          { workspaceId: 'objets', name: 'Objets', extensions: ['.JPG', '.png'], protection: 'NORMAL', sandbox: false },
          { workspaceId: 'APP-lab', name: 'Lab sandbox', extensions: ['.jpg'], protection: 'NORMAL', sandbox: true },
        ],
      },
    } as never);
    await expect(call('phoneCapture.destinations', {}, false)).resolves.toEqual({
      vaults: [{ workspaceId: 'objets', name: 'Objets', protection: 'NORMAL' }],
    });
  });

  it('a closed folder dialog places nothing', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue(null);
    await expect(call('phoneCapture.deliverToFolder', { seriesId: 's' }, true)).resolves.toBeNull();
    expect(window.mnemo.phoneCapture.deliver).not.toHaveBeenCalled();
  });

  it('a new vault asks for no folder: it watches its own, then takes the series', async () => {
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValueOnce({ rootPath: 'C:\Vaults' } as never);
    vi.mocked(window.mnemo.vault.create).mockResolvedValueOnce({ success: true, manifest: { id: 'm1', displayName: 'Vase', absolutePath: 'C:\Vaults\vase' } } as never);
    vi.mocked(window.mnemo.capture.destinations)
      .mockResolvedValueOnce({ success: true, data: { vaults: [] } } as never)
      .mockResolvedValueOnce({ success: true, data: { vaults: [{ workspaceId: 'vase', name: 'Vase', extensions: ['.jpg'], protection: 'NORMAL', sandbox: false }] } } as never);
    vi.mocked(window.mnemo.phoneCapture.deliver).mockResolvedValueOnce({ success: true, data: { dir: 'C:\Vaults\vase\s', photos: 37 } });
    await expect(call('phoneCapture.deliverToNewVault', { seriesId: 's', name: 'Vase' }, true)).resolves.toEqual({ dir: 'C:\Vaults\vase\s', photos: 37, workspaceId: 'vase' });
    expect(window.mnemo.dialog.selectFolder).not.toHaveBeenCalled();
    expect(vi.mocked(window.mnemo.vault.setDocWatch).mock.calls.at(-1)).toEqual(['C:\Vaults\vase', expect.objectContaining({ path: 'C:\Vaults\vase' })]);
    expect(window.mnemo.phoneCapture.deliver).toHaveBeenCalledWith({ seriesId: 's', workspaceId: 'vase' });
  });

  it('start passes the series to continue, and nothing when none is asked', async () => {
    await Promise.resolve(call('phoneCapture.start', { address: '192.168.1.20', continueSeries: 's1' }, true)).catch(() => undefined);
    expect(window.mnemo.phoneCapture.start).toHaveBeenLastCalledWith({ address: '192.168.1.20', continueSeries: 's1' });
    await Promise.resolve(call('phoneCapture.start', { address: '192.168.1.20' }, true)).catch(() => undefined);
    expect(window.mnemo.phoneCapture.start).toHaveBeenLastCalledWith({ address: '192.168.1.20' });
  });

  it('a picked folder receives the series', async () => {
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue('D:\\Photos');
    vi.mocked(window.mnemo.phoneCapture.deliver).mockResolvedValueOnce({ success: true, data: { dir: 'D:\\Photos\\s', photos: 12 } });
    await expect(call('phoneCapture.deliverToFolder', { seriesId: 's' }, true)).resolves.toEqual({ dir: 'D:\\Photos\\s', photos: 12 });
    expect(window.mnemo.phoneCapture.deliver).toHaveBeenCalledWith({ seriesId: 's', folder: 'D:\\Photos' });
  });
});
