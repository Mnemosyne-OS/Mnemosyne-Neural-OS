// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A file dropped on the board opens in the app that declares its format (doc 251): recognised by
 * its content, handed over as text, taken by the app when it is ready, forgotten if nobody takes it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { createRef } from 'react';
import {
  __resetOpenedFiles, appForFormat, formatOfJson, offerFile, openDroppedFile, opensFormats, takeOpenedFiles,
  FILE_WAITING_MESSAGE, OPENED_FILE_MAX_BYTES, OPENED_FILE_TTL_MS,
} from './openedFiles';
import { actionRegistry } from '../hooks/pluginBridgeHandlers';
import { CartridgeFileNudge } from '../components/widgets/CartridgeFileNudge';

const BUDGET = '@mnemosyne-plugins/mnemo-budget';
const installed = [
  { id: BUDGET, manifest: { opensFormats: ['mnemo-budget/project'] } },
  { id: 'other', manifest: { opensFormats: ['Bad Format', 42] } },
  { id: 'plain', manifest: {} },
];
const file = (name: string, text: string, size = text.length) => ({ name, size, text: async () => text });
const PROJECT = JSON.stringify({ format: 'mnemo-budget/project', v: 1 });

beforeEach(() => __resetOpenedFiles());

describe('recognised by its content, never its extension', () => {
  it('reads the format field, and nothing else', () => {
    expect(formatOfJson(PROJECT)).toBe('mnemo-budget/project');
    expect(formatOfJson('{"format":"../../x"}')).toBeNull();
    expect(formatOfJson('[1]')).toBeNull();
    expect(formatOfJson('not json')).toBeNull();
    // A byte-order mark (Notepad) is not part of the JSON.
    expect(formatOfJson(`\uFEFF${PROJECT}`)).toBe('mnemo-budget/project');
  });

  it('an app says what it opens; a malformed declaration is ignored', () => {
    expect(opensFormats(installed[0]!.manifest)).toEqual(['mnemo-budget/project']);
    expect(opensFormats(installed[1]!.manifest)).toEqual([]);
    expect(appForFormat('mnemo-budget/project', installed)).toEqual({ id: BUDGET });
    expect(appForFormat('mnemo-crm/contact', installed)).toBeNull();
    // Two apps for one format: none is chosen in the person's place.
    expect(appForFormat('mnemo-budget/project', [...installed, { id: 'twin', manifest: { opensFormats: ['mnemo-budget/project'] } }])).toBe('ambiguous');
  });
});

describe('openDroppedFile', () => {
  const deps = () => ({ installed: vi.fn(async () => installed), launch: vi.fn(async () => ({ success: true })) });

  it('opens the app and leaves the file in its queue', async () => {
    const d = deps();
    expect(await openDroppedFile(file('Studio v1.json', PROJECT), d)).toEqual({ opened: BUDGET });
    expect(d.launch).toHaveBeenCalledWith(BUDGET);
    expect(takeOpenedFiles(BUDGET)).toEqual([{ name: 'Studio v1.json', text: PROJECT, format: 'mnemo-budget/project' }]);
    // Taken once: handed over, then gone.
    expect(takeOpenedFiles(BUDGET)).toEqual([]);
  });

  it('leaves to the capture what no app opens: another extension, too big, not JSON, an unknown format', async () => {
    const d = deps();
    expect(await openDroppedFile(file('photo.png', PROJECT), d)).toBeNull();
    expect(await openDroppedFile(file('big.json', PROJECT, OPENED_FILE_MAX_BYTES + 1), d)).toBeNull();
    expect(await openDroppedFile(file('notes.json', 'nope'), d)).toBeNull();
    expect(await openDroppedFile(file('c.json', '{"format":"mnemo-crm/contact"}'), d)).toBeNull();
    expect(d.launch).not.toHaveBeenCalled();
  });

  it('a launch refused is said by name', async () => {
    const d = deps();
    d.launch.mockResolvedValueOnce({ success: false, error: 'NOT_INSTALLED' } as never);
    expect(await openDroppedFile(file('Studio.json', PROJECT), d)).toEqual({ refused: 'NOT_INSTALLED' });
  });

  it('a file nobody takes is forgotten after two minutes', () => {
    offerFile(BUDGET, { name: 'a.json', text: '{}', format: 'x/y' }, 1_000);
    expect(takeOpenedFiles(BUDGET, 1_000 + OPENED_FILE_TTL_MS + 1)).toEqual([]);
  });
});

describe('file.takeOpened', () => {
  it("hands the caller's own files only, by its trusted id", async () => {
    offerFile(BUDGET, { name: 'a.json', text: PROJECT, format: 'mnemo-budget/project' });
    const take = actionRegistry['file.takeOpened']!;
    expect(take.permission).toBe('dialog:open');
    expect(await take.handler({ pluginId: 'other', payload: { pluginId: BUDGET } })).toEqual({ files: [] });
    expect(await take.handler({ pluginId: BUDGET, payload: {} })).toEqual({ files: [{ name: 'a.json', text: PROJECT, format: 'mnemo-budget/project' }] });
  });
});

describe('CartridgeFileNudge', () => {
  it('tells its own cartridge a file waits, no content, and nobody else', () => {
    const post = vi.fn();
    const ref = createRef<HTMLIFrameElement>();
    (ref as { current: unknown }).current = { src: 'http://localhost:5799/', contentWindow: { postMessage: post } };
    const { unmount } = render(<CartridgeFileNudge pluginId={BUDGET} iframeRef={ref} active />);
    offerFile('other', { name: 'x.json', text: '{}', format: 'x/y' });
    expect(post).not.toHaveBeenCalled();
    offerFile(BUDGET, { name: 'a.json', text: PROJECT, format: 'mnemo-budget/project' });
    expect(post).toHaveBeenCalledWith({ type: FILE_WAITING_MESSAGE }, 'http://localhost:5799');
    unmount();
    offerFile(BUDGET, { name: 'b.json', text: PROJECT, format: 'mnemo-budget/project' });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
