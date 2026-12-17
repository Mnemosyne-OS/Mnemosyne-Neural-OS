// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OverlapSection.test.tsx — the cross-vault overlap scan and resolve flow.
 *
 * The scan never runs on mount (it is heavy and used to freeze the panel on
 * open), so every state here starts from an explicit press of the button. What
 * is pinned: the three states (idle / scanning / data), that an empty result
 * reads as "nothing overlapping" rather than an error, that a failure is shown
 * rather than swallowed, and that resolving one row re-scans afterwards.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import OverlapSection from './OverlapSection';
import { mockMnemo } from '../../../../test/setup';

/** The armed label of a resolve button (GOV-3). */
const purgeLabel = (n: number) => `Purge ${n} duplicate chronicles?`;

const action = {
  winnerVaultId: 'notes', winnerDisplayName: 'NOTES',
  loserVaultId: 'dev', loserDisplayName: 'DEV',
  ancestorPath: 'projects', excludedPath: 'projects/notes',
  ignoreGlobs: ['projects/notes/**'], duplicateCount: 12,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.overlap.scan.mockResolvedValue({ success: true, data: { plan: { actions: [], totalDuplicates: 0 } } });
  mockMnemo.overlap.resolve.mockResolvedValue({ success: true, data: { report: { actions: [], totalPurged: 0, totalRuled: 0 } } });
});

describe('OverlapSection — before any scan', () => {
  it('runs nothing on mount, and says so', () => {
    render(<OverlapSection />);
    expect(mockMnemo.overlap.scan).not.toHaveBeenCalled();
    expect(screen.getByText(/No scan yet/)).toBeTruthy();
  });
});

describe('OverlapSection — scanning', () => {
  it('scans on the button press, and reports no overlap as good news, not an error', async () => {
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    expect(mockMnemo.overlap.scan).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText(/No overlapping folder/)).toBeTruthy());
    expect(screen.queryByText(/failed/i)).toBeNull();
  });

  it('lists a returned overlap with its counts and names', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    expect(await screen.findByText('projects/notes')).toBeTruthy();
    expect(screen.getByText(/kept by NOTES/)).toBeTruthy();
    expect(screen.getByText(/excluded from DEV/)).toBeTruthy();
    expect(screen.getByText(/12 duplicate chronicles/)).toBeTruthy();
    expect(screen.getByText('Resolve all')).toBeTruthy();
  });

  it('shows the failure rather than an empty list', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: false, error: 'vault locked' });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    expect(await screen.findByText('vault locked')).toBeTruthy();
    // Not the "nothing found" branch, which would be silently reassuring.
    expect(screen.queryByText(/No overlapping folder/)).toBeNull();
  });

  it('surfaces a thrown rejection the same way as a reported failure', async () => {
    mockMnemo.overlap.scan.mockRejectedValueOnce(new Error('bridge dead'));
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    expect(await screen.findByText(/bridge dead/)).toBeTruthy();
  });

  it('relabels the button "Rescan" once a scan has run', async () => {
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    expect(await screen.findByText('Rescan')).toBeTruthy();
  });
});

