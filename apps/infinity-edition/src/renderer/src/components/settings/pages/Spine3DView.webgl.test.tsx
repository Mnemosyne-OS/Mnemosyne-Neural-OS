// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Spine3DView — the Spine Studio's 3D constellation on a machine that refuses
 * WebGL: a sentence that points at the list view, never an empty frame.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import Spine3DView from './Spine3DView';
import { resetWebGLVerdictForTests } from '../../neural/webglSupport';

afterEach(() => { cleanup(); resetWebGLVerdictForTests(undefined); });

describe('Spine3DView — no WebGL', () => {
  it('says the 3D view cannot run here and names the list view', () => {
    resetWebGLVerdictForTests({ ok: false, reason: 'none' });
    render(<Spine3DView tree={[]} />);
    expect(screen.getByText(/list shows the same spines/)).toBeTruthy();
  });

  it('reports a renderer that throws at creation instead of throwing out of the mount', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    // jsdom has no WebGL: three's constructor throws, as it does on a refused GPU.
    resetWebGLVerdictForTests({ ok: true });
    render(<Spine3DView tree={[]} />);
    expect(screen.getByText(/list shows the same spines/)).toBeTruthy();
    err.mockRestore();
  });
});
