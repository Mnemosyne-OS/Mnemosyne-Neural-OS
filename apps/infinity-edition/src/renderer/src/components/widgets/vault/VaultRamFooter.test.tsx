// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultRamFooter.test.tsx — the strip at the bottom of the vault pad.
 *
 * The rule it exists to keep: a bar of zeros permanently on screen reads as a
 * broken gauge, not an idle machine — so both rows are ABSENT until there is
 * something real to report, and the wording for "what DocWatch is doing" picks
 * between four mutually exclusive states that had no test exercising the
 * branching at all.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import VaultRamFooter from './VaultRamFooter';
import type { DocWatchEvent } from '../../../hooks/useDocWatch';

// The component calls t() with no params and does its own {file} .replace() —
// see VaultRamFooter.tsx — so this stub only needs to resolve the key.
function t(key: string): string {
  const table: Record<string, string> = {
    'vaultWidget.vectorEncoding': 'Vector encoding — {file}',
    'vaultWidget.wordIndexing': 'Word indexing — {file}',
    'vaultWidget.mnemonicConsolidation': 'Mnemonic consolidation — {file}',
    'vaultWidget.encoded': 'Encoded — {file}',
    'vaultWidget.pipelineInactive': 'Pipeline inactive',
    'vaultWidget.systemRam': 'System RAM',
  };
  return table[key] ?? key;
}

function event(over: Partial<DocWatchEvent> = {}): DocWatchEvent {
  return {
    type: 'embedding', vaultId: 'v1', vaultName: 'Dev', fileName: 'notes.md',
    filePath: '/vaults/dev/notes.md', timestamp: new Date().toISOString(),
    ...over,
  };
}

afterEach(cleanup);

describe('VaultRamFooter — absence, not a zeroed gauge', () => {
  it('renders nothing at all when there is nothing to report', () => {
    const { container } = render(
      <VaultRamFooter dwActive={false} dwLast={null} ram={null} t={t} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows only the RAM row when DocWatch has never run this session', () => {
    render(
      <VaultRamFooter dwActive={false} dwLast={null} ram={{ usedGB: 4, totalGB: 16, pct: 25 }} t={t} />,
    );
    expect(screen.getByText('System RAM')).toBeInTheDocument();
    expect(screen.queryByText(/Pipeline inactive|Vector encoding|Consolidation|Encoded/)).not.toBeInTheDocument();
  });
});

describe('VaultRamFooter — the DocWatch line, four mutually exclusive states', () => {
  it('names the file being vector-encoded while active', () => {
    render(<VaultRamFooter dwActive dwLast={event({ type: 'embedding', fileName: 'thesis.pdf' })} ram={null} t={t} />);
    expect(screen.getByText('Vector encoding — thesis.pdf')).toBeInTheDocument();
  });

  it('[LEXICAL-ONLY] a words-only vault is "word indexing", never "vector encoding" — no vector is computed', () => {
    render(<VaultRamFooter dwActive dwLast={event({ type: 'indexing', fileName: 'gate.ts' })} ram={null} t={t} />);
    expect(screen.getByText('Word indexing — gate.ts')).toBeInTheDocument();
    expect(screen.queryByText(/Vector encoding/)).toBeNull();
  });

  it('falls back to an ellipsis file name for a non-embedding active event', () => {
    render(<VaultRamFooter dwActive dwLast={event({ type: 'detected', fileName: 'x.md' })} ram={null} t={t} />);
    expect(screen.getByText('Mnemonic consolidation — x.md')).toBeInTheDocument();
  });

  it('still says consolidation while active even with no event at all yet', () => {
    // dwActive can go true before the first event of THIS session lands.
    render(<VaultRamFooter dwActive dwLast={null} ram={null} t={t} />);
    expect(screen.getByText('Mnemonic consolidation — …')).toBeInTheDocument();
  });

  it('reports the last file encoded once the pipeline goes idle', () => {
    render(<VaultRamFooter dwActive={false} dwLast={event({ type: 'ingested', fileName: 'log.txt' })} ram={null} t={t} />);
    expect(screen.getByText('Encoded — log.txt')).toBeInTheDocument();
  });

  it('says the pipeline is inactive for any other idle event (e.g. skipped, error)', () => {
    render(<VaultRamFooter dwActive={false} dwLast={event({ type: 'error' })} ram={null} t={t} />);
    expect(screen.getByText('Pipeline inactive')).toBeInTheDocument();
  });

  it('shows the vector dimension only when the event actually carries one', () => {
    const { rerender } = render(
      <VaultRamFooter dwActive dwLast={event({ type: 'embedding', vectorDim: 768 })} ram={null} t={t} />,
    );
    expect(screen.getByText('768D')).toBeInTheDocument();
    rerender(<VaultRamFooter dwActive dwLast={event({ type: 'embedding', vectorDim: undefined })} ram={null} t={t} />);
    expect(screen.queryByText(/\dD$/)).not.toBeInTheDocument();
  });
});

describe('VaultRamFooter — the RAM row', () => {
  it('reads the used/total pair', () => {
    render(<VaultRamFooter dwActive={false} dwLast={null} ram={{ usedGB: 8.2, totalGB: 32, pct: 25.6 }} t={t} />);
    expect(screen.getByText('8.2 / 32 GB')).toBeInTheDocument();
  });

  it('is calm below the warning threshold', () => {
    render(<VaultRamFooter dwActive={false} dwLast={null} ram={{ usedGB: 4, totalGB: 16, pct: 50 }} t={t} />);
    expect(screen.getByText('4 / 16 GB').style.color).toBe('var(--text-secondary)');
  });

  it('turns amber past 75%', () => {
    // jsdom normalises a fully opaque rgba() to rgb() — assert on the channels.
    render(<VaultRamFooter dwActive={false} dwLast={null} ram={{ usedGB: 13, totalGB: 16, pct: 81 }} t={t} />);
    expect(screen.getByText('13 / 16 GB').style.color).toBe('rgb(255, 159, 10)');
  });

  it('turns red past 90%', () => {
    render(<VaultRamFooter dwActive={false} dwLast={null} ram={{ usedGB: 15, totalGB: 16, pct: 94 }} t={t} />);
    expect(screen.getByText('15 / 16 GB').style.color).toBe('rgb(255, 69, 58)');
  });

  it('never fills the bar past 100%, however high the reading', () => {
    const { container } = render(
      <VaultRamFooter dwActive={false} dwLast={null} ram={{ usedGB: 20, totalGB: 16, pct: 125 }} t={t} />,
    );
    const bar = container.querySelector('div[style*="width"]') as HTMLElement;
    expect(bar.style.width).toBe('100%');
  });
});

describe('VaultRamFooter — does not fight the canvas for the pointer', () => {
  it('stops a pointerdown on the RAM row from reaching the canvas below it', () => {
    const onCanvasPointerDown = vi.fn();
    render(
      <div onPointerDown={onCanvasPointerDown}>
        <VaultRamFooter dwActive={false} dwLast={null} ram={{ usedGB: 4, totalGB: 16, pct: 25 }} t={t} />
      </div>,
    );
    // "System RAM" → its row (space-between) → the footer's own RAM div, the
    // one carrying onPointerDown.
    const row = screen.getByText('System RAM').parentElement!.parentElement!;
    row.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onCanvasPointerDown).not.toHaveBeenCalled();
  });
});
