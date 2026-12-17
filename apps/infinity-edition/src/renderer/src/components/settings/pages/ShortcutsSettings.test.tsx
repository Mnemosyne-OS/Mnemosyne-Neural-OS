// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ShortcutsSettings.test.tsx — what the page owes the person who remaps keys
 * (2026-11-14).
 *
 * shortcuts-reset-no-confirm: the header button wrote the factory combos on
 * the first click; ten shortcuts set by hand went in one press. It now asks,
 * with the count of what goes.
 *
 * shortcuts-recording-silent: a key pressed alone was dropped without a word,
 * and a combo another action held was saved at once, the first action of the
 * list winning at use. The line under the row now says both.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ShortcutsSettings from './ShortcutsSettings';
import { loadKeybindings } from '../../../lib/keybindings';

const STORE = 'mnemo:keybindings';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('ShortcutsSettings', () => {
  describe('« Default shortcuts »', () => {
    it('asks first, says how many were changed, and restores only on the confirmation', () => {
      localStorage.setItem(STORE, JSON.stringify({ 'cmd.palette': 'Ctrl+J' }));
      render(<ShortcutsSettings />);

      fireEvent.click(screen.getByRole('button', { name: 'Default shortcuts' }));
      const dialog = screen.getByRole('dialog', { name: 'Default shortcuts' });
      expect(dialog).toHaveTextContent('Shortcuts changed here: 1.');
      // Nothing written yet: the first click only asks.
      expect(loadKeybindings()['cmd.palette']).toBe('Ctrl+J');

      fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
      expect(loadKeybindings()['cmd.palette']).toBe('Ctrl+K');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('keeps every shortcut when the question is cancelled', () => {
      localStorage.setItem(STORE, JSON.stringify({ 'cmd.palette': 'Ctrl+J' }));
      render(<ShortcutsSettings />);

      fireEvent.click(screen.getByRole('button', { name: 'Default shortcuts' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(loadKeybindings()['cmd.palette']).toBe('Ctrl+J');
    });

    it('has nothing to restore when every combination is the factory one', () => {
      render(<ShortcutsSettings />);
      expect(screen.getByRole('button', { name: 'Default shortcuts' })).toBeDisabled();
    });
  });

  describe('recording a combination', () => {
    it('says the rule under the row, then names a key pressed alone instead of ignoring it', () => {
      render(<ShortcutsSettings />);
      fireEvent.click(screen.getByRole('button', { name: 'Ctrl + K' }));
      expect(screen.getByRole('status')).toHaveTextContent('Ctrl or Alt + a key');

      fireEvent.keyDown(window, { key: 'F2' });

      expect(screen.getByRole('status')).toHaveTextContent('F2 alone: add Ctrl or Alt.');
      // Still recording, and nothing was bound.
      expect(screen.getByRole('button', { name: 'Press the keys…' })).toBeInTheDocument();
      expect(loadKeybindings()['cmd.palette']).toBe('Ctrl+K');
    });

    it('names the action that already holds the combination, and takes it only on « Replace »', () => {
      render(<ShortcutsSettings />);
      fireEvent.click(screen.getByRole('button', { name: 'Ctrl + K' }));

      // Ctrl+G is « Organize in grid » by default.
      fireEvent.keyDown(window, { key: 'g', ctrlKey: true });

      expect(screen.getByText('Ctrl + G is already used by “Organize in grid”.')).toBeInTheDocument();
      expect(loadKeybindings()['cmd.palette']).toBe('Ctrl+K');
      expect(loadKeybindings()['cmd.grid']).toBe('Ctrl+G');

      fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

      expect(loadKeybindings()['cmd.palette']).toBe('Ctrl+G');
      expect(loadKeybindings()['cmd.grid']).toBe('');
      expect(screen.queryByText(/is already used by/)).not.toBeInTheDocument();
    });

    it('leaves both actions as they were when the replacement is cancelled', () => {
      render(<ShortcutsSettings />);
      fireEvent.click(screen.getByRole('button', { name: 'Ctrl + K' }));
      fireEvent.keyDown(window, { key: 'g', ctrlKey: true });

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(loadKeybindings()['cmd.palette']).toBe('Ctrl+K');
      expect(loadKeybindings()['cmd.grid']).toBe('Ctrl+G');
      expect(screen.queryByText(/is already used by/)).not.toBeInTheDocument();
    });

    it('writes « Press the keys… » in the ink made for the accent it sits on', () => {
      // Second pass, 2026-11-14: white written in hand, about 1.5:1 on a light
      // accent picked in Appearance › Colors.
      render(<ShortcutsSettings />);
      fireEvent.click(screen.getByRole('button', { name: 'Ctrl + K' }));

      expect(screen.getByRole('button', { name: 'Press the keys…' }).style.color).toBe('var(--text-on-accent)');
    });
  });

  it('takes every colour from the theme: no colour written in hand, no fallback', () => {
    // The review of the first pass found the reindented lines still carrying
    // #ff9800, #7c4dff, #141416 and #fff (house rule 12).
    const source = readFileSync(join(__dirname, 'ShortcutsSettings.tsx'), 'utf8');
    expect(source.match(/#[0-9a-f]{3,8}\b|rgba?\(/gi) ?? []).toEqual([]);
  });
});
