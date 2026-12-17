// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// Right after a release every window is released, so the real list shows no badge at all.
// This file pretends one window is not released yet, so the badge itself stays tested.
vi.mock('./builtinStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./builtinStore')>()),
  isUnreleasedBuiltin: (id: string) => id === 'review',
}));

import { BuiltinWidgetsGrid } from './BuiltinWidgetsGrid';

afterEach(() => cleanup());

describe('the « Next version » badge', () => {
  it('🚨 sits on the unreleased window, and on it alone', () => {
    render(<BuiltinWidgetsGrid t={(k: string) => k} compact={false} query="" />);
    const badges = screen.getAllByTestId('hub-next-version-badge');
    expect(badges).toHaveLength(1);
    // The badge sits under the window's name, in the same block.
    expect(badges[0]?.parentElement?.textContent).toContain('hub.builtin.items.review.name');
  });
});
