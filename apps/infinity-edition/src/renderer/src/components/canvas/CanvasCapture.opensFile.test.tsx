// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A lone `.json` dropped on the empty plane whose format an installed app declares opens that app,
 * never the vault picker (doc 251). Anything else keeps the capture of doc 87.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { createRef } from 'react';

const launch = vi.hoisted(() => vi.fn(async () => ({ success: true })));
vi.mock('../widgets/launchApp', () => ({ launchAppById: launch }));

import CanvasCapture from './CanvasCapture';
import { __resetOpenedFiles, takeOpenedFiles } from '../../lib/openedFiles';

const BUDGET = '@mnemosyne-plugins/mnemo-budget';
const PROJECT = JSON.stringify({ format: 'mnemo-budget/project', v: 1 });

function mount() {
  const canvasEl = document.createElement('div');
  document.body.appendChild(canvasEl);
  const ref = createRef<HTMLDivElement>();
  (ref as { current: HTMLDivElement | null }).current = canvasEl;
  render(<CanvasCapture canvasRef={ref} />);
  return canvasEl;
}

function drop(canvasEl: HTMLElement, files: File[], shiftKey = false) {
  const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(e, 'dataTransfer', { value: { files, items: files.map(() => ({ webkitGetAsEntry: () => ({ isDirectory: false }) })), types: ['Files'], getData: () => '' } });
  Object.defineProperty(e, 'target', { value: canvasEl });
  Object.defineProperty(e, 'shiftKey', { value: shiftKey });
  canvasEl.dispatchEvent(e);
}

beforeEach(() => {
  __resetOpenedFiles();
  launch.mockClear();
  vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({
    success: true, plugins: [{ id: BUDGET, manifest: { opensFormats: ['mnemo-budget/project'], widgets: [{ id: 'w' }] } }],
  } as never);
  vi.mocked(window.mnemo.capture.destinations).mockResolvedValue({ success: true, data: { vaults: [{ workspaceId: 'notes', name: 'NOTES', extensions: ['.json', '.md'] }] } } as never);
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('a file dropped on the board opens in its app (doc 251)', () => {
  it('a shared MnemoBudget project opens MnemoBudget, which finds it waiting; no vault picker', async () => {
    const canvasEl = mount();
    drop(canvasEl, [new File([PROJECT], 'Studio v1.json', { type: 'application/json' })]);
    await waitFor(() => expect(launch).toHaveBeenCalledWith(BUDGET));
    expect(takeOpenedFiles(BUDGET)).toEqual([{ name: 'Studio v1.json', text: PROJECT, format: 'mnemo-budget/project' }]);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
  });

  it('two files dropped together keep the capture, even when one is a project', async () => {
    const canvasEl = mount();
    drop(canvasEl, [new File([PROJECT], 'Studio v1.json', { type: 'application/json' }), new File(['{"a":1}'], 'notes.json', { type: 'application/json' })]);
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    expect(launch).not.toHaveBeenCalled();
  });

  it('an app that refuses to open is said on the banner, never sent to the capture', async () => {
    launch.mockResolvedValueOnce({ success: false, error: 'NOT_INSTALLED' } as never);
    const canvasEl = mount();
    drop(canvasEl, [new File([PROJECT], 'Studio v1.json', { type: 'application/json' })]);
    expect(await screen.findByText(/could not open in its app \(NOT_INSTALLED\)/)).toBeTruthy();
    expect(screen.queryByText(/send to a vault/i)).toBeNull();
  });

  it('a .json no app declares, or SHIFT held, keeps the capture', async () => {
    const canvasEl = mount();
    drop(canvasEl, [new File(['{"a":1}'], 'notes.json', { type: 'application/json' })]);
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    expect(launch).not.toHaveBeenCalled();
    cleanup(); document.body.innerHTML = '';
    const again = mount();
    drop(again, [new File([PROJECT], 'Studio v1.json', { type: 'application/json' })], true);
    await waitFor(() => expect(screen.getByText(/send to a vault/i)).toBeTruthy());
    expect(launch).not.toHaveBeenCalled();
  });
});
