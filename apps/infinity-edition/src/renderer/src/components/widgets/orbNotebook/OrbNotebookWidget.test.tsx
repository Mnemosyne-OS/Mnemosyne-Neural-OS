// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's notebook window (doc 207 §6): install offered only on a click,
 * labels sent on a click, and the share sends back exactly what it previewed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import type { ComponentProps } from 'react';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));

import OrbNotebookWidget from '../OrbNotebookWidget';
import { canShare, filterCounts, inFilter, needsDownload, percent, tickedIds, type NotebookEntryView } from './orbNotebookModel';

const nb = () => window.mnemo.orbNotebook as unknown as { [K in keyof typeof window.mnemo.orbNotebook]: ReturnType<typeof vi.fn> };
const STATS = { read: 10, flags: 2, labelled: 1, commands: 1, precision: 1, kindAgreement: 1, shared: 0, days: 1, flagsPerDayMedian: 2 };
const ENTRIES: NotebookEntryView[] = [
  { id: 'b', at: 2, text: 'Mets de la musique relaxante', lang: 'fr', router: 'ask', d1: 'action', confidence: 0.96 },
  { id: 'a', at: 1, text: 'Ferme Atlas et ouvre la vitrine.', lang: 'fr', router: 'ask', d1: 'action', confidence: 0.94, label: { verdict: 'command', kind: 'window', at: 1 } },
];

function ready(entries = ENTRIES, enabled = true) {
  nb().status.mockResolvedValue({ success: true, data: { supported: true, ready: true, enabled, bytes: 444_767_952, installing: null, threshold: 0.9, stats: STATS, hasToken: true, dataset: 'Mnemosyne-OS/orb-intents' } });
  nb().list.mockResolvedValue({ success: true, data: { entries, stats: STATS } });
}

const shell = {} as ComponentProps<typeof OrbNotebookWidget>;

beforeEach(() => {
  for (const fn of Object.values(nb())) fn.mockClear?.();
});

describe('orbNotebookModel', () => {
  it('filters and counts, and only a labelled, unshared, unrefused line can be ticked', () => {
    expect(filterCounts(ENTRIES)).toEqual({ todo: 1, command: 1, no: 0, shared: 0, all: 2 });
    expect(inFilter(ENTRIES[0]!, 'todo')).toBe(true);
    expect(canShare(ENTRIES[0]!)).toBe(false);
    expect(canShare(ENTRIES[1]!)).toBe(true);
    expect(canShare({ ...ENTRIES[1]!, share: { state: 'never', at: 1 } })).toBe(false);
    expect(tickedIds(ENTRIES, new Set(['a', 'b']))).toEqual(['a']);
    expect(percent(null)).toBeNull();
    expect(percent(2 / 3)).toBe(67);
  });
});

