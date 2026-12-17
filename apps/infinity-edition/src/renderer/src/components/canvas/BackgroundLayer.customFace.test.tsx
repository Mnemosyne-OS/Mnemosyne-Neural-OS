// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundLayer.customFace.test.tsx — written as a verification probe (doc 180):
 * a face of one's own on the board (§11). While its list
 * loads, or when it is gone, the board draws NOTHING, never a stranger's face;
 * once listed, the backdrop gets the figure.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';

vi.mock('./brain/BrainBackdrop', () => ({
  default: ({ shape, portrait }: { shape?: string; portrait?: unknown }) => (
    <div data-testid="brain-backdrop" data-shape={shape} data-portrait={String(!!portrait)} />
  ),
}));

import BackgroundLayer from './BackgroundLayer';
import { DEFAULT_BG_CONFIG, type BackgroundId } from '../../theme/useBackground';
import { __resetCustomFacesForTests } from '../../theme/useCustomFaces';
import { WOMAN_SPEC } from '@mnemosyne_os/avatar/womanFigure';

const faces = () => window.mnemo.faces as unknown as Record<'list' | 'save' | 'delete', ReturnType<typeof vi.fn>>;

beforeEach(() => { __resetCustomFacesForTests(); localStorage.clear(); localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'face-aaaaaa' })); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('BackgroundLayer — a face of one’s own', () => {
  it('P2a while the list loads: nothing, not the woman', async () => {
    faces().list.mockImplementation(() => new Promise(() => {}));
    render(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} config={DEFAULT_BG_CONFIG} />);
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByTestId('brain-backdrop')).toBeNull();
  });

  it('P2b the face is gone from the list: nothing, not the woman', async () => {
    faces().list.mockResolvedValue({ success: true, data: [] });
    render(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} config={DEFAULT_BG_CONFIG} />);
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByTestId('brain-backdrop')).toBeNull();
  });

  it('P2c the list failed: nothing, not the woman', async () => {
    faces().list.mockResolvedValue({ success: false, error: 'EACCES' });
    render(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} config={DEFAULT_BG_CONFIG} />);
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByTestId('brain-backdrop')).toBeNull();
  });

  it('P2d listed: the backdrop gets the figure, framed like the woman', async () => {
    faces().list.mockResolvedValue({ success: true, data: [{ id: 'face-aaaaaa', name: 'A', createdAt: 1, spec: WOMAN_SPEC }] });
    render(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} config={DEFAULT_BG_CONFIG} />);
    const el = await screen.findByTestId('brain-backdrop');
    await waitFor(() => expect(el.dataset.portrait).toBe('true'));
    expect(el.dataset.shape).toBe('woman');
  });
});
