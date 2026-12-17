// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Pipe tables in a chat reply. The text below is a real local-model answer
 * (LFM3 1.7B summarising a research report, 2026-11-05), cut to its two
 * tables: the first after a blank line, the second glued under a bold line
 * that ends with a hard break, as the model wrote it.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import MiniMarkdown from './MiniMarkdown';
import { readTable, splitTableRow } from './markdownTable';

const REPLY = [
  '**Réponse : OUI, ET PLUS FORTEMENT.**',
  '',
  '| Corpus | n | Range | Rejets Holm < 0,01 |',
  '|---|---|---|---|',
  '| Prime IID (cycle 005bis) | 9592 | p ≤ 10⁵ | 554 |',
  '| **Prime OOD (cycle 014)** | **9592** | **p ∈ [10⁵, 10⁶]** | **646** |',
  '',
  '**Résultats détaillés (Rejets Holm < 0,01 par q)**  ',
  '| q | Rejets / total |',
  '|---|---|',
  '| 3 | 88/88 |',
  '| 5 | 88/88 |',
].join('\n');

describe('MiniMarkdown — pipe tables', () => {
  it('draws both tables of the reply, headers and cells, with no pipe left as text', () => {
    const { container } = render(<MiniMarkdown text={REPLY} />);
    const tables = container.querySelectorAll('table');
    expect(tables).toHaveLength(2);
    expect([...tables[0]!.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Corpus', 'n', 'Range', 'Rejets Holm < 0,01']);
    expect(tables[0]!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(tables[1]!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.textContent).not.toContain('|');
  });

  it('keeps inline formatting inside a cell', () => {
    const { container } = render(<MiniMarkdown text={REPLY} />);
    const bold = container.querySelector('table tbody tr:nth-child(2) td strong');
    expect(bold?.textContent).toBe('Prime OOD (cycle 014)');
  });

  it('leaves a line that only starts with a pipe as a sentence', () => {
    const { container } = render(<MiniMarkdown text={'| pas un tableau\nla suite'} />);
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).toContain('| pas un tableau');
  });
});

describe('markdownTable', () => {
  it('needs the separator under the header, as a reply still streaming has not sent it yet', () => {
    expect(readTable(['| a | b |'], 0)).toBeNull();
    expect(readTable(['| a | b |', '| c | d |'], 0)).toBeNull();
    expect(readTable(['| a | b |', '|:--|--:|', '| 1 | 2 |', 'after'], 0))
      .toEqual({ header: ['a', 'b'], rows: [['1', '2']], next: 3 });
  });

  it('keeps an escaped pipe inside its cell', () => {
    expect(splitTableRow('| a \\| b | c |  ')).toEqual(['a | b', 'c']);
  });
});