describe('OrbNotebookWidget', () => {
  it('not installed: says what the download is and starts nothing before the click', async () => {
    nb().status.mockResolvedValue({ success: true, data: { supported: true, ready: false, enabled: false, bytes: 444_767_952, installing: null, threshold: 0.9, stats: { ...STATS, read: 0 }, hasToken: false, dataset: 'Mnemosyne-OS/orb-intents' } });
    nb().list.mockResolvedValue({ success: true, data: { entries: [], stats: STATS } });
    render(<OrbNotebookWidget {...shell} />);
    const button = await screen.findByRole('button', { name: /445/ });
    expect(nb().install).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(nb().install).toHaveBeenCalledTimes(1));
  });

  it('a list that cannot be read says so, with a retry', async () => {
    nb().status.mockResolvedValue({ success: false, error: 'DISK' });
    nb().list.mockResolvedValue({ success: false, error: 'DISK' });
    render(<OrbNotebookWidget {...shell} />);
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
  });

  it('labels a flag on a click', async () => {
    ready();
    render(<OrbNotebookWidget {...shell} />);
    const row = (await screen.findAllByTestId('orb-notebook-entry'))[0]!;
    expect(row.textContent).toContain('Mets de la musique relaxante');
    fireEvent.click(within(row).getAllByRole('button')[0]!);
    await waitFor(() => expect(nb().label).toHaveBeenCalledWith('b', 'command', undefined));
  });

  it('shares exactly the previewed file and the previewed ids', async () => {
    ready();
    nb().preview.mockResolvedValue({ success: true, data: { content: '{"text":"Ferme Atlas"}\n', ids: ['a'], account: 'YAKA001', tokenVerdict: 'valid', dataset: 'Mnemosyne-OS/orb-intents' } });
    nb().share.mockResolvedValue({ success: true, data: { pr: 'https://huggingface.co/datasets/Mnemosyne-OS/orb-intents/discussions/1' } });
    render(<OrbNotebookWidget {...shell} />);
    fireEvent.click(await screen.findByRole('tab', { name: /all|toutes/i }));
    const shared = (await screen.findAllByTestId('orb-notebook-entry')).find((r) => r.textContent?.includes('Ferme Atlas'))!;
    const boxes = within(shared).getAllByRole('checkbox');
    fireEvent.click(boxes[boxes.length - 1]!);
    const previewButton = screen.getAllByRole('button').find((b) => /\(1/.test(b.textContent ?? ''))!;
    fireEvent.click(previewButton);
    expect((await screen.findByTestId('orb-notebook-preview')).textContent).toBe('{"text":"Ferme Atlas"}\n');
    expect(nb().preview).toHaveBeenCalledWith(['a'], '');
    const send = screen.getAllByRole('button').find((b) => b.className.includes('primary') && !b.hasAttribute('disabled') && b.closest('.on-preview'))!;
    fireEvent.click(send);
    await waitFor(() => expect(nb().share).toHaveBeenCalledWith(['a'], '{"text":"Ferme Atlas"}\n', ''));
  });

  it('a dataset not open yet is said plainly', async () => {
    ready();
    nb().preview.mockResolvedValue({ success: true, data: { content: 'x\n', ids: ['a'], account: 'YAKA001', tokenVerdict: 'valid', dataset: 'Mnemosyne-OS/orb-intents' } });
    nb().share.mockResolvedValue({ success: false, error: 'DATASET_MISSING' });
    render(<OrbNotebookWidget {...shell} />);
    fireEvent.click(await screen.findByRole('tab', { name: /all|toutes/i }));
    const shared = (await screen.findAllByTestId('orb-notebook-entry')).find((r) => r.textContent?.includes('Ferme Atlas'))!;
    const boxes = within(shared).getAllByRole('checkbox');
    fireEvent.click(boxes[boxes.length - 1]!);
    fireEvent.click(screen.getAllByRole('button').find((b) => /\(1/.test(b.textContent ?? ''))!);
    await screen.findByTestId('orb-notebook-preview');
    fireEvent.click(screen.getAllByRole('button').find((b) => b.className.includes('primary') && b.closest('.on-preview'))!);
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => /dataset|données|datos/i.test(a.textContent ?? ''))).toBe(true);
  });

  it('a window opened during the download shows its progress, not the download button', async () => {
    nb().status.mockResolvedValue({ success: true, data: { supported: true, ready: false, enabled: false, bytes: 444_767_952, installing: { pct: 42 }, threshold: 0.9, stats: STATS, hasToken: false, dataset: 'Mnemosyne-OS/orb-intents' } });
    nb().list.mockResolvedValue({ success: true, data: { entries: [], stats: STATS } });
    render(<OrbNotebookWidget {...shell} />);
    expect((await screen.findByRole('status')).textContent).toContain('42');
    expect(screen.queryByRole('button', { name: /445/ })).toBeNull();
  });

  // 2026-11-14 (voix-retirer-modele-verif): Settings › Voice › Orb learned to
  // ask twice before deleting the 440 MB model, and this window, one button
  // away, still deleted it on the first click.
  it('removing the model takes two clicks: the first arms the button, the second removes', async () => {
    ready();
    render(<OrbNotebookWidget {...shell} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the model' }));
    expect(nb().remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: remove the model' }));
    await waitFor(() => expect(nb().remove).toHaveBeenCalledOnce());
  });

  it('the armed removal falls back after 4 s, and nothing is removed', async () => {
    ready();
    render(<OrbNotebookWidget {...shell} />);
    const remove = await screen.findByRole('button', { name: 'Remove the model' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(remove);
      expect(screen.getByRole('button', { name: 'Confirm: remove the model' })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(4000); });
      expect(screen.getByRole('button', { name: 'Remove the model' })).toBeTruthy();
      expect(nb().remove).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says what the router did in words, never its code name', async () => {
    ready();
    render(<OrbNotebookWidget {...shell} />);
    const row = (await screen.findAllByTestId('orb-notebook-entry'))[0]!;
    expect(row.textContent).not.toMatch(/\bask\b/);
  });

  it('without an account the send stays off, and an unreachable Hub is not called a missing token', async () => {
    ready();
    nb().preview.mockResolvedValue({ success: true, data: { content: 'x', ids: ['a'], account: null, tokenVerdict: 'unreachable', dataset: 'Mnemosyne-OS/orb-intents' } });
    render(<OrbNotebookWidget {...shell} />);
    fireEvent.click(await screen.findByRole('tab', { name: /all|toutes/i }));
    const shared = (await screen.findAllByTestId('orb-notebook-entry')).find((r) => r.textContent?.includes('Ferme Atlas'))!;
    const boxes = within(shared).getAllByRole('checkbox');
    fireEvent.click(boxes[boxes.length - 1]!);
    fireEvent.click(screen.getAllByRole('button').find((b) => /\(1/.test(b.textContent ?? ''))!);
    const pre = await screen.findByTestId('orb-notebook-preview');
    const wrap = pre.closest('.on-preview')!;
    expect(within(wrap as HTMLElement).getByRole('button').hasAttribute('disabled')).toBe(true);
    expect(wrap.textContent).toMatch(/is not responding|ne répond pas/);
  });
});

describe('on but no model installed (doc 207 §13.5)', () => {
  it('the model says it only when on, not installed, and no download runs', () => {
    const base = { supported: true, ready: false, enabled: true, installing: null };
    expect(needsDownload(base)).toBe(true);
    expect(needsDownload({ ...base, enabled: false })).toBe(false);
    expect(needsDownload({ ...base, ready: true })).toBe(false);
    expect(needsDownload({ ...base, supported: false })).toBe(false);
    expect(needsDownload({ ...base, installing: { pct: 3 } })).toBe(false);
    expect(needsDownload(null)).toBe(false);
  });

  it('the window says the model must be downloaded again, next to the download button', async () => {
    nb().status.mockResolvedValue({ success: true, data: { supported: true, ready: false, enabled: true, bytes: 1_099_629_888, installing: null, threshold: 0.8, stats: STATS, hasToken: false, dataset: 'Mnemosyne-OS/orb-intents' } });
    nb().list.mockResolvedValue({ success: true, data: { entries: [], stats: STATS } });
    render(<OrbNotebookWidget {...shell} />);
    expect((await screen.findByText(/turned on, but no model is installed/i)).getAttribute('role')).toBe('status');
    expect(screen.getByRole('button', { name: /download the model/i })).toBeTruthy();
  });
});
