// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PlaneTextScan, { type PlaneTextScanProps } from './PlaneTextScan';
import type { ScanLine } from './textScanModel';

const L = (text: string): ScanLine => ({ text, score: 1, quad: [[0, 0], [1, 0], [1, 1]], box: { x: 0, y: 0, w: 0.5, h: 0.1 } });

function show(over: Partial<PlaneTextScanProps> = {}) {
  const h = {
    onPick: vi.fn(), onCopy: vi.fn(), onEditAI: vi.fn(), onEditLocal: vi.fn(), onClose: vi.fn(),
  };
  const props: PlaneTextScanProps = { lines: [L('SOLDES -50%'), L('Samedi 12 octobre')], pick: null, busy: false, ...h, ...over };
  const view = render(<PlaneTextScan {...props} />);
  return { h, props, view };
}

beforeEach(() => { localStorage.setItem('mnemo_lang', 'en'); });
afterEach(cleanup);

describe('PlaneTextScan (doc 92 §20)', () => {
  it('lists every line; each one and all of them can be copied', () => {
    const { h } = show();
    expect(screen.getByText('SOLDES -50%')).toBeInTheDocument();
    fireEvent.click(screen.getAllByLabelText('Copy')[1]!);
    expect(h.onCopy).toHaveBeenCalledWith('Samedi 12 octobre');
    fireEvent.click(screen.getByTestId('text-copy-all'));
    expect(h.onCopy).toHaveBeenCalledWith('SOLDES -50%\nSamedi 12 octobre');
  });

  it('a picked line opens with its words; the two ways to change it send the new words', () => {
    const { h } = show({ pick: 0 });
    const box = screen.getByLabelText('New text') as HTMLInputElement;
    expect(box.value).toBe('SOLDES -50%');
    // Unchanged words: asking a model to redraw the same text would bill for nothing.
    expect(screen.getByTestId('text-edit-ai')).toBeDisabled();
    fireEvent.change(box, { target: { value: 'PROMO -30%' } });
    fireEvent.click(screen.getByTestId('text-edit-ai'));
    expect(h.onEditAI).toHaveBeenCalledWith(0, 'PROMO -30%');
    fireEvent.click(screen.getByTestId('text-edit-local'));
    expect(h.onEditLocal).toHaveBeenCalledWith(0, 'PROMO -30%');
  });

  it('empty words: the local button says it only erases', () => {
    show({ pick: 1 });
    fireEvent.change(screen.getByLabelText('New text'), { target: { value: '' } });
    expect(screen.getByTestId('text-edit-local').textContent).toContain('Erase this line');
  });

  it('while a job runs, the edits wait', () => {
    show({ pick: 0, busy: true });
    expect(screen.getByTestId('text-edit-local')).toBeDisabled();
  });

  it('says it is reading, says why it failed, and offers the one fix it knows', () => {
    const { view } = show({ lines: [], scanning: true });
    expect(screen.getByTestId('text-scanning')).toBeInTheDocument();
    expect(screen.queryByText('No text found in this picture.')).toBeNull();
    const onOpenSettings = vi.fn();
    view.rerender(
      <PlaneTextScan lines={[]} pick={null} busy={false} onPick={vi.fn()} onCopy={vi.fn()} onEditAI={vi.fn()}
        onEditLocal={vi.fn()} onClose={vi.fn()} error="needs the engine" onOpenSettings={onOpenSettings} />,
    );
    expect(screen.getByText('needs the engine')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('text-open-settings'));
    expect(onOpenSettings).toHaveBeenCalled();
    // An error is not "no text": the two must never read the same.
    expect(screen.queryByText('No text found in this picture.')).toBeNull();
  });

  it('a picture with no text says so', () => {
    show({ lines: [] });
    expect(screen.getByText('No text found in this picture.')).toBeInTheDocument();
  });
});
