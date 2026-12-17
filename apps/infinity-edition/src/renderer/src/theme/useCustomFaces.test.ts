// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCustomFaces.test.ts — the faces of one's own (doc 180 §11): listed once
 * per window, a save and a delete update every reader, a delete of a face
 * already gone is what was asked.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { __resetCustomFacesForTests, deleteCustomFace, saveCustomFace, useCustomFaces, useCustomFaceFigure } from './useCustomFaces';
import type { PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';

const spec = { map: { b64: 'AAAA', w: 2, h: 2 }, eyes: [], mouth: {} } as unknown as PortraitSpec;
const faces = () => window.mnemo.faces as unknown as Record<'list' | 'save' | 'delete', ReturnType<typeof vi.fn>>;

beforeEach(() => {
  __resetCustomFacesForTests();
  for (const fn of Object.values(faces())) fn.mockClear();
  faces().list.mockResolvedValue({ success: true, data: [{ id: 'face-aaaaaa', name: 'A', createdAt: 1, spec }] });
});

describe('useCustomFaces', () => {
  it('lists once, then a save and a delete reach every reader', async () => {
    const one = renderHook(() => useCustomFaces());
    const two = renderHook(() => useCustomFaces());
    await waitFor(() => expect(one.result.current.status).toBe('ready'));
    expect(faces().list).toHaveBeenCalledTimes(1);
    expect(two.result.current.faces.map(f => f.id)).toEqual(['face-aaaaaa']);

    faces().save.mockResolvedValueOnce({ success: true, data: { id: 'face-bbbbbb', name: 'B', createdAt: 2, spec } });
    await act(async () => { await saveCustomFace('B', spec); });
    expect(two.result.current.faces.map(f => f.id)).toEqual(['face-aaaaaa', 'face-bbbbbb']);

    faces().delete.mockResolvedValueOnce({ success: false, error: 'NOT_FOUND' });
    let res: { ok: boolean } = { ok: false };
    await act(async () => { res = await deleteCustomFace('face-aaaaaa'); });
    expect(res.ok).toBe(true);
    expect(one.result.current.faces.map(f => f.id)).toEqual(['face-bbbbbb']);
  });

  it('a face read again replaces its tile in place, and its figure is rebuilt', async () => {
    const { WOMAN_SPEC } = await import('@mnemosyne_os/avatar/womanFigure');
    // Her map is fetched when she is worn (doc 180 §27); a spec copied from hers reads it now.
    await (await import('@mnemosyne_os/avatar/portraitMaps')).loadPortraitMap('woman');
    faces().list.mockResolvedValueOnce({ success: true, data: [{ id: 'face-aaaaaa', name: 'A', createdAt: 1, spec: WOMAN_SPEC }] });
    const one = renderHook(() => useCustomFaces());
    await waitFor(() => expect(one.result.current.status).toBe('ready'));
    const before = renderHook(() => useCustomFaceFigure('face-aaaaaa'));
    await waitFor(() => expect(before.result.current.figure).not.toBeNull());
    const oldFigure = before.result.current.figure;
    const spec2: PortraitSpec = { ...WOMAN_SPEC, chinY: 530 };
    faces().save.mockResolvedValueOnce({ success: true, data: { id: 'face-aaaaaa', name: 'A', createdAt: 1, spec: spec2, source: 'C:/p/a.jpg' } });
    await act(async () => { await saveCustomFace('A', spec2, { replace: 'face-aaaaaa', source: 'C:/p/a.jpg' }); });
    expect(faces().save).toHaveBeenCalledWith({ name: 'A', spec: spec2, id: 'face-aaaaaa', source: 'C:/p/a.jpg' });
    expect(one.result.current.faces).toHaveLength(1);
    expect(one.result.current.faces[0]!.spec).toBe(spec2);
    // The tile on the board draws the new points, not the old figure.
    expect(before.result.current.figure).not.toBe(oldFigure);
    expect(before.result.current.figure?.face).toBeDefined();
  });

  it('a built-in face never asks main; a face gone from the list is missing', async () => {
    renderHook(() => useCustomFaceFigure('woman'));
    expect(faces().list).not.toHaveBeenCalled();
    const gone = renderHook(() => useCustomFaceFigure('face-zzzzzz'));
    await waitFor(() => expect(gone.result.current.status).toBe('missing'));
    expect(gone.result.current.figure).toBeNull();
  });
});
