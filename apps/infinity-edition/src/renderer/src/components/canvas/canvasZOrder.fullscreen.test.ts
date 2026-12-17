// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * fullscreenDrawnZ — the z the windows below a fullscreen one compare against
 * (field 2026-12-10: windows below showed through a Glass fullscreen panel).
 */
import { describe, it, expect } from 'vitest';
import { fullscreenDrawnZ, ON_TOP_Z_BASE } from './canvasZOrder';

const viewer = { id: 'images-1', visible: true, zIndex: 2 };
const logs = { id: 'dev-logs', visible: true, zIndex: 9 };

describe('fullscreenDrawnZ', () => {
  it('is the drawn z of the fullscreen window', () => {
    expect(fullscreenDrawnZ([viewer, logs], 'dev-logs')).toBe(9);
  });

  it('follows a fullscreen window kept on top to its drawn z', () => {
    expect(fullscreenDrawnZ([viewer, { ...logs, onTop: true }], 'dev-logs')).toBe(ON_TOP_Z_BASE);
  });

  it('is null with no fullscreen window, or one that is not on this board', () => {
    expect(fullscreenDrawnZ([viewer, logs], null)).toBeNull();
    expect(fullscreenDrawnZ([viewer, logs], undefined)).toBeNull();
    expect(fullscreenDrawnZ([viewer, logs], 'chat')).toBeNull();
    expect(fullscreenDrawnZ([viewer, { ...logs, visible: false }], 'dev-logs')).toBeNull();
  });
});
