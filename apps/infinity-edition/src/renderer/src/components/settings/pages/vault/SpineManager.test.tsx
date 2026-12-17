// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineManager.test.tsx — the spine statistics card, and what it may claim.
 *
 * The traps this pins down:
 *   - a REFUSED read used to fall through to the empty list, so "we could not
 *     ask the engine" was rendered as "no chronicles vectorized" — the
 *     frightening sentence, on the panel that describes your own memory;
 *   - the banner's colour was inferred from the message TEXT
 *     (`startsWith('✓')`), so zh — which ends its success line with the mark —
 *     painted a successful reclassification red, and "nothing to reclassify"
 *     was red in all seven languages;
 *   - the dry run's numbers stayed on screen while the rules they were measured
 *     against changed under them, between the two clicks.
 *
 * `mnemo_lang` is read at MODULE EVALUATION time: writing it into localStorage
 * inside a test changes nothing, the language goes through the hook's setter.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { SpineManager } from './SpineManager';
import { setLang } from '../../../../i18n/useI18n';
import { mockMnemo } from '../../../../../../test/setup';

const VAULT = { id: 'v1', absolutePath: 'C:/vaults/v1' };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setLang('en');
  mockMnemo.vault.spineStats.mockResolvedValue({ success: true, stats: [] });
  mockMnemo.vault.reclassify.mockResolvedValue({ success: true });
  mockMnemo.vault.setDirRules.mockResolvedValue({ success: true, data: {} });
});
afterEach(() => { cleanup(); setLang('en'); });

async function mount() {
  await act(async () => { render(<SpineManager vault={VAULT} />); });
}

/** The Reclassify button: it carries a tooltip and, unlike Refresh, no aria-label. */
function reclassBtn(): HTMLElement {
  const el = screen.getAllByRole('button')
    .find(b => b.title && !b.getAttribute('aria-label'));
  if (!el) throw new Error('reclassify button not found');
  return el;
}

describe('SpineManager — a read that failed is not an empty vault', () => {
  it('says the statistics could not be read, and NEVER "no chronicles"', async () => {
    mockMnemo.vault.spineStats.mockResolvedValue({ success: false, error: 'DB_LOCKED' });
    await mount();
    await waitFor(() => {
      expect(screen.getByText(/could not be read/i)).toBeInTheDocument();
    }, { timeout: 8000 });
    expect(screen.getByText(/DB_LOCKED/)).toBeInTheDocument();
    expect(screen.queryByText(/No chronicle vectorized/i)).not.toBeInTheDocument();
  });

  it('a rejected IPC call is caught, worded, and does not leave the loader up', async () => {
    mockMnemo.vault.spineStats.mockRejectedValue(new Error('channel gone'));
    await mount();
    await waitFor(() => {
      expect(screen.getByText(/channel gone/)).toBeInTheDocument();
    }, { timeout: 8000 });
    expect(screen.queryByText(/^Loading/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/No chronicle vectorized/i)).not.toBeInTheDocument();
  });

  it('still says "no chronicles" when the engine ANSWERED that there is none', async () => {
    await mount();
    await waitFor(() => {
      expect(screen.getByText(/No chronicle vectorized/i)).toBeInTheDocument();
    }, { timeout: 8000 });
  });
});

describe('SpineManager — the banner tone comes from the outcome, not the prose', () => {
  /** jsdom normalises `rgba(r,g,b,1)` to `rgb(r,g,b)`: compare CHANNELS, not the string. */
  const channels = (el: HTMLElement): number[] =>
    (el.style.background.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3);

  it('paints a success green even when the checkmark is at the END of the sentence', async () => {
    setLang('zh');
    mockMnemo.vault.reclassify
      .mockResolvedValueOnce({ success: true, reclassified: 3, skipped: 0 })   // dry run
      .mockResolvedValueOnce({ success: true, reclassified: 3, total: 9 });    // commit
    await mount();
    await act(async () => { fireEvent.click(reclassBtn()); });   // dry run
    await act(async () => { fireEvent.click(reclassBtn()); });   // commit
    // The banner IS the element carrying the sentence — found by its own text,
    // never by a style selector any other node could satisfy.
    const banner = await waitFor(
      () => screen.getByText(/3\/9/) as HTMLElement,
      { timeout: 8000 },
    );
    expect(banner.textContent?.trimEnd().endsWith('✓')).toBe(true);  // mark at the END
    expect(channels(banner)).toEqual([0, 230, 118]);                 // green, not red
  });

  it('paints "nothing to reclassify" as neutral, never as a failure', async () => {
    mockMnemo.vault.reclassify.mockResolvedValue({ success: true, reclassified: 0 });
    await mount();
    await act(async () => { fireEvent.click(reclassBtn()); });
    const banner = await waitFor(
      () => screen.getByText(/Nothing to reclassify/i) as HTMLElement,
      { timeout: 8000 },
    );
    expect(channels(banner)).not.toEqual([220, 80, 80]);
  });

  it('names the refusal when the handler gave no reason at all', async () => {
    mockMnemo.vault.reclassify.mockResolvedValue({ success: false, error: '   ' });
    await mount();
    await act(async () => { fireEvent.click(reclassBtn()); });
    await waitFor(() => {
      expect(screen.getByText(/no reason given/i)).toBeInTheDocument();
    }, { timeout: 8000 });
  });
});

