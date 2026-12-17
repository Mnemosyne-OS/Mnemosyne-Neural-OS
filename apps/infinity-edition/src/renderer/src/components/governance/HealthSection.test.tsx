// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HealthSection.test.tsx — the memory health panel on screen.
 *
 * The scan never runs on mount: the quick pass stats every registry row and the deep
 * pass reads hundreds of megabytes, so opening a settings page must not start either.
 *
 * What is pinned, in order of how much it would cost to get wrong:
 *   1. a check that could not run renders as "—" and never as 0,
 *   2. one such check keeps the whole report from saying the memory is healthy,
 *   3. what an agent may fix is drawn apart from what needs a human,
 *   4. the deep pass is a separate press, and a quick report says so.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import HealthSection from './HealthSection';
import { setLang } from '../../i18n/useI18n';
import { mockMnemo } from '../../../../test/setup';

const clean = { at: '2026-09-17T00:00:00.000Z', durationMs: 120, deep: false, findings: [] };

const withFindings = (findings: unknown[], extra: Record<string, unknown> = {}) => ({
  at: '2026-09-17T00:00:00.000Z', durationMs: 900, deep: false, findings, ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.health.scan.mockResolvedValue({ success: true, data: clean });
});

describe('HealthSection — before any press', () => {
  it('measures nothing on mount, and says nothing has been measured', () => {
    render(<HealthSection />);
    expect(mockMnemo.health.scan).not.toHaveBeenCalled();
    expect(screen.getByText(/Nothing measured yet/)).toBeTruthy();
  });
});

describe('HealthSection — a clean report', () => {
  it('checks on the press and calls it in order', async () => {
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    expect(mockMnemo.health.scan).toHaveBeenCalledWith({ deep: false });
    await waitFor(() => expect(screen.getByText(/Everything checked out/)).toBeTruthy());
  });

  it('says the quick pass did not compare file contents', async () => {
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/file contents not compared/)).toBeTruthy());
  });
});

describe('HealthSection — a check that could not run', () => {
  const unknownOnly = withFindings([
    { id: 'lexicalOrphans', count: null, unknownReason: 'vault unreadable', fixer: 'agent' },
    { id: 'filesGone', count: 0, fixer: 'agent' },
  ]);

  it('draws it as an em dash, NEVER as zero', async () => {
    mockMnemo.health.scan.mockResolvedValue({ success: true, data: unknownOnly });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText('not measured', { exact: false })).toBeTruthy());
    expect(screen.getByText('—')).toBeTruthy();
    // 🚨 The failure this guards: a `?? 0` anywhere on the path renders a measured
    // zero for a check that never looked, and the panel reads as good news.
    expect(screen.queryByText('0')).toBeNull();
  });

  it('keeps the whole report from claiming the memory is healthy', async () => {
    mockMnemo.health.scan.mockResolvedValue({ success: true, data: unknownOnly });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/could not run/)).toBeTruthy());
    expect(screen.queryByText(/Everything checked out/)).toBeNull();
  });

  it('shows the reason verbatim, so the next step is knowable', async () => {
    mockMnemo.health.scan.mockResolvedValue({ success: true, data: unknownOnly });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/vault unreadable/)).toBeTruthy());
  });
});

describe('HealthSection — who may act', () => {
  const mixed = withFindings([
    { id: 'filesGone', count: 4, fixer: 'agent', samples: [{ label: 'a/x.md' }] },
    { id: 'duplicatedFolders', count: 366, fixer: 'human', samples: [{ label: 'docs/architecture', count: 95 }] },
  ]);

  it('separates what costs no memory from what is the human\'s decision', async () => {
    mockMnemo.health.scan.mockResolvedValue({ success: true, data: mixed });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/Can be fixed without touching a memory/)).toBeTruthy());
    expect(screen.getByText(/Your decision/)).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('366')).toBeTruthy();
  });

  it('shows the examples that let a human recognise the thing', async () => {
    mockMnemo.health.scan.mockResolvedValue({ success: true, data: mixed });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    // Assembled by the RENDERER from parts, in the UI's language: main sent
    // { label, count } and never the word "in".
    await waitFor(() => expect(screen.getByText('95 in docs/architecture')).toBeTruthy());
  });
});

describe('HealthSection — the examples speak the UI language', () => {
  afterEach(() => { act(() => { setLang('en'); }); });

  /**
   * 🚨 Asserting the ENGLISH sentence proves nothing: a hardcoded `${n} in ${label}`
   * produces exactly the same characters as the English locale, so that test passes
   * against the bug. The field screenshot showed "95 in docs/architecture" inside a
   * French panel. Only a non-English render can tell the two apart.
   */
  it('renders a counted example in French, so it cannot be an English literal', async () => {
    act(() => { setLang('fr'); });
    mockMnemo.health.scan.mockResolvedValue({
      success: true,
      data: withFindings([{
        id: 'duplicatedFolders', count: 366, fixer: 'human',
        samples: [{ label: 'docs/architecture', count: 95 }],
      }]),
    });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Vérifier'));
    await waitFor(() => expect(screen.getByText('95 dans docs/architecture')).toBeTruthy());
    expect(screen.queryByText('95 in docs/architecture')).toBeNull();
  });

  it('gives an unreadable date its own phrase, never a number', async () => {
    act(() => { setLang('fr'); });
    mockMnemo.health.scan.mockResolvedValue({
      success: true,
      data: withFindings(
        [{ id: 'contentStale', count: 1, fixer: 'agent', samples: [{ label: 'a.md', days: null }] }],
        { deep: true },
      ),
    });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Vérifier'));
    // 🎭 `null` must not slide into the days branch: `String(null)` renders the word
    // "null" as a number of days, which is a measurement nobody made.
    await waitFor(() => expect(screen.getByText('a.md, âge inconnu')).toBeTruthy());
    expect(screen.queryByText(/null/)).toBeNull();
    expect(screen.queryByText(/0 j/)).toBeNull();
  });
});

