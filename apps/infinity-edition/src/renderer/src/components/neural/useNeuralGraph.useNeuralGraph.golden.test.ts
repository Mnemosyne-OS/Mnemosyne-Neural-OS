// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNeuralGraph, pinned before it is split (CONVENTIONS §4.3).
 *
 * The hook in standby (no topology fetch), with the loaded graph written by
 * hand into its refs, so what is pinned is its own logic: the hidden spine and
 * vault sets read at mount and toggled, the legend lens, and the view switch
 * that clamps the node limit and trims what is loaded above the new ceiling.
 * After every step: the exposed state, a summary of the graph refs, and the
 * ordered journal of storage writes, layout events and warnings.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { useNeuralGraph } from './useNeuralGraph';
import { GRAPH_VIEW_KEY, type GraphView } from './graphView';
import { resetWebGLVerdictForTests } from './webglSupport';
import type { GraphLink, GraphNode } from './neuralTypes';
import { checkGolden, playTwice, plain } from '../../testing/goldenKit';

const journal: unknown[] = [];
const h = { setThrows: false };

type Api = ReturnType<typeof useNeuralGraph>;
type Step = [string, (api: Api) => void];
interface Scenario {
  name: string;
  webglOk: boolean;
  storage: Record<string, string>;
  /** Nodes loaded by hand before the steps (links join i to i+1 and i to i+7). */
  loaded?: number;
  steps: Step[];
}

function graph(n: number): { nodes: GraphNode[]; links: GraphLink[] } {
  const nodes = Array.from({ length: n }, (_, i) => ({ id: i + 1, label: `n${i + 1}`, spineType: 'fact', vectorDim: 'local', vaultId: 'v', vaultName: 'V', degree: 1 }) as GraphNode);
  const links: GraphLink[] = [];
  for (let i = 1; i <= n; i++) {
    if (i + 1 <= n) links.push({ source: i, target: i + 1, weight: 0.5, interVault: false } as GraphLink);
    if (i + 7 <= n) links.push({ source: i, target: i + 7, weight: 0.4, interVault: i % 2 === 0 } as GraphLink);
  }
  return { nodes, links };
}

const view = (v: GraphView): Step => [`view ${v}`, api => api.handleViewChange(v)];
const spine = (t: string): Step => [`spine ${t}`, api => api.handleToggleSpine(t)];
const vault = (v: string): Step => [`vault ${v}`, api => api.handleToggleVault(v)];
const showAll: Step = ['show all vaults', api => api.handleShowAllVaults()];
const lens = (l: 'spine' | 'vault'): Step => [`lens ${l}`, api => api.handleLegendLensChange(l)];
const throwing = (on: boolean): Step => [`storage writes ${on ? 'throw' : 'work'}`, () => { h.setThrows = on; }];

const SCENARIOS: Scenario[] = [
  { name: 'nothing stored: toggles, lens, show all', webglOk: true, storage: {},
    steps: [spine('fact'), spine('idea'), spine('fact'), vault('a'), vault('b'), vault('a'), showAll, showAll, lens('vault'), lens('spine')] },
  { name: 'stored sets and lens read at mount', webglOk: true,
    storage: { 'mnemo:graph_hidden_spines': '["fact","idea"]', 'mnemo:graph_hidden_vaults': '["x"]', 'mnemo:graph_legend_lens': 'vault' },
    steps: [spine('idea'), vault('x'), vault('y')] },
  { name: 'unreadable stored sets open with everything shown', webglOk: true,
    storage: { 'mnemo:graph_hidden_spines': '{nope', 'mnemo:graph_hidden_vaults': '[1,', 'mnemo:graph_legend_lens': 'other' }, steps: [] },
  { name: 'empty stored sets', webglOk: true, storage: { 'mnemo:graph_hidden_spines': '', 'mnemo:graph_hidden_vaults': '' }, steps: [showAll] },
  { name: 'storage writes refused', webglOk: true, storage: { 'mnemo:graph_hidden_vaults': '["x"]' },
    steps: [throwing(true), spine('fact'), vault('x'), vault('y'), showAll, lens('vault'), throwing(false), vault('z')] },
  { name: 'view switch with WebGL: limit clamped, nothing above the ceiling', webglOk: true, storage: { [GRAPH_VIEW_KEY]: '3d', 'mnemo:graph_node_limit': '20000' }, loaded: 40,
    steps: [view('2d'), view('atlas'), view('3d'), view('3d')] },
  { name: 'view switch without WebGL trims the canvas 2D graph', webglOk: false, storage: { [GRAPH_VIEW_KEY]: '3d', 'mnemo:graph_node_limit': '2000' }, loaded: 1_600,
    steps: [view('3d'), view('2d'), view('atlas')] },
  { name: 'atlas trims a big 3D graph, raises a small limit', webglOk: true, storage: { [GRAPH_VIEW_KEY]: '3d', 'mnemo:graph_node_limit': '300' }, loaded: 6_010,
    steps: [view('atlas'), view('2d')] },
  { name: 'all nodes above the ceiling but the linked ones below', webglOk: false, storage: { [GRAPH_VIEW_KEY]: '3d', 'mnemo:graph_node_limit': '100' }, loaded: -1,
    steps: [view('2d')] },
];

