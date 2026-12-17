// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GovernanceWidget.test.tsx — the WIRING, not the pieces.
 *
 * 🚨 Written because of the defect it catches. The health panel shipped with 16 green
 * tests of its own, a clean typecheck and 15 of 15 mutants dead, mounted in Settings ›
 * Governance — which is not what the menu-bar button opens. Every piece was correct and
 * nobody saw the panel. "Le nom a pas changé, l'interface pareil."
 *
 * So this mounts the window a human actually opens and asserts what is inside it, in
 * the order it is inside it. A container test is the only kind that can fail for this
 * reason.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import GovernanceWidget from './GovernanceWidget';
import { mockMnemo } from '../../../../test/setup';

const props = {
  id: 'governance' as never,
  initialX: 0,
  initialY: 0,
  zIndex: 1,
  canvasRef: createRef<HTMLDivElement>(),
  others: [],
  onFocus: vi.fn(),
  onClose: vi.fn(),
  onDragEnd: vi.fn(),
  onResizeEnd: vi.fn(),
  onGuide: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.health.scan.mockResolvedValue({
    success: true,
    data: { at: '2026-09-17T00:00:00.000Z', durationMs: 5, deep: false, findings: [] },
  });
});

describe('GovernanceWidget — what the menu-bar button actually opens', () => {
  it('contains the memory health panel', async () => {
    render(<GovernanceWidget {...props} />);
    // The panel's own idle line: present means the section is mounted, not merely
    // importable. This is the assertion that was missing.
    // ⚠️ Awaited because DuplicatesPanel below it DOES fetch on mount, and an
    // unsettled update prints an act() warning that would bury a real one.
    await waitFor(() => expect(screen.getByText(/Nothing measured yet/)).toBeTruthy());
  });

  it('still contains the duplicate arbitration it was built for, and LABELS it', async () => {
    render(<GovernanceWidget {...props} />);
    await waitFor(() => expect(screen.getByText(/Nothing measured yet/)).toBeTruthy());
    // 🚨 The window used to be NAMED after this section, so renaming the window left
    // it as an unlabelled block of UI. Adding a panel above something is how the
    // something below loses its name.
    expect(screen.getByText('Duplicate management')).toBeTruthy();
  });

  it('is named after everything it holds, and says it ONCE', async () => {
    render(<GovernanceWidget {...props} />);
    await waitFor(() => expect(screen.getByText(/Nothing measured yet/)).toBeTruthy());
    // Exactly one: the window header. A section heading repeating it underneath is
    // the same words twice in 40 pixels.
    expect(screen.getAllByText('Memory health')).toHaveLength(1);
  });

  it('holds the version families between the health report and the duplicates (doc 261)', async () => {
    render(<GovernanceWidget {...props} />);
    await waitFor(() => expect(screen.getByText(/no document has an older version/i)).toBeTruthy());
    const scroll = screen.getByTestId('governance-scroll');
    const text = scroll.textContent ?? '';
    const versions = text.indexOf('Versions of one document');
    expect(versions).toBeGreaterThan(text.indexOf('Nothing measured yet'));
    expect(versions).toBeLessThan(text.indexOf('Duplicate management'));
  });

  it('keeps its content off the rounded border: the scroll area has a side inset', async () => {
    render(<GovernanceWidget {...props} />);
    await waitFor(() => expect(screen.getByText(/Nothing measured yet/)).toBeTruthy());
    const style = screen.getByTestId('governance-scroll').style;
    expect(parseFloat(style.paddingLeft)).toBeGreaterThan(0);
    expect(parseFloat(style.paddingRight)).toBeGreaterThan(0);
  });

  it('measures nothing just by being opened', async () => {
    render(<GovernanceWidget {...props} />);
    await waitFor(() => expect(screen.getByText(/Nothing measured yet/)).toBeTruthy());
    // The quick pass stats every registry row. Opening a window is not a request
    // for it, and this window is one click from the menu bar.
    expect(mockMnemo.health.scan).not.toHaveBeenCalled();
  });
});
