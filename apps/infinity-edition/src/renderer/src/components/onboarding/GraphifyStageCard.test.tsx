// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The graphify card of « Ton usage » (doc 208 §5.11): it looks only where the
 * person points, says each state, declares the project's SOURCE folder to the
 * vault step, and with nothing found gives the two commands, never an install
 * into the person's agent or git hooks.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import GraphifyStageCard from './GraphifyStageCard';
import { readNoteFolders } from './declaredNoteFolders';

const scanMock = () => window.mnemo.connectors.graphifyProjects as unknown as ReturnType<typeof vi.fn>;
const project = (path: string, stale: boolean | null) => ({ path, graphAt: '2026-11-08T09:30:00.000Z', lastCommitAt: null, stale });
const answer = (projects: ReturnType<typeof project>[], over: Record<string, unknown> = {}) =>
  scanMock().mockResolvedValue({ success: true, data: { engineLive: true, refused: [], projects, truncated: false, ...over } });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  answer([]);
});

describe('GraphifyStageCard', () => {
  it('says it is looking, then gives the two commands and the credit when nothing is found', async () => {
    render(<GraphifyStageCard />);
    expect(screen.getByTestId('graphify-loading')).toBeTruthy();
    const commands = (await screen.findAllByTestId('graphify-command')).map((el) => el.textContent);
    expect(commands).toEqual(['pip install graphifyy', 'graphify extract . --code-only']);
    const card = screen.getByTestId('notes-source-graphify');
    expect(card.textContent).not.toMatch(/graphify (claude |hook )?install/);
    expect(screen.getByTestId('graphify-credit').textContent).toMatch(/Apache-2\.0/);
    // Nothing was picked yet: « none found here » would be a claim about no folder.
    expect(screen.queryByTestId('graphify-none')).toBeNull();
  });

  it('searches the folder the person picks, and says when nothing is there', async () => {
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/Users/me/code') as never;
    render(<GraphifyStageCard />);
    await screen.findByTestId('graphify-howto');
    fireEvent.click(screen.getByTestId('graphify-pick'));
    await waitFor(() => expect(scanMock()).toHaveBeenLastCalledWith(['C:/Users/me/code']));
    expect(await screen.findByTestId('graphify-none')).toBeTruthy();
    expect(screen.getAllByTestId('graphify-root').map((el) => el.textContent)).toEqual(['C:/Users/me/code']);
  });

  it('lists the projects found with the age of each graph, unknown never said up to date', async () => {
    answer([project('C:/code/app', true), project('C:/code/tool', null)]);
    render(<GraphifyStageCard />);
    const rows = await screen.findAllByTestId('graphify-project');
    expect(rows.map((r) => within(r).getByTestId('graphify-age').getAttribute('data-age'))).toEqual(['behind', 'unknown']);
    expect(within(rows[1]!).getByTestId('graphify-age').textContent).not.toMatch(/up to date|à jour/i);
    expect(screen.queryByTestId('graphify-howto')).toBeNull();
  });

  it('declares the project folder to the vault step, as a graphify source', async () => {
    answer([project('C:/code/app', false)]);
    render(<GraphifyStageCard />);
    fireEvent.click(await screen.findByTestId('graphify-watch'));
    expect(readNoteFolders()).toEqual([{ path: 'C:/code/app', source: 'graphify' }]);
    expect(screen.getByTestId('graphify-declared')).toBeTruthy();
  });

  it('says the error and each refused folder', async () => {
    scanMock().mockResolvedValueOnce({ success: false, error: 'TIMEOUT' });
    const { unmount } = render(<GraphifyStageCard />);
    expect((await screen.findByTestId('graphify-error')).textContent).toContain('TIMEOUT');
    unmount();
    answer([], { refused: [{ path: 'D:/elsewhere', error: 'OUTSIDE_HOME' }] });
    render(<GraphifyStageCard />);
    expect((await screen.findByTestId('graphify-refused')).textContent).toContain('D:/elsewhere');
  });
});