describe('OverlapSection — resolving', () => {
  it('resolves one row, reports the purge count, and re-scans', async () => {
    mockMnemo.overlap.scan
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } })
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [], totalDuplicates: 0 } } });
    mockMnemo.overlap.resolve.mockResolvedValueOnce({
      success: true, data: { report: { actions: [action], totalPurged: 12, totalRuled: 1 } },
    });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve'));
    fireEvent.click(screen.getByText(purgeLabel(12)));
    expect(await screen.findByText(/12 duplicate chronicles purged/)).toBeTruthy();
    expect(mockMnemo.overlap.resolve).toHaveBeenCalledWith({ mode: 'manual', pairs: [{ vault: 'dev', folder: 'projects/notes', expected: 12 }] });
    // The re-scan after resolving is what clears the row from the list.
    await waitFor(() => expect(screen.queryByText('projects/notes')).toBeNull());
    expect(mockMnemo.overlap.scan).toHaveBeenCalledTimes(2);
  });

  it('resolves all at once from the header button', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve all'));
    // GOV-3: the sweep is confirmed in its dialog, whose confirm button carries the same words.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Resolve all' }));
    // The rows the dialog listed, never « all »: each pair with the count it showed.
    await waitFor(() => expect(mockMnemo.overlap.resolve).toHaveBeenCalledWith({ mode: 'auto', pairs: [{ vault: 'dev', folder: 'projects/notes', expected: 12 }] }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the resolve failure instead of a fabricated purge count', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    mockMnemo.overlap.resolve.mockResolvedValueOnce({ success: false, error: 'purge refused' });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve'));
    fireEvent.click(screen.getByText(purgeLabel(12)));
    expect(await screen.findByText('purge refused')).toBeTruthy();
    expect(screen.queryByText(/duplicate chronicles purged/)).toBeNull();
  });

  it('disables every resolve control while one is in flight', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    let release: (v: unknown) => void = () => {};
    mockMnemo.overlap.resolve.mockReturnValueOnce(new Promise((r) => { release = r; }));
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve'));
    fireEvent.click(screen.getByText(purgeLabel(12)));
    expect(await screen.findByText('Resolving…')).toBeTruthy();
    expect((screen.getByText('Rescan') as HTMLButtonElement).disabled).toBe(true);

    release({ success: true, data: { report: { actions: [], totalPurged: 12, totalRuled: 1 } } });
    await waitFor(() => expect((screen.getByText('Rescan') as HTMLButtonElement).disabled).toBe(false));
  });
});

/**
 * GOV-3 (2026-11-14): a purge nothing in the app can undo is never one click.
 * A row takes two: the first arms the button and names what is about to go,
 * only the second reaches main. « Resolve all », a loss bigger than one row,
 * opens a dialog that lists every folder and its count. And the subtitle no
 * longer promises a « reversible » that no button delivers.
 */
describe('OverlapSection — no purge in one click (GOV-3)', () => {
  const other = { ...action, excludedPath: 'projects/research', loserVaultId: 'dev', duplicateCount: 30 };

  it('one click on a row purges nothing and names the count; the second click purges', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve'));
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();
    expect(screen.getByText(purgeLabel(12))).toBeTruthy();

    fireEvent.click(screen.getByText(purgeLabel(12)));
    await waitFor(() => expect(mockMnemo.overlap.resolve).toHaveBeenCalledWith({ mode: 'manual', pairs: [{ vault: 'dev', folder: 'projects/notes', expected: 12 }] }));
  });

  it('« Resolve all » opens a dialog that lists each folder and the total, and purges nothing by itself', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action, other], totalDuplicates: 42 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/research');

    fireEvent.click(screen.getByText('Resolve all'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(purgeLabel(42))).toBeTruthy();
    expect(within(dialog).getByText('projects/notes')).toBeTruthy();
    expect(within(dialog).getByText('projects/research')).toBeTruthy();
    expect(within(dialog).getByText('12 duplicate chronicles')).toBeTruthy();
    expect(within(dialog).getByText('30 duplicate chronicles')).toBeTruthy();
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();
  });

  it('« Cancel » and Escape close the dialog and touch nothing', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve all'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByText('Resolve all'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();
  });

  it('an armed button disarms by itself after 4 s', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByText('Resolve'));
      expect(screen.getByText(purgeLabel(12))).toBeTruthy();
      act(() => { vi.advanceTimersByTime(4000); });
      expect(screen.getByText('Resolve')).toBeTruthy();
      expect(screen.queryByText(purgeLabel(12))).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();
  });

  it('the subtitle promises no undo the app does not offer', () => {
    render(<OverlapSection />);
    expect(screen.queryByText(/reversibl/i)).toBeNull();
    expect(screen.getByText(/Resolving keeps the most specific vault/)).toBeTruthy();
  });
});

