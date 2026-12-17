// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CodeGraphWidget — the Code graph window (doc 208 §5.12), on mocked channels:
 * a project from the graphify search, the god-node start, a click that opens
 * neighbours and asks code.impact, and the panel's words for each case.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, type ComponentProps } from 'react';
import CodeGraphWidget from '../CodeGraphWidget';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.codeGraph as unknown as { read: Fn; impact: Fn };
const scan = () => window.mnemo.connectors.graphifyProjects as unknown as Fn;
const props = {} as ComponentProps<typeof CodeGraphWidget>;

const PROJECT = 'C:\\Users\\t\\code\\core-engine';
const node = (id: string, label: string, extra: Partial<CodeGraphNode> = {}): CodeGraphNode => ({
  id, label, file: `src/${id}.ts`, line: 10, community: 1, communityName: 'Community 1',
  fileType: 'code', isFile: false, external: false, degree: 5, ...extra,
});
const GODS = [node('core', 'DevVaultCore', { degree: 172 }), node('engine', 'DocWatchEngine', { degree: 127 })];
const answer = (over: Partial<CodeImpactAnswer> = {}): CodeImpactAnswer => ({
  success: true, symbol: 'DevVaultCore', ambiguous: false,
  targets: [{ label: 'DevVaultCore', file: 'src/core.ts', line: 10, truncated: false, callers: [
    { label: 'openVault()', file: 'src/vault/open.ts', line: 42, depth: 1, calls: 'DevVaultCore', confidence: 'EXTRACTED' },
  ] }],
  gaps: {
    tests: [{ file: 'packages/core-engine/src/__tests__/core.test.ts', line: 7, text: 'new DevVaultCore()' }],
    otherPackages: [{ file: 'apps/infinity-edition/src/main/x.ts', line: 3, text: 'DevVaultCore' }],
    unexplained: [], docs: [], otherFiles: 0, truncated: false,
  },
  gapsError: null,
  graph: { path: 'x', builtAt: 1, lastCommitAt: 2, stale: false },
  memory: null, memoryError: null, notes: [],
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  scan().mockReset().mockResolvedValue({ success: true, data: { engineLive: true, refused: [], truncated: false, projects: [{ path: PROJECT, graphAt: null, lastCommitAt: null, stale: null }] } });
  api().read.mockReset().mockImplementation(async (_p: string, req: CodeGraphRequest) => {
    if (req.op === 'open') return { success: true, data: { op: 'open', graph: { builtAt: 1, lastCommitAt: 2, stale: true, nodeCount: 3761, linkCount: 9248 }, gods: GODS, links: [] } };
    if (req.op === 'node') {
      const center = GODS.find((g) => g.id === req.id) ?? GODS[0];
      const extra = Array.from({ length: 3 }, (_, i) => node(`${req.id}-n${i}`, `${req.id}Neighbour${i}()`));
      return { success: true, data: { op: 'node', center, neighbors: extra, total: 172, links: extra.map((e) => ({ source: req.id, target: e.id, relations: ['calls'], confidence: 'EXTRACTED' })) } };
    }
    return { success: true, data: { op: 'search', matches: [], total: 0 } };
  });
  api().impact.mockReset().mockResolvedValue({ success: true, data: answer() });
});

