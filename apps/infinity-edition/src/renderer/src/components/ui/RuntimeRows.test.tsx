// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RuntimeRows.test.tsx — what Mnemosyne is holding in memory, one line each.
 *
 * The rules this list must never break: an unknown size renders "—", never a
 * fabricated 0; a busy runtime (or the one currently being dropped) is never
 * offered an unload button that would silently do nothing; and an empty list
 * only claims "nothing is loaded" through the caller's own empty-state text.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import RuntimeRows, { type LoadedRuntime } from './RuntimeRows';
import { runtimeSizeLabel } from './runtimeSizeLabels';
import { humanBytes } from '../../lib/humanBytes';

afterEach(() => { cleanup(); });

const t = (key: string) => key;
const rowStyle: React.CSSProperties = {};
const btnStyle: React.CSSProperties = {};

function rt(overrides: Partial<LoadedRuntime> = {}): LoadedRuntime {
  return {
    id: 'r1', kind: 'llm', detail: null, approxBytes: 2 * 1024 ** 3,
    device: 'cuda', busy: false,
    ...overrides,
  } as LoadedRuntime;
}

describe('runtimeSizeLabel', () => {
  it('formats bytes as rounded GB', () => {
    expect(runtimeSizeLabel(1.44 * 1024 ** 3)).toBe('1.4 GB');
  });

  it('renders an em dash for an unmeasured size — never a fabricated 0', () => {
    expect(runtimeSizeLabel(null)).toBe('—');
  });

  it('renders an em dash for a non-finite value too', () => {
    expect(runtimeSizeLabel(NaN)).toBe('—');
    expect(runtimeSizeLabel(Infinity)).toBe('—');
  });
});

describe('RuntimeRows', () => {
  it('shows the caller-provided empty state when nothing is loaded', () => {
    render(
      <RuntimeRows
        runtimes={[]} unloadingId={null} onUnload={vi.fn()}
        rowStyle={rowStyle} btnStyle={btnStyle} t={t}
      />,
    );
    expect(screen.getByText('devDiagnostics.runtime.empty')).toBeInTheDocument();
  });

  it('renders one row per runtime, with its size and unload control', () => {
    render(
      <RuntimeRows
        runtimes={[rt({ id: 'a' }), rt({ id: 'b', approxBytes: null })]}
        unloadingId={null} onUnload={vi.fn()}
        rowStyle={rowStyle} btnStyle={btnStyle} t={t}
      />,
    );
    expect(screen.getAllByText('devDiagnostics.runtime.unload')).toHaveLength(2);
    expect(screen.getByText(/^2 GB/)).toBeInTheDocument();
    expect(screen.getByText(/^— /)).toBeInTheDocument();
  });

  it('calls onUnload with the row id when its button is clicked', () => {
    const onUnload = vi.fn();
    render(
      <RuntimeRows
        runtimes={[rt({ id: 'target' })]} unloadingId={null} onUnload={onUnload}
        rowStyle={rowStyle} btnStyle={btnStyle} t={t}
      />,
    );
    fireEvent.click(screen.getByText('devDiagnostics.runtime.unload'));
    expect(onUnload).toHaveBeenCalledWith('target');
  });

  it('a BUSY runtime is never offered — its button stays disabled', () => {
    render(
      <RuntimeRows
        runtimes={[rt({ id: 'busy1', busy: true })]} unloadingId={null} onUnload={vi.fn()}
        rowStyle={rowStyle} btnStyle={btnStyle} t={t}
      />,
    );
    expect(screen.getByText('devDiagnostics.runtime.unload').closest('button')).toBeDisabled();
    // "in use" is surfaced in the size line, not silently hidden
    expect(screen.getByText(/devDiagnostics\.runtime\.inUse/)).toBeInTheDocument();
  });

  it('the runtime currently being dropped is also held disabled', () => {
    render(
      <RuntimeRows
        runtimes={[rt({ id: 'dropping' })]} unloadingId="dropping" onUnload={vi.fn()}
        rowStyle={rowStyle} btnStyle={btnStyle} t={t}
      />,
    );
    expect(screen.getByText('devDiagnostics.runtime.unload').closest('button')).toBeDisabled();
  });

  it('a sibling runtime stays enabled while another one is being dropped', () => {
    render(
      <RuntimeRows
        runtimes={[rt({ id: 'dropping' }), rt({ id: 'other' })]}
        unloadingId="dropping" onUnload={vi.fn()}
        rowStyle={rowStyle} btnStyle={btnStyle} t={t}
      />,
    );
    const buttons = screen.getAllByText('devDiagnostics.runtime.unload').map(el => el.closest('button'));
    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).not.toBeDisabled();
  });

  it('shows the detail suffix when present', () => {
    render(
      <RuntimeRows
        runtimes={[rt({ detail: 'mistral-7b' })]} unloadingId={null} onUnload={vi.fn()}
        rowStyle={rowStyle} btnStyle={btnStyle} t={t}
      />,
    );
    expect(screen.getByText('mistral-7b', { exact: false })).toBeInTheDocument();
  });
});

describe('the fingerprint model size (VoiceprintPanel uses humanBytes)', () => {
  it('a 26 MB model is never printed as zero', () => {
    // 🚨 The bug this exists for: the 26 MB fingerprint model went through the
    // GB-only label and read "0 GB" on screen — a MEASURED value shown as
    // nothing, which is the one thing a size must never do.
    expect(humanBytes(26_535_549)).toBe('25 MB');
    expect(runtimeSizeLabel(26_535_549)).toBe('0 GB');
  });
});
