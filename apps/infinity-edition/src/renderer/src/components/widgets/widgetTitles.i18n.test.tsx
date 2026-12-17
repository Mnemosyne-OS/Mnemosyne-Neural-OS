// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetTitles.i18n.test.tsx — the window titles that used to be literals
 * ("SOVEREIGN NOTES", "NEURAL MAP") reach the shell through t() (sweep G8).
 *
 * Settings, Governance and Skills translated theirs; these two did not, so a
 * German install read three English caps titles among translated ones. The
 * shell is mocked to a div that exposes the title it was given; the heavy
 * bodies (the Notes app, the three.js graph) are mocked away — only the
 * WIRING of the title is under test here, the keys' parity across the seven
 * locales is i18n-completeness.test.ts' job.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));
vi.mock('./NotesAppContent', () => ({ default: () => <div /> }));
vi.mock('../neural/NeuralGraph', () => ({ default: () => <div /> }));
vi.mock('./dev/DevLogsContent', () => ({ default: () => <div /> }));
vi.mock('./dev/DevDiagnosticsContent', () => ({ default: () => <div /> }));
vi.mock('./dev/DevDocsContent', () => ({ default: () => <div /> }));

import NotesWidget from './NotesWidget';
import NeuralMapWidget from './NeuralMapWidget';
import DevLogsWidget from './dev/DevLogsWidget';
import DevDiagnosticsWidget from './dev/DevDiagnosticsWidget';
import DevDocsWidget from './dev/DevDocsWidget';

const props = {
  id: 'x' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

describe('window titles come from the locale', () => {
  it('Notes is titled from notes.widgetTitle', () => {
    render(<NotesWidget {...props} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('Sovereign Notes');
    cleanup();
  });

  it('Neural Map is titled from neural.widgetTitle', () => {
    render(<NeuralMapWidget {...props} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('Neural Map');
    cleanup();
  });

  // The three dev windows wore "SYSTEM LOGS", "SYSTEM DIAGNOSTICS" and
  // "DEVELOPER DOCUMENTATION" in every language until the release i18n sweep.
  it('System logs is titled from devLogs.widgetTitle', () => {
    render(<DevLogsWidget {...props} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('System logs');
    cleanup();
  });

  it('System diagnostics is titled from devDiagnostics.title', () => {
    render(<DevDiagnosticsWidget {...props} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('System Diagnostics');
    cleanup();
  });

  it('Developer documentation is titled from devDocs.title', () => {
    render(<DevDocsWidget {...props} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('Developer Documentation');
    cleanup();
  });
});