/**
 * GOV-3, second pass (2026-11-14): what a confirmation announces is what main
 * purges. Main resolves a FOLDER (`overlap:resolve` filters its plan on the
 * path only), and a folder two broad vaults engulf is two rows; « Resolve all »
 * sent no list, so main purged its own fresh plan, not the one shown; and a
 * list left on screen next to a failed rescan could still be purged.
 */
describe('OverlapSection — the count announced is the purge (GOV-3, second pass)', () => {
  const folder = 'C:/Docs/Projects/_MNEMOSYNE OS';
  const fromDocuments = {
    winnerVaultId: 'mnemo', winnerDisplayName: 'MNEMOSYNE_OS',
    loserVaultId: 'documents', loserDisplayName: 'DOCUMENTS',
    ancestorPath: 'C:/Docs', excludedPath: folder, ignoreGlobs: [`${folder}/**`], duplicateCount: 30,
  };
  const fromTravail = { ...fromDocuments, loserVaultId: 'travail', loserDisplayName: 'Projects', ancestorPath: 'C:/Docs/Projects', duplicateCount: 12 };
  const research = { ...action, excludedPath: 'projects/research', duplicateCount: 30 };

  // Main-side pass (doc 169 §11.7): main resolves the pair sent, so the row is resolved alone.
  it('🚨 a folder that leaves two vaults: the armed row counts its own copies, and only its pair is sent', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [fromDocuments, fromTravail], totalDuplicates: 42 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    expect(await screen.findAllByText(folder)).toHaveLength(2);

    fireEvent.click(screen.getAllByText('Resolve')[1] as HTMLElement);
    expect(screen.getByText(purgeLabel(12))).toBeTruthy();
    expect(screen.getAllByText('Resolve')).toHaveLength(1);
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText(purgeLabel(12)));
    await waitFor(() => expect(mockMnemo.overlap.resolve).toHaveBeenCalledWith({
      mode: 'manual', pairs: [{ vault: 'travail', folder, expected: 12 }],
    }));
  });

  it('a row armed, then one click on another row: nothing is purged, that row arms with its own count', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action, research], totalDuplicates: 42 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/research');

    fireEvent.click(screen.getAllByText('Resolve')[0] as HTMLElement);
    expect(screen.getByText(purgeLabel(12))).toBeTruthy();
    // The research row is the only one still reading « Resolve ».
    fireEvent.click(screen.getByText('Resolve'));
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();
    expect(screen.getByText(purgeLabel(30))).toBeTruthy();
    expect(screen.queryByText(purgeLabel(12))).toBeNull();
  });

  it('« Resolve all » confirms exactly the rows its dialog listed, each as its pair', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action, fromDocuments, fromTravail], totalDuplicates: 54 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve all'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(purgeLabel(54))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve all' }));
    await waitFor(() => expect(mockMnemo.overlap.resolve).toHaveBeenCalledWith({ mode: 'auto', pairs: [
      { vault: 'dev', folder: 'projects/notes', expected: 12 },
      { vault: 'documents', folder, expected: 30 },
      { vault: 'travail', folder, expected: 12 },
    ] }));
  });

  it('🚨 a count main could not measure reads « unknown », never 0, and that row cannot be resolved nor enter « Resolve all »', async () => {
    const unknown = { ...research, duplicateCount: null };
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action, unknown], totalDuplicates: null } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/research');

    const counts = screen.getAllByTestId('overlap-row-count').map(n => n.textContent);
    expect(counts).toEqual(['12 duplicate chronicles', 'Count unknown: this vault could not be read. A new scan is needed before resolving.']);
    expect((screen.getAllByText('Resolve')[1] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByText('Resolve')[1] as HTMLElement);
    expect(screen.queryByText(purgeLabel(0))).toBeNull();

    fireEvent.click(screen.getByText('Resolve all'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText('projects/research')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve all' }));
    await waitFor(() => expect(mockMnemo.overlap.resolve).toHaveBeenCalledWith({ mode: 'auto', pairs: [{ vault: 'dev', folder: 'projects/notes', expected: 12 }] }));
  });

  it('a plan that changed since it was shown: main refuses, the list is read again and says so, no error, nothing purged', async () => {
    mockMnemo.overlap.scan
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } })
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [{ ...action, duplicateCount: 20 }], totalDuplicates: 20 } } });
    mockMnemo.overlap.resolve.mockResolvedValueOnce({ success: false, error: 'PLAN_CHANGED', detail: 'dev:projects/notes holds 20, 12 confirmed' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve'));
    fireEvent.click(screen.getByText(purgeLabel(12)));
    expect((await screen.findByTestId('overlap-plan-changed')).textContent).toMatch(/changed since this list was read/);
    expect(mockMnemo.overlap.scan).toHaveBeenCalledTimes(2);
    expect(screen.getByText('20 duplicate chronicles')).toBeTruthy();
    expect(screen.queryByText(/duplicate chronicles purged/)).toBeNull();
    expect(screen.queryByText('PLAN_CHANGED')).toBeNull();
    // The rows stay usable: the new count arms.
    fireEvent.click(screen.getByText('Resolve'));
    expect(screen.getByText(purgeLabel(20))).toBeTruthy();
    warn.mockRestore();
  });

  /**
   * M84 (verifier, 2026-11-14): a new scan may change the counts an armed label
   * or the dialog shows, so it disarms the row and closes the dialog. No test
   * held it: without it, the row stayed armed over the new count (one click
   * purged a number never read) and the dialog stayed open over the old list.
   */
  it('a row armed, then « Rescan »: the row reads « Resolve » again, and one click arms it with the new count', async () => {
    mockMnemo.overlap.scan
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } })
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [{ ...action, duplicateCount: 20 }], totalDuplicates: 20 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve'));
    expect(screen.getByText(purgeLabel(12))).toBeTruthy();
    fireEvent.click(screen.getByText('Rescan'));
    // The rescan's list is on screen, with its own count.
    expect(await screen.findByText('20 duplicate chronicles')).toBeTruthy();
    expect(screen.getByText('Resolve')).toBeTruthy();
    expect(screen.queryByText(purgeLabel(20))).toBeNull();

    fireEvent.click(screen.getByText('Resolve'));
    expect(screen.getByText(purgeLabel(20))).toBeTruthy();
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();
  });

  it('« Resolve all » open, then a new scan: the dialog closes, its list was the previous scan\'s', async () => {
    mockMnemo.overlap.scan
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } })
      .mockResolvedValueOnce({ success: true, data: { plan: { actions: [{ ...action, duplicateCount: 20 }], totalDuplicates: 20 } } });
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Resolve all'));
    expect(within(screen.getByRole('dialog')).getByText(purgeLabel(12))).toBeTruthy();
    // The overlay takes the pointer, not the keyboard: Tab still reaches « Rescan » under it.
    fireEvent.click(screen.getByText('Rescan'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('20 duplicate chronicles')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockMnemo.overlap.resolve).not.toHaveBeenCalled();
  });

  it('« Resolve all » is locked during a rescan; after a failed one, nothing purges from the list left on screen', async () => {
    mockMnemo.overlap.scan.mockResolvedValueOnce({ success: true, data: { plan: { actions: [action], totalDuplicates: 12 } } });
    let finish: (v: unknown) => void = () => {};
    mockMnemo.overlap.scan.mockReturnValueOnce(new Promise((r) => { finish = r; }));
    render(<OverlapSection />);
    fireEvent.click(screen.getByText('Analyze vaults'));
    await screen.findByText('projects/notes');

    fireEvent.click(screen.getByText('Rescan'));
    expect((screen.getByTestId('overlap-resolve-all') as HTMLButtonElement).disabled).toBe(true);

    await act(async () => { finish({ success: false, error: 'vault locked' }); });
    expect(await screen.findByText('vault locked')).toBeTruthy();
    // The previous list stays on screen next to the error, as a reference only.
    expect(screen.getByText('projects/notes')).toBeTruthy();
    expect((screen.getByTestId('overlap-resolve-all') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText('Resolve') as HTMLButtonElement).disabled).toBe(true);
  });
});
