// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The cartridge door to the 3D-object job (doc 163 lot 2): a job costs minutes
 * of the graphics card, so starting it, picking its video and confirming a
 * short turn need a click in the frame; reading and listing do not.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { studioActions } from './pluginStudioActions';

const call = (action: string, payload: Record<string, unknown>, fromFocusedFrame: boolean) =>
  studioActions[action]!.handler({ pluginId: 'app-x', payload, fromFocusedFrame } as never);

beforeEach(() => {
  vi.mocked(window.mnemo.splat.start).mockReset();
  vi.mocked(window.mnemo.splat.continueJob).mockClear();
  vi.mocked(window.mnemo.dialog.selectFile).mockReset();
});

describe('splat.* actions', () => {
  it('start, pick and continue refuse without a gesture and never reach main', async () => {
    await expect(call('splat.start', { videoPath: 'C:\\v.mp4' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.pickVideo', {}, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.continue', { id: 'j1' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.splat.start).not.toHaveBeenCalled();
    expect(window.mnemo.dialog.selectFile).not.toHaveBeenCalled();
    expect(window.mnemo.splat.continueJob).not.toHaveBeenCalled();
  });

  it('start passes the video and the quality; an unknown quality is the quick one', async () => {
    vi.mocked(window.mnemo.splat.start).mockResolvedValue({ success: true, data: { id: 'j1' } } as never);
    await expect(call('splat.start', { videoPath: 'C:\\v.mp4', quality: 'ultra' }, true)).resolves.toEqual({ id: 'j1' });
    expect(window.mnemo.splat.start).toHaveBeenCalledWith('C:\\v.mp4', 'preview', 'scene', undefined);
  });

  it('start passes a number of images as it came, and nothing for anything else (main keeps 100)', async () => {
    vi.mocked(window.mnemo.splat.start).mockResolvedValue({ success: true, data: { id: 'j1' } } as never);
    await call('splat.start', { videoPath: 'C:\\v.mp4', frames: 300 }, true);
    expect(window.mnemo.splat.start).toHaveBeenLastCalledWith('C:\\v.mp4', 'preview', 'scene', 300);
    await call('splat.start', { videoPath: 'C:\\v.mp4', frames: '300' }, true);
    expect(window.mnemo.splat.start).toHaveBeenLastCalledWith('C:\\v.mp4', 'preview', 'scene', undefined);
  });

  it('start passes « the object alone » only when asked by name; anything else is the whole scene', async () => {
    vi.mocked(window.mnemo.splat.start).mockResolvedValue({ success: true, data: { id: 'j1' } } as never);
    await call('splat.start', { videoPath: 'C:\\v.mp4', quality: 'full', scope: 'object' }, true);
    expect(window.mnemo.splat.start).toHaveBeenLastCalledWith('C:\\v.mp4', 'full', 'object', undefined);
    await call('splat.start', { videoPath: 'C:\\v.mp4', scope: 'Object' }, true);
    expect(window.mnemo.splat.start).toHaveBeenLastCalledWith('C:\\v.mp4', 'preview', 'scene', undefined);
    // A place (doc 166 §14) by its name only, the same way.
    await call('splat.start', { videoPath: 'C:\\v.mp4', scope: 'place' }, true);
    expect(window.mnemo.splat.start).toHaveBeenLastCalledWith('C:\\v.mp4', 'preview', 'place', undefined);
    await call('splat.start', { videoPath: 'C:\\v.mp4', scope: 'Place' }, true);
    expect(window.mnemo.splat.start).toHaveBeenLastCalledWith('C:\\v.mp4', 'preview', 'scene', undefined);
  });

  it('main’s refusal comes back as the cartridge’s error, with its code', async () => {
    vi.mocked(window.mnemo.splat.start).mockResolvedValue({ success: false, error: 'SPLAT_NOT_INSTALLED' } as never);
    await expect(call('splat.start', { videoPath: 'C:\\v.mp4' }, true)).rejects.toThrow('SPLAT_NOT_INSTALLED');
  });

  it('redo needs a click in the frame and an object id, and passes the settings asked', async () => {
    vi.mocked(window.mnemo.splat.redo).mockClear();
    await expect(call('splat.redo', { id: 'x' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.redo', {}, true)).rejects.toThrow('NO_SUCH_OBJECT');
    expect(window.mnemo.splat.redo).not.toHaveBeenCalled();
    vi.mocked(window.mnemo.splat.redo).mockResolvedValueOnce({ success: true, data: { id: 'j2' } } as never);
    await expect(call('splat.redo', { id: '20261021-183627-boots', quality: 'full', scope: 'object' }, true)).resolves.toEqual({ id: 'j2' });
    expect(window.mnemo.splat.redo).toHaveBeenLastCalledWith('20261021-183627-boots', 'full', 'object');
  });

  it('free needs a click in the frame, an object id and a category on the list, before reaching main', async () => {
    vi.mocked(window.mnemo.splat.free).mockClear();
    await expect(call('splat.free', { id: 'x', category: 'video' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.free', { category: 'video' }, true)).rejects.toThrow('NO_SUCH_OBJECT');
    for (const category of ['frames', 'scene', 'cameras', undefined]) {
      await expect(call('splat.free', { id: 'x', category }, true)).rejects.toThrow('NOT_FREEABLE');
    }
    expect(window.mnemo.splat.free).not.toHaveBeenCalled();
    vi.mocked(window.mnemo.splat.free).mockResolvedValueOnce({ success: true, data: { freed: { files: 847, bytes: 1 }, weights: {} } });
    await expect(call('splat.free', { id: '20261021-183627-boots', category: 'framesAll' }, true)).resolves.toEqual({ freed: { files: 847, bytes: 1 }, weights: {} });
    expect(window.mnemo.splat.free).toHaveBeenLastCalledWith('20261021-183627-boots', 'framesAll');
  });

  it('resume needs a click and an object id, and reaches main by its own name, never as a redo', async () => {
    vi.mocked(window.mnemo.splat.resume).mockClear();
    vi.mocked(window.mnemo.splat.redo).mockClear();
    await expect(call('splat.resume', { id: 'x' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.resume', {}, true)).rejects.toThrow('NO_SUCH_OBJECT');
    expect(window.mnemo.splat.resume).not.toHaveBeenCalled();
    vi.mocked(window.mnemo.splat.resume).mockResolvedValueOnce({ success: true, data: { id: 'j' } as never });
    await call('splat.resume', { id: '20261113-185147-salle', quality: 'preview' }, true);
    expect(window.mnemo.splat.resume).toHaveBeenLastCalledWith('20261113-185147-salle');
    expect(window.mnemo.splat.redo).not.toHaveBeenCalled();
  });

  it('complete needs a click, a place id and photos, and never falls back to a plain redo', async () => {
    vi.mocked(window.mnemo.splat.complete).mockClear();
    vi.mocked(window.mnemo.splat.redo).mockClear();
    await expect(call('splat.complete', { id: 'x', photos: ['C:/p/1.jpg'] }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.complete', { photos: ['C:/p/1.jpg'] }, true)).rejects.toThrow('NO_SUCH_OBJECT');
    await expect(call('splat.complete', { id: 'x', photos: [] }, true)).rejects.toThrow('NO_PHOTOS');
    await expect(call('splat.complete', { id: 'x', photos: [3, ''] }, true)).rejects.toThrow('NO_PHOTOS');
    expect(window.mnemo.splat.complete).not.toHaveBeenCalled();
    vi.mocked(window.mnemo.splat.complete).mockResolvedValueOnce({ success: true, data: { id: 'j' } as never });
    await call('splat.complete', { id: '20261114-080512-salle', photos: ['C:/p/1.jpg', 7, 'C:/p/2.jpg'], quality: 'full' }, true);
    expect(window.mnemo.splat.complete).toHaveBeenLastCalledWith('20261114-080512-salle', ['C:/p/1.jpg', 'C:/p/2.jpg'], 'full');
    expect(window.mnemo.splat.redo).not.toHaveBeenCalled();
  });

  it('remove needs a click in the frame and an object id before reaching main', async () => {
    vi.mocked(window.mnemo.splat.remove).mockClear();
    await expect(call('splat.remove', { id: 'x' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.remove', {}, true)).rejects.toThrow('NO_SUCH_OBJECT');
    expect(window.mnemo.splat.remove).not.toHaveBeenCalled();
    vi.mocked(window.mnemo.splat.remove).mockResolvedValueOnce({ success: true, data: { removed: '20261021-183627-boots' } });
    await expect(call('splat.remove', { id: '20261021-183627-boots' }, true)).resolves.toEqual({ removed: '20261021-183627-boots' });
    expect(window.mnemo.splat.remove).toHaveBeenLastCalledWith('20261021-183627-boots');
    vi.mocked(window.mnemo.splat.remove).mockResolvedValueOnce({ success: false, error: 'OBJECT_BUSY' });
    await expect(call('splat.remove', { id: '20261021-183627-boots' }, true)).rejects.toThrow('OBJECT_BUSY');
  });

  it('setMain needs a click in the frame and an object id before reaching main', async () => {
    vi.mocked(window.mnemo.splat.setMain).mockClear();
    await expect(call('splat.setMain', { id: 'x' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.setMain', {}, true)).rejects.toThrow('NO_SUCH_OBJECT');
    expect(window.mnemo.splat.setMain).not.toHaveBeenCalled();
    vi.mocked(window.mnemo.splat.setMain).mockResolvedValueOnce({ success: true, data: { versionOf: '20261021-100000-boots', main: '20261021-183627-boots' } });
    await expect(call('splat.setMain', { id: '20261021-183627-boots' }, true)).resolves.toEqual({ versionOf: '20261021-100000-boots', main: '20261021-183627-boots' });
    expect(window.mnemo.splat.setMain).toHaveBeenLastCalledWith('20261021-183627-boots');
  });

  it('photos: the folder dialog on a click only, and a start from a folder', async () => {
    await expect(call('splat.pickPhotos', {}, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValueOnce('C:\\p\\Vase');
    await expect(call('splat.pickPhotos', {}, true)).resolves.toEqual({ path: 'C:\\p\\Vase' });
    vi.mocked(window.mnemo.splat.startPhotos).mockResolvedValueOnce({ success: true, data: { id: 'j3' } } as never);
    await expect(call('splat.start', { photosDir: 'C:\\p\\Vase', quality: 'full', scope: 'object' }, true)).resolves.toEqual({ id: 'j3' });
    expect(window.mnemo.splat.startPhotos).toHaveBeenLastCalledWith('C:\\p\\Vase', 'full', 'object', undefined);
    expect(window.mnemo.splat.start).not.toHaveBeenCalled();
  });

  it('frames lists a folder of an object without a gesture; an unknown folder is the kept frames', async () => {
    vi.mocked(window.mnemo.splat.frames).mockClear();
    vi.mocked(window.mnemo.splat.frames).mockResolvedValue({ success: true, data: { names: ['f00001.jpg'] } });
    await expect(call('splat.frames', { id: '20261021-183627-boots', dir: 'masked' }, false)).resolves.toEqual({ names: ['f00001.jpg'] });
    expect(window.mnemo.splat.frames).toHaveBeenLastCalledWith('20261021-183627-boots', 'masked');
    await call('splat.frames', { id: '20261021-183627-boots', dir: '../work' }, false);
    expect(window.mnemo.splat.frames).toHaveBeenLastCalledWith('20261021-183627-boots', 'frames');
  });

  it('a closed picker answers null, never a made-up path', async () => {
    vi.mocked(window.mnemo.dialog.selectFile).mockResolvedValue(null);
    await expect(call('splat.pickVideo', {}, true)).resolves.toEqual({ path: null });
  });

  it('list never hands the objects’ folder to the frame (doc 163 §10)', async () => {
    vi.mocked(window.mnemo.splat.list).mockResolvedValueOnce({ success: true, data: { objects: [], root: 'C:\\Users\\t\\.mnemosyne\\generations\\splats' } });
    await expect(call('splat.list', {}, false)).resolves.toEqual({ objects: [] });
  });

  it('remember needs a click in the frame and an id, and never reads the library without them', async () => {
    vi.mocked(window.mnemo.splat.list).mockClear();
    await expect(call('splat.remember', { id: 'x' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('splat.remember', {}, true)).rejects.toThrow('NO_SUCH_OBJECT');
    expect(window.mnemo.splat.list).not.toHaveBeenCalled();
  });

  it('status never exposes the download (a cartridge cannot start one)', async () => {
    const st = await call('splat.status', {}, false) as Record<string, unknown>;
    expect(Object.keys(st).sort()).toEqual(['ffmpegInstalled', 'framesReader', 'installed', 'job', 'objectOnly', 'supported', 'unsupportedReason']);
  });
});
