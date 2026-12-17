// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';

const requestVoiceAction = vi.fn();
vi.mock('../../../lib/keybindings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/keybindings')>()),
  requestVoiceAction: (...args: unknown[]) => requestVoiceAction(...args),
}));

import { BuiltinWidgetsGrid } from './BuiltinWidgetsGrid';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILTIN_STORE_ITEMS, IDE_DOORS, RELEASED_BUILTINS, matchBuiltin } from './builtinStore';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { getAllDockedIds, loadDockConfig } from '../../../lib/dockConfig';

afterEach(() => { cleanup(); requestVoiceAction.mockReset(); });

const LOCALES = { en, fr, es, de, pt, ru, zh } as Record<string, { hub: Record<string, unknown> }>;
const t = (k: string) => k;

describe('Built-in widgets in the store', () => {
  it('🚨 every built-in window has a name and a line in all 7 locales', () => {
    for (const [lang, file] of Object.entries(LOCALES)) {
      const items = (file.hub.builtin as { items: Record<string, { name?: string; desc?: string }> }).items;
      for (const item of BUILTIN_STORE_ITEMS) {
        expect(items[item.id]?.name, `${lang} ${item.id}.name`).toBeTruthy();
        expect(items[item.id]?.desc, `${lang} ${item.id}.desc`).toBeTruthy();
      }
    }
  });

  it('the store itself is not listed inside the store', () => {
    expect(BUILTIN_STORE_ITEMS.some(i => i.id === 'mnemohub')).toBe(false);
  });

  it('Open reveals the window and never toggles it shut', () => {
    render(<BuiltinWidgetsGrid t={t} compact={false} query="" />);
    expect(screen.getByTestId('hub-builtin-grid')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'hub.builtin.open hub.builtin.items.review.name' }));
    expect(requestVoiceAction).toHaveBeenCalledWith('review', { open: true });
  });

  it('search narrows the list by name or line', () => {
    const tr = (k: string) => (k === 'hub.builtin.items.review.desc' ? 'Watch a clip and note changes' : k);
    expect(matchBuiltin(tr, 'clip').map(i => i.id)).toEqual(['review']);
  });

  it('🚨 the pin says whether the window is in the dock, and puts it in or takes it out', () => {
    localStorage.clear();
    render(<BuiltinWidgetsGrid t={t} compact={false} query="" />);
    const pin = () => screen.getByRole('button', { name: /hub\.(un)?pin hub\.builtin\.items\.review\.name/ });
    const before = getAllDockedIds(loadDockConfig()).has('review');
    expect(pin()).toHaveAttribute('aria-pressed', String(before));
    fireEvent.click(pin());
    expect(getAllDockedIds(loadDockConfig()).has('review')).toBe(!before);
    expect(pin()).toHaveAttribute('aria-pressed', String(!before));
    fireEvent.click(pin());
    expect(getAllDockedIds(loadDockConfig()).has('review')).toBe(before);
  });

  it('🚨 every IDE door names a tool the Mnemosyne MCP server registers, or an os_run action', () => {
    const packages = join(__dirname, '../../../../../../../../packages');
    const server = readFileSync(join(packages, 'mnemosyne-mcp/src/index.ts'), 'utf-8')
      + readFileSync(join(packages, 'os-actions/src/catalog.ts'), 'utf-8');
    for (const [id, tools] of Object.entries(IDE_DOORS)) {
      expect(BUILTIN_STORE_ITEMS.some(i => i.id === id), `${id} is a built-in window`).toBe(true);
      for (const tool of tools) expect(server.includes(`'${tool}'`), `${id}: ${tool}`).toBe(true);
    }
  });

  it('the IDE badge sits on the driven windows only, and the filter keeps them alone', () => {
    const { rerender } = render(<BuiltinWidgetsGrid t={t} compact={false} query="" />);
    expect(screen.getAllByTestId('hub-ide-badge')).toHaveLength(Object.keys(IDE_DOORS).length);
    rerender(<BuiltinWidgetsGrid t={t} compact={false} query="" ideOnly />);
    expect(screen.getAllByRole('button', { name: /^hub\.builtin\.open / })).toHaveLength(Object.keys(IDE_DOORS).length);
    expect(screen.queryByRole('button', { name: 'hub.builtin.open hub.builtin.items.chat.name' })).not.toBeInTheDocument();
  });
});

describe('the keyboard shortcut on each card', () => {
  const STORAGE_KEY = 'mnemo:keybindings';
  const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, string>;
  const press = (init: KeyboardEventInit) => fireEvent.keyDown(window, init);

  it('shows the bound combo, and a « + » where the window has none', () => {
    localStorage.clear();
    render(<BuiltinWidgetsGrid t={t} compact={false} query="" />);
    expect(screen.getByTestId('hub-shortcut-chat')).toHaveTextContent('Ctrl + 1');
    expect(screen.getByTestId('hub-shortcut-review')).toHaveTextContent('+');
  });

  it('🚨 a click then a combo creates the shortcut, saved where the canvas reads it', () => {
    localStorage.clear();
    render(<BuiltinWidgetsGrid t={t} compact={false} query="" />);
    fireEvent.click(screen.getByTestId('hub-shortcut-review'));
    expect(screen.getByTestId('hub-shortcut-review')).toHaveTextContent('shortcuts.recording');
    press({ key: 'j', ctrlKey: true, altKey: true });
    expect(stored().review).toBe('Ctrl+Alt+J');
    expect(screen.getByTestId('hub-shortcut-review')).toHaveTextContent('Ctrl + Alt + J');
  });

  it('🚨 a combo another action holds is never taken without « Replace »', () => {
    localStorage.clear();
    render(<BuiltinWidgetsGrid t={t} compact={false} query="" />);
    fireEvent.click(screen.getByTestId('hub-shortcut-review'));
    press({ key: '1', ctrlKey: true });
    expect(stored().review ?? '').toBe('');
    expect(screen.getByText('shortcuts.takenBy')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'shortcuts.replace' }));
    expect(stored().review).toBe('Ctrl+1');
    expect(stored().chat).toBe('');
  });
});

describe('a window not yet in a published release', () => {
  it('🚨 wears « Next version », and only such a window does', () => {
    render(<BuiltinWidgetsGrid t={(k: string) => k} compact={false} query="" />);
    const badged = screen.queryAllByTestId('hub-next-version-badge').length;
    // Right after a release every window is released, so `unreleased` may be 0:
    // then no window may wear the badge.
    const unreleased = BUILTIN_STORE_ITEMS.filter(i => !RELEASED_BUILTINS.has(i.id)).length;
    expect(badged).toBe(unreleased);
  });

  it('every released id is still a window: a rename cannot hide a badge', () => {
    const ids = new Set(ALL_BUILTIN_ITEMS.map(i => i.id));
    expect([...RELEASED_BUILTINS].filter(id => !ids.has(id))).toEqual([]);
  });
});