describe('SpineManager — the directory rules the human typed', () => {
  it('sets an unreadable store ASIDE instead of overwriting it, and says so', async () => {
    localStorage.setItem(`mnemo:dir_rules:${VAULT.id}`, '{ this is not json');
    await mount();
    await waitFor(() => {
      expect(screen.getByText(/set aside, intact/i)).toBeInTheDocument();
    }, { timeout: 8000 });
    expect(localStorage.getItem(`mnemo:dir_rules:${VAULT.id}:unreadable`)).toBe('{ this is not json');
  });

  it('drops the pending dry-run count when the rules it was measured against change', async () => {
    mockMnemo.vault.reclassify.mockResolvedValue({ success: true, reclassified: 5, skipped: 1 });
    await mount();
    await act(async () => { fireEvent.click(reclassBtn()); });
    await waitFor(() => {
      expect(screen.getByText(/would change spine type/i)).toBeInTheDocument();
    }, { timeout: 8000 });

    // Add a rule: the count on screen no longer describes what a second click does.
    fireEvent.click(screen.getByText(/Directory Rules/i));
    const input = document.querySelector('input[type="text"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: 'src' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(screen.queryByText(/would change spine type/i)).not.toBeInTheDocument();
  });
});

// Doc 57 §11.3: the rules live in this window, which main cannot read, so only
// the Reclassify button applied them and the next re-ingest undid its work.
describe('SpineManager — the typed rules reach main', () => {
  it('mirrors the stored rules when the panel opens', async () => {
    localStorage.setItem(`mnemo:dir_rules:${VAULT.id}`, JSON.stringify({ archive: 'DOCUMENT' }));
    await mount();
    expect(mockMnemo.vault.setDirRules).toHaveBeenCalledWith(VAULT.id, { archive: 'DOCUMENT' });
  });

  // Open interface prep, lot 6: a personal interface starts with an empty store.
  it('mirrors NOTHING when this store never held rules for the vault (main keeps its copy)', async () => {
    await mount();
    expect(mockMnemo.vault.setDirRules).not.toHaveBeenCalled();
  });

  it('mirrors an emptied list: a stored `{}` is a choice', async () => {
    localStorage.setItem(`mnemo:dir_rules:${VAULT.id}`, '{}');
    await mount();
    expect(mockMnemo.vault.setDirRules).toHaveBeenCalledWith(VAULT.id, {});
  });

  it('mirrors NOTHING from an unreadable store (an unknown is not an empty list)', async () => {
    localStorage.setItem(`mnemo:dir_rules:${VAULT.id}`, '{ this is not json');
    await mount();
    expect(mockMnemo.vault.setDirRules).not.toHaveBeenCalled();
  });

  it('mirrors a rule as soon as it is added', async () => {
    await mount();
    mockMnemo.vault.setDirRules.mockClear();
    fireEvent.click(screen.getByText(/Directory Rules/i));
    const input = document.querySelector('input[type="text"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: 'Src' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(mockMnemo.vault.setDirRules).toHaveBeenCalledWith(VAULT.id, { src: 'SOURCE_CODE' });
  });

  it('says so when main did not take the rules', async () => {
    mockMnemo.vault.setDirRules.mockResolvedValue({ success: false, error: 'EACCES' });
    localStorage.setItem(`mnemo:dir_rules:${VAULT.id}`, JSON.stringify({ archive: 'DOCUMENT' }));
    await mount();
    await waitFor(() => {
      expect(screen.getByText(/in this window only/i)).toBeInTheDocument();
    }, { timeout: 8000 });
  });
});
