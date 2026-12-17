// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The « most launched » row: installed apps only, in count order, one press
 * to their primary launch, and no row at all before anything is counted.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { MostLaunchedRow } from './MostLaunchedRow';
import { recordLaunch } from '../launchApp';
import type { AppItem } from './appCatalog';

afterEach(() => { cleanup(); localStorage.clear(); });

const app = (id: string, over: Partial<AppItem> = {}): AppItem => ({
  id, name: id, displayName: `App ${id}`, developer: 'x', version: '1.0.0', icon: '🧩',
  description: '', category: 'Productivity', type: 'both', status: 'installed',
  installedVersion: '1.0.0', gitUrl: '', ...over,
});

describe('MostLaunchedRow', () => {
  it('renders nothing before any launch is counted', () => {
    const { container } = render(<MostLaunchedRow apps={[app('a')]} runningIds={new Set()} onLaunch={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('lists installed apps by launch count and launches on press', () => {
    recordLaunch('a', 1); recordLaunch('b', 2); recordLaunch('b', 3);
    const onLaunch = vi.fn();
    render(<MostLaunchedRow apps={[app('a'), app('b')]} runningIds={new Set()} onLaunch={onLaunch} />);
    const names = screen.getAllByRole('button').map(n => n.getAttribute('aria-label')?.split(' — ')[0]);
    expect(names).toEqual(['App b', 'App a']);
    fireEvent.click(screen.getByRole('button', { name: /^App a/ }));
    expect(onLaunch).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('skips an app that is no longer installed, without leaving a hole', () => {
    recordLaunch('gone', 1); recordLaunch('gone', 2); recordLaunch('a', 3);
    render(<MostLaunchedRow apps={[app('gone', { status: 'available' }), app('a')]} runningIds={new Set()} onLaunch={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^App gone/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^App a/ })).toBeInTheDocument();
  });

  it('appears when the first launch is counted while the store is open', () => {
    render(<MostLaunchedRow apps={[app('a')]} runningIds={new Set()} onLaunch={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^App a/ })).toBeNull();
    act(() => { recordLaunch('a'); });
    expect(screen.getByRole('button', { name: /^App a/ })).toBeInTheDocument();
  });

  it('says a running app is already open', () => {
    recordLaunch('a');
    render(<MostLaunchedRow apps={[app('a')]} runningIds={new Set(['a'])} onLaunch={vi.fn()} />);
    expect(screen.getByRole('button', { name: /already running/i })).toBeInTheDocument();
  });

  it('🚨 an icon that unfolds: name, category and line, never « Run on canvas »', () => {
    recordLaunch('a');
    render(<MostLaunchedRow apps={[app('a', { description: 'Keeps the books.' })]} runningIds={new Set()} onLaunch={vi.fn()} />);
    const btn = screen.getByRole('button', { name: /^App a/ });
    expect(btn).toHaveClass('hub-launch-tile');
    const info = screen.getByTestId('hub-launch-info');
    expect(info).toHaveTextContent('App a');
    expect(info).toHaveTextContent('Productivity');
    expect(info).toHaveTextContent('Keeps the books.');
    expect(btn).not.toHaveTextContent(/canvas/i);
    // Shown on hover only: hidden from the accessible name, which says it all.
    expect(info).toHaveAttribute('aria-hidden', 'true');
  });
});
