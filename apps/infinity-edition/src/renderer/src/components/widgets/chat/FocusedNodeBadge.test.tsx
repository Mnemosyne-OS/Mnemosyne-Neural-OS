// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FocusedNodeBadge.test.tsx — had no i18n at all ("Vault: ", "Default", "Clear
 * focus" hardcoded), and zero test coverage. Covers that the badge now reads
 * its strings from the real i18n system (through the actual locale files, not
 * a stub) rather than the hardcoded English it used to carry.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { FocusedNodeBadge } from './FocusedNodeBadge';
import { setLang } from '../../../i18n/useI18n';
import type { FocusedNode } from './chatTypes';

const node = (over: Partial<FocusedNode> = {}): FocusedNode => ({
  label: 'Some Chronicle',
  vaultId: 'v1',
  vaultName: 'Research',
  spineType: 'CONCEPT',
  vectorDim: '768',
  degree: 3,
  ...over,
});

describe('FocusedNodeBadge', () => {
  afterEach(() => {
    cleanup();
    setLang('en');
  });

  it('🚨 follows the app language — French included, not hardcoded English', () => {
    // The badge used to hardcode "Vault: ", "Default" and "Clear focus" with
    // no useI18n() at all. A regression back to that would render the exact
    // same English text no matter what setLang says — this is the assertion
    // that actually distinguishes "goes through t()" from "coincidentally
    // matches the English default".
    setLang('fr');
    render(<FocusedNodeBadge node={node()} onClear={vi.fn()} />);
    expect(screen.getByText('Coffre : Research')).toBeInTheDocument();
    expect(screen.getByTitle('Effacer le focus')).toBeInTheDocument();
  });

  it('shows the vault name and a working clear button', () => {
    render(<FocusedNodeBadge node={node()} onClear={vi.fn()} />);
    expect(screen.getByText('Vault: Research')).toBeInTheDocument();
    expect(screen.getByTitle('Clear focus')).toBeInTheDocument();
  });

  it('falls back to a translated "Default" when no vault name is set, not the raw string being absent', () => {
    render(<FocusedNodeBadge node={node({ vaultName: '' })} onClear={vi.fn()} />);
    expect(screen.getByText('Vault: Default')).toBeInTheDocument();
  });

  it('the clear button calls onClear', () => {
    const onClear = vi.fn();
    render(<FocusedNodeBadge node={node()} onClear={onClear} />);
    screen.getByTitle('Clear focus').click();
    expect(onClear).toHaveBeenCalledOnce();
  });
});