function refsSummary(api: Api): unknown {
  const ids = (ns: GraphNode[]) => [ns.length, ns[0]?.id ?? null, ns[ns.length - 1]?.id ?? null];
  const sum = (ls: GraphLink[]) => [ls.length, ls.reduce((a, l) => (a * 31 + l.source * 7 + l.target) % 1_000_003, 0)];
  return {
    all: ids(api.allNodesRef.current), nodes: ids(api.nodesRef.current),
    links: sum(api.linksRef.current), allLinks: sum(api.allLinksRef.current),
    map: [api.nodeMapRef.current.size, [...api.nodeMapRef.current.keys()].slice(-2)],
  };
}

function state(api: Api, step: string): unknown {
  return plain({
    step,
    view: api.view, chosenView: api.chosenView, nodeLimit: api.nodeLimit,
    nodeCount: api.nodeCount, linkCount: api.linkCount, reloadKey: api.reloadKey,
    hiddenSpines: [...api.hiddenSpines], hiddenVaults: [...api.hiddenVaults], legendLens: api.legendLens,
    refs: refsSummary(api),
    journal: journal.splice(0),
  });
}

function play(s: Scenario): unknown {
  journal.length = 0;
  h.setThrows = false;
  localStorage.clear();
  for (const [k, v] of Object.entries(s.storage)) localStorage.setItem(k, v);
  // The recorded refusal carries no reason: the hook only reads ok.
  resetWebGLVerdictForTests({ ok: s.webglOk } as unknown as Parameters<typeof resetWebGLVerdictForTests>[0]);
  journal.length = 0;
  const view = renderHook(() => useNeuralGraph());
  const api = () => view.result.current;
  if (s.loaded && s.loaded > 0) {
    const { nodes, links } = graph(s.loaded);
    api().allNodesRef.current = nodes;
    api().allLinksRef.current = links;
    api().nodesRef.current = nodes;
    api().linksRef.current = links;
    api().nodeMapRef.current = new Map(nodes.map(n => [n.id, n]));
  }
  // -1: the linked population is a small part of everything loaded.
  if (s.loaded === -1) {
    const { nodes, links } = graph(1_600);
    api().allNodesRef.current = nodes;
    api().allLinksRef.current = links;
    api().nodesRef.current = nodes.slice(0, 30);
    api().linksRef.current = links.filter(l => l.source <= 30 && l.target <= 30);
    api().nodeMapRef.current = new Map(nodes.slice(0, 30).map(n => [n.id, n]));
  }
  const out: unknown[] = [state(api(), 'mount')];
  for (const [label, run] of s.steps) {
    act(() => { run(api()); });
    out.push(state(api(), label));
  }
  view.unmount();
  return out;
}

const GOLDEN = join(__dirname, 'useNeuralGraph.useNeuralGraph.golden.json');

describe('useNeuralGraph, pinned (golden)', () => {
  beforeEach(() => {
    // Standby: the map waits, nothing is fetched.
    vi.spyOn(performance, 'now').mockReturnValue(100);
    const setItem = window.localStorage.setItem.bind(window.localStorage);
    vi.spyOn(window.localStorage, 'setItem').mockImplementation((k: string, v: string) => {
      journal.push(['setItem', k, v]);
      if (h.setThrows) throw new Error('quota');
      setItem(k, v);
    });
    vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { journal.push(['warn', String(a[0])]); });
    const real = window.dispatchEvent.bind(window);
    vi.spyOn(window, 'dispatchEvent').mockImplementation((e: Event) => { journal.push(['dispatch', e.type]); return real(e); });
  });
  afterEach(() => { vi.restoreAllMocks(); resetWebGLVerdictForTests(undefined); localStorage.clear(); });

  it('every toggle and view switch does exactly what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 120_000);
});