describe('HealthSection — an unreadable vault', () => {
  it('says the numbers are a minimum, rather than presenting them as the total', async () => {
    mockMnemo.health.scan.mockResolvedValue({
      success: true,
      data: withFindings([{ id: 'lexicalOrphans', count: 7, fixer: 'agent' }], { unreadableVaults: ['Notes'] }),
    });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/are a minimum/)).toBeTruthy());
    expect(screen.getByText(/Notes/)).toBeTruthy();
  });
});

describe('HealthSection — the deep pass', () => {
  it('is its own press and asks for it explicitly', async () => {
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Compare file contents'));
    expect(mockMnemo.health.scan).toHaveBeenCalledWith({ deep: true });
    await waitFor(() => expect(screen.getByText(/Everything checked out/)).toBeTruthy());
  });

  it('reports a bounded pass as partial, not as complete', async () => {
    mockMnemo.health.scan.mockResolvedValue({
      success: true,
      data: withFindings(
        [{ id: 'contentStale', count: 12, fixer: 'agent', examined: { seen: 2000, total: 7864 } }],
        { deep: true },
      ),
    });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Compare file contents'));
    await waitFor(() => expect(screen.getByText(/looked at 2000 of 7864/)).toBeTruthy());
  });

  it('🚨 a bounded pass that found NOTHING is not an all-clear', async () => {
    // The one the screen used to get wrong. `count: 0` with a partial `examined` was
    // dropped by `isWorthShowing`, so a pass that reached 2 000 of 7 864 files and
    // happened to find nothing printed "Everything checked out" — an all-clear from
    // a comparison that skipped three quarters of the memory.
    mockMnemo.health.scan.mockResolvedValue({
      success: true,
      data: withFindings(
        [{ id: 'contentStale', count: 0, fixer: 'agent', examined: { seen: 2000, total: 7864 } }],
        { deep: true },
      ),
    });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Compare file contents'));
    await waitFor(() => expect(screen.getByText(/Some checks could not run/)).toBeTruthy());
    expect(screen.queryByText(/Everything checked out/)).toBeNull();
    // and the row that explains the headline is on screen, under "could not be checked"
    expect(screen.getByText(/Could not be checked/)).toBeTruthy();
    expect(screen.getByText(/looked at 2000 of 7864/)).toBeTruthy();
  });
});

describe('HealthSection — failure', () => {
  it('shows a refusal instead of an empty panel', async () => {
    mockMnemo.health.scan.mockResolvedValue({ success: false, error: 'NO_REGISTRY' });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText('NO_REGISTRY')).toBeTruthy());
    expect(screen.queryByText(/Everything checked out/)).toBeNull();
  });

  it('survives a thrown bridge call', async () => {
    mockMnemo.health.scan.mockRejectedValue(new Error('bridge gone'));
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText('bridge gone')).toBeTruthy());
  });
});

describe('HealthSection — the copy-paste prompt', () => {
  it('copies through the HOST, not navigator.clipboard', async () => {
    // 🪤 The field screenshot said "Write permission denied": `navigator.clipboard`
    // rejects in this renderer whenever the window lacks focus. The repo already had
    // `copyToClipboard`, which goes through Electron's own module first — and its
    // docblock says this had been found three times before. This was the fourth.
    mockMnemo.health.scan.mockResolvedValue({
      success: true,
      data: withFindings([{ id: 'filesGone', count: 4, fixer: 'agent' }]),
    });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/Copy a report for an agent/)).toBeTruthy());
    fireEvent.click(screen.getByText('Copy a report for an agent'));
    await waitFor(() => expect(screen.getByText('Copied')).toBeTruthy());
    expect(mockMnemo.dialog.copyText).toHaveBeenCalledTimes(1);
    expect(mockMnemo.dialog.copyText.mock.calls[0]![0]).toContain('Answer these before you touch anything');
  });

  it('is not offered when there is nothing to report', async () => {
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/Everything checked out/)).toBeTruthy());
    expect(screen.queryByText(/Copy a report/)).toBeNull();
  });

  it('says so instead of claiming it copied, when every route refuses', async () => {
    // All three routes down: the host channel, the async API, and execCommand.
    mockMnemo.dialog.copyText.mockResolvedValue({ success: false, error: 'denied' });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true,
    });
    // jsdom has no `document.execCommand` at all, so the helper's last route throws
    // and is caught — which is the same "it did not copy" this test is about.
    mockMnemo.health.scan.mockResolvedValue({
      success: true,
      data: withFindings([{ id: 'filesGone', count: 1, fixer: 'agent' }]),
    });
    render(<HealthSection />);
    fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(screen.getByText(/Copy a report for an agent/)).toBeTruthy());
    fireEvent.click(screen.getByText('Copy a report for an agent'));
    // 🚨 "Copied" over a clipboard that stayed empty is the failure mode: the person
    // pastes into an agent and gets whatever was there before.
    await waitFor(() => expect(screen.getByText(/refused the copy/)).toBeTruthy());
    expect(screen.queryByText('Copied')).toBeNull();
  });
});
