// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FreeMemoryToast.test.tsx — the corner line says what the sweep did, and a real
 * Ctrl+Alt+Shift+R key press reaches the action through the shortcut hook.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import FreeMemoryToast from './FreeMemoryToast';
import { FREE_MEMORY_EVENT, type FreeMemoryOutcome } from '../../lib/freeMemory';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import fr from '../../i18n/locales/fr.json';
import en from '../../i18n/locales/en.json';

const NAMES = [fr, en].map(l => l.devDiagnostics.runtime);

function announce(outcome: FreeMemoryOutcome): void {
  act(() => { window.dispatchEvent(new CustomEvent(FREE_MEMORY_EVENT, { detail: outcome })); });
}

/** The sentence, whichever of the two languages the test environment renders. */
function oneOf(key: 'swept' | 'sweptSome', n: number, k = 0): string[] {
  return NAMES.map(r => r[key].replace('{n}', String(n)).replace('{k}', String(k)));
}

describe('FreeMemoryToast', () => {
  beforeEach(() => { localStorage.clear(); });

  it('renders nothing until a sweep answered', () => {
    render(<FreeMemoryToast />);
    expect(screen.queryByTestId('free-memory-toast')).toBeNull();
  });

  it('says how many engines left', () => {
    render(<FreeMemoryToast />);
    announce({ ok: true, unloaded: 3, kept: 0 });
    const text = screen.getByTestId('free-memory-toast').textContent ?? '';
    expect(oneOf('swept', 3).some(s => text.includes(s))).toBe(true);
  });

  it('says how many stayed because they were working', () => {
    render(<FreeMemoryToast />);
    announce({ ok: true, unloaded: 1, kept: 2 });
    const text = screen.getByTestId('free-memory-toast').textContent ?? '';
    expect(oneOf('sweptSome', 1, 2).some(s => text.includes(s))).toBe(true);
  });

  it('a sweep that found nothing says 0, never « nothing in memory »', () => {
    render(<FreeMemoryToast />);
    announce({ ok: true, unloaded: 0, kept: 0 });
    const text = screen.getByTestId('free-memory-toast').textContent ?? '';
    expect(oneOf('swept', 0).some(s => text.includes(s))).toBe(true);
    expect(NAMES.some(r => text.includes(r.empty))).toBe(false);
  });

  it('a failed sweep shows its reason', () => {
    render(<FreeMemoryToast />);
    announce({ ok: false, error: 'registry unreadable' });
    expect(screen.getByTestId('free-memory-toast').textContent).toContain('registry unreadable');
  });
});

describe('Ctrl+Alt+Shift+R', () => {
  it('a real key press dispatches cmd.freeMemory, a text field in focus included', () => {
    localStorage.clear();
    const seen: string[] = [];
    renderHook(() => useKeyboardShortcuts(id => { seen.push(id); }));
    fireEvent.keyDown(window, { key: 'R', ctrlKey: true, altKey: true, shiftKey: true });
    const input = document.body.appendChild(document.createElement('input'));
    input.focus();
    fireEvent.keyDown(input, { key: 'r', ctrlKey: true, altKey: true, shiftKey: true });
    input.remove();
    expect(seen).toEqual(['cmd.freeMemory', 'cmd.freeMemory']);
    // Two modifiers out of three is another combo.
    fireEvent.keyDown(window, { key: 'R', ctrlKey: true, altKey: true });
    expect(seen).toHaveLength(2);
  });
});