describe('CodeGraphWidget', () => {
  it('🚨 opens on the central pieces of a project the search found, never the whole graph', async () => {
    render(<CodeGraphWidget {...props} />);
    const list = await screen.findByTestId('code-graph-nodes');
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['DevVaultCore', 'DocWatchEngine']);
    expect(api().read).toHaveBeenCalledWith(PROJECT, { op: 'open' });
    expect(screen.getByTestId('code-graph-shown').textContent).toContain('2');
    // The graph is behind: the window says it.
    expect(screen.getByTestId('code-graph-stale')).toBeTruthy();
    expect(screen.getByTestId('graphify-credit')).toBeTruthy();
  });

  it('🚨 under React.StrictMode (the app\'s root) the answer is not dropped: the window leaves « reading »', async () => {
    render(<StrictMode><CodeGraphWidget {...props} /></StrictMode>);
    const list = await screen.findByTestId('code-graph-nodes');
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['DevVaultCore', 'DocWatchEngine']);
  });

  it('🚨 reads nothing before the graphify search has answered', async () => {
    let finish: (v: unknown) => void = () => {};
    scan().mockReturnValue(new Promise((r) => { finish = r; }));
    localStorage.setItem('mnemo:code_graph_project', PROJECT);
    render(<CodeGraphWidget {...props} />);
    await Promise.resolve();
    expect(api().read).not.toHaveBeenCalled();
    finish({ success: true, data: { engineLive: true, refused: [], truncated: false, projects: [{ path: PROJECT, graphAt: null, lastCommitAt: null, stale: null }] } });
    await waitFor(() => expect(api().read).toHaveBeenCalled());
  });

  it('a click opens the node\'s neighbours, says how many are hidden, and shows code.impact beside', async () => {
    render(<CodeGraphWidget {...props} />);
    const list = await screen.findByTestId('code-graph-nodes');
    fireEvent.click(within(list).getByText('DevVaultCore'));
    await waitFor(() => expect(within(screen.getByTestId('code-graph-nodes')).getAllByRole('button')).toHaveLength(5));
    expect(api().read).toHaveBeenLastCalledWith(PROJECT, { op: 'node', id: 'core', visible: ['core', 'engine'] });
    expect(api().impact).toHaveBeenCalledWith(PROJECT, 'core');
    // 172 neighbours, 3 shown: 169 hidden, said on the node and in the panel.
    expect(await screen.findByTestId('code-graph-hidden')).toBeTruthy();
    expect(screen.getByText('DevVaultCore (+169)')).toBeTruthy();
    const callers = await screen.findByTestId('code-impact-callers');
    expect(callers.textContent).toContain('src/vault/open.ts:42');
    expect(screen.getByTestId('code-impact-tests').textContent).toContain('core.test.ts:7');
    expect(screen.getByTestId('code-impact-packages').textContent).toContain('apps/infinity-edition/src/main/x.ts:3');
    // No document names it: said, not hidden.
    expect(screen.getByTestId('code-impact-docs-nothing')).toBeTruthy();
  });

  it('🚨 two quick clicks keep the neighbours of both nodes (answers landing between two renders)', async () => {
    // Hold both answers, then let them land together, before React renders again.
    const held: Array<() => void> = [];
    const normal = api().read.getMockImplementation() as (p: string, r: CodeGraphRequest) => Promise<unknown>;
    api().read.mockImplementation((p: string, req: CodeGraphRequest) =>
      req.op === 'node' ? new Promise((done) => { held.push(() => done(normal(p, req))); }) : normal(p, req));
    render(<CodeGraphWidget {...props} />);
    const list = await screen.findByTestId('code-graph-nodes');
    fireEvent.click(within(list).getByText('DevVaultCore'));
    fireEvent.click(within(list).getByText('DocWatchEngine'));
    expect(held).toHaveLength(2);
    await act(async () => { for (const release of held) release(); });
    await waitFor(() => expect(within(screen.getByTestId('code-graph-nodes')).getAllByRole('button')).toHaveLength(8));
    expect(screen.getByText('coreNeighbour0()')).toBeTruthy();
    expect(screen.getByText('engineNeighbour0()')).toBeTruthy();
  });

  it('🚨 past 80 nodes the window says how many neighbours it did not place', async () => {
    api().read.mockImplementation(async (_p: string, req: CodeGraphRequest) => {
      if (req.op === 'open') return { success: true, data: { op: 'open', graph: { builtAt: 1, lastCommitAt: null, stale: null, nodeCount: 999, linkCount: 999 }, gods: GODS, links: [] } };
      const many = Array.from({ length: 90 }, (_, i) => node(`m${i}`, `m${i}()`));
      return { success: true, data: { op: 'node', center: GODS[0], neighbors: many, total: 90, links: many.map((m) => ({ source: 'core', target: m.id, relations: ['calls'], confidence: 'EXTRACTED' })) } };
    });
    render(<CodeGraphWidget {...props} />);
    fireEvent.click(within(await screen.findByTestId('code-graph-nodes')).getByText('DevVaultCore'));
    // 2 god nodes + 78 placed = 80; 12 left out, said.
    expect((await screen.findByTestId('code-graph-cap')).textContent).toContain('12');
    expect(within(screen.getByTestId('code-graph-nodes')).getAllByRole('button')).toHaveLength(80);
  });

  it('🚨 nothing found is written as such; a graph behind is said in the panel', async () => {
    api().impact.mockResolvedValue({ success: true, data: answer({
      targets: [{ label: 'DevVaultCore', file: 'src/core.ts', line: 10, truncated: false, callers: [] }],
      gaps: { tests: [], otherPackages: [], unexplained: [], docs: [], otherFiles: 0, truncated: false },
      graph: { path: 'x', builtAt: 1, lastCommitAt: 2, stale: true },
    }) });
    render(<CodeGraphWidget {...props} />);
    fireEvent.click(within(await screen.findByTestId('code-graph-nodes')).getByText('DevVaultCore'));
    expect(await screen.findByTestId('code-impact-nothing')).toBeTruthy();
    expect(screen.getByTestId('code-impact-stale')).toBeTruthy();
  });

  it('an unknown graph age says nothing about being behind (never « up to date » either)', async () => {
    api().impact.mockResolvedValue({ success: true, data: answer({ graph: { path: 'x', builtAt: null, lastCommitAt: null, stale: null } }) });
    render(<CodeGraphWidget {...props} />);
    fireEvent.click(within(await screen.findByTestId('code-graph-nodes')).getByText('DevVaultCore'));
    await screen.findByTestId('code-impact-callers');
    expect(screen.queryByTestId('code-impact-stale')).toBeNull();
  });

  it('a file node has no call chain: a sentence, and code.impact is not asked', async () => {
    api().read.mockImplementation(async (_p: string, req: CodeGraphRequest) => req.op === 'open'
      ? { success: true, data: { op: 'open', graph: { builtAt: 1, lastCommitAt: null, stale: null, nodeCount: 2, linkCount: 1 }, gods: [node('f', 'dev-vault.ts', { isFile: true })], links: [] } }
      : { success: true, data: { op: 'node', center: node('f', 'dev-vault.ts', { isFile: true }), neighbors: [], total: 0, links: [] } });
    render(<CodeGraphWidget {...props} />);
    fireEvent.click(within(await screen.findByTestId('code-graph-nodes')).getByText('dev-vault.ts'));
    expect(await screen.findByTestId('code-impact-kind')).toBeTruthy();
    expect(api().impact).not.toHaveBeenCalled();
  });

  it('no graphify project: the two commands, never `graphify install`', async () => {
    scan().mockResolvedValue({ success: true, data: { engineLive: true, refused: [], truncated: false, projects: [] } });
    render(<CodeGraphWidget {...props} />);
    const none = await screen.findByTestId('code-graph-none');
    expect(none.textContent).toContain('graphify extract . --code-only');
    expect(none.textContent).not.toMatch(/graphify (claude |hook )?install/);
    expect(api().read).not.toHaveBeenCalled();
  });

  it('a refused read is said in words, with its three states', async () => {
    api().read.mockResolvedValue({ success: false, error: 'GRAPH_FORMAT: no nodes/links arrays' });
    render(<CodeGraphWidget {...props} />);
    expect((await screen.findByTestId('code-graph-error')).textContent).toBe('This file is not a graphify graph.');
  });
});
