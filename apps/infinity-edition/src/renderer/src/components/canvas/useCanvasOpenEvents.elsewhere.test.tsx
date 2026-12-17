// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Field, 2026-10-26: MnemoBudget closed on desktop 5, relaunched from
 * the Hub on desktop 8 — nothing on screen, and the agent door said the app
 * was closed. The window had reopened on desktop 5, where it is not rendered
 * (desktopModel: only the active desktop is in the tree).
 *
 * A launch means « here, where I am »: the hook asks the desktops to take the
 * cartridge's windows from the other desktops (they close there), and opens
 * it on this one with the size it had. A board placing its own windows, and a
 * quiet launch (a board opening its apps), leave the other desktops alone.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState, CustomPluginDetail } from './CanvasWidgets';
import type { PersistedWidget } from '../../hooks/useLayoutPersistence';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';

const PLUGIN = '@mnemosyne-plugins/mnemo-budget';
const WIDGET_ID = `plugin-${PLUGIN}-mnemo-budget-main`;

const launch = (extra: Partial<CustomPluginDetail> = {}): CustomPluginDetail => ({
  id: PLUGIN,
  manifest: {
    name: PLUGIN,
    displayName: 'MnemoBudget',
    entrypoints: { renderer: 'index.html' },
    widgets: [{ id: 'mnemo-budget-main', name: 'MnemoBudget', defaultWidth: 1100, defaultHeight: 760 }],
  },
  ...extra,
});

/** The window as it sat on the other desktop, resized by the person. */
const elsewhere: PersistedWidget = { id: WIDGET_ID, x: 900, y: 500, w: 1480, h: 920, visible: true, zIndex: 7, isPlugin: true, pluginId: PLUGIN };

function launchOnto(existing: WidgetState[], detail: CustomPluginDetail, take?: (pluginId: string) => PersistedWidget[]) {
  let list = existing;
  const setWidgets = ((updater: unknown) => {
    list = typeof updater === 'function' ? (updater as (prev: WidgetState[]) => WidgetState[])(list) : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {}, ...(take ? { takeFromOtherDesktops: take } : {}) }));
  window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
  return list;
}

describe('a cartridge open on another desktop comes to the one on screen', () => {
  it('asks the desktops for the app, opens it here, and keeps the size it had there', () => {
    const take = vi.fn((pluginId: string) => (pluginId === PLUGIN ? [elsewhere] : []));
    const after = launchOnto([], launch(), take);
    expect(take).toHaveBeenCalledWith(PLUGIN);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: WIDGET_ID, visible: true, w: 1480, h: 920 });
  });

  it('a closed record here is reopened here with its own size, and the one elsewhere is still taken', () => {
    const here: WidgetState = { ...elsewhere, w: 800, h: 600, visible: false };
    const take = vi.fn(() => [elsewhere]);
    const after = launchOnto([here], launch(), take);
    expect(take).toHaveBeenCalledTimes(1);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: WIDGET_ID, visible: true, w: 800, h: 600 });
  });

  it('without desktops to ask (one world), the launch is what it was', () => {
    const after = launchOnto([], launch());
    expect(after[0]).toMatchObject({ id: WIDGET_ID, visible: true, w: 1100, h: 760 });
  });

  it('a board placing its windows, or a quiet launch, leaves the other desktops alone', () => {
    const take = vi.fn(() => [elsewhere]);
    launchOnto([], launch({ quiet: true }), take);
    launchOnto([], launch({ board: [{ id: 'mnemo-budget-main', x: 0, y: 0, w: 500, h: 400 }] }), take);
    expect(take).not.toHaveBeenCalled();
  });
});
