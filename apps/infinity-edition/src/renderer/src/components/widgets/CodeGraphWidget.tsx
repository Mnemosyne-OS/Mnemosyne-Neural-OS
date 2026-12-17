// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CodeGraphWidget — the Code graph window of the board (doc 208 §5.12).
 *
 * A graphify project's graph, readable: never the whole of it.
 *  1. A project: one the graphify search found (the same search as Settings ›
 *     Connectors and the onboarding, run again when the window opens).
 *  2. A starting point: the central pieces (god nodes), or a node found by its
 *     name. The view shows it and its direct neighbours.
 *  3. A click on a node opens ITS neighbours (at most MAX_NODES on screen, the
 *     rest counted) and shows beside the graph what `code.impact` says: its
 *     callers with file:line, the tests and other packages graphify cannot
 *     see, the documents that name it, « graph behind » when it is.
 *
 * Drawn by the neural map's engine (CodeGraphCanvas). graphify is never run:
 * main only reads `graphify-out/graph.json`. Every read has its three states
 * (loading, error, data) and a deadline; an answer that arrives after the
 * person moved on (another project, another node) is dropped.
 *
 * @module widgets/CodeGraphWidget
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { readGraphifyRoots, useGraphifyScan } from '../onboarding/graphifyScan';
import GraphifyHowTo, { GraphifyCredit } from '../onboarding/GraphifyHowTo';
import CodeGraphCanvas from './codeGraph/CodeGraphCanvas';
import CodeImpactPanel, { type ImpactLoad } from './codeGraph/CodeImpactPanel';
import {
  MAX_NODES,
  emptyView,
  expandNode,
  nodeKind,
  startFromGods,
  startFromNode,
  visibleIds,
  type CodeGraphViewState,
} from './codeGraph/codeGraphView';
import './codeGraph/codeGraph.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Load<T> = { state: 'idle' } | { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; data: T };
type GraphMeta = Extract<CodeGraphData, { op: 'open' }>['graph'];
type T = ReturnType<typeof useI18n>['t'];
type Matches = Load<{ matches: CodeGraphNode[]; total: number }>;

/** Main answers code.impact within 50 s (its door's 45 s plus reading the graph); this only catches a main that never answers. */
const IMPACT_CEILING_MS = 55_000;
/** Main reads within 15 s; same margin as the graphify search. */
const READ_CEILING_MS = 18_000;
const PROJECT_KEY = 'mnemo:code_graph_project';
/** Error codes the window says in its own words; anything else is shown as is. */
const KNOWN_ERRORS = new Set(['UNKNOWN_PROJECT', 'NO_GRAPH', 'GRAPH_FORMAT', 'GRAPH_TOO_BIG', 'OUTSIDE_HOME', 'NOT_A_FOLDER', 'TIMEOUT', 'NODE_NOT_FOUND']);

const errorOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function readSavedProject(): string | null {
  try {
    return localStorage.getItem(PROJECT_KEY);
  } catch (err) {
    console.warn('[CodeGraph] saved project unreadable:', err);
    return null;
  }
}

function saveProject(path: string): void {
  try {
    localStorage.setItem(PROJECT_KEY, path);
  } catch (err) {
    console.warn('[CodeGraph] could not keep the project:', err);
  }
}

/** The last segment of a path, for the project picker. */
function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** Asks main for one slice; resolves to the data or throws the error code. */
async function readSlice(project: string, request: CodeGraphRequest): Promise<CodeGraphData> {
  const res = await withIpcTimeout(window.mnemo.codeGraph.read(project, request), 'codeGraph.read', READ_CEILING_MS);
  if (!res.success || !res.data) throw new Error(res.error ?? 'READ_FAILED');
  return res.data;
}

export default function CodeGraphWidget(props: Props) {
  const { t } = useI18n();
  const [roots] = useState(readGraphifyRoots);
  const { state: scan } = useGraphifyScan(roots);
  const [project, setProject] = useState<string | null>(readSavedProject);
  const [meta, setMeta] = useState<Load<GraphMeta>>({ state: 'idle' });
  const [view, setView] = useState<CodeGraphViewState>(emptyView);
  const [fitKey, setFitKey] = useState(0);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Load<{ matches: CodeGraphNode[]; total: number }>>({ state: 'idle' });
  const [selected, setSelected] = useState<string | null>(null);
  const [impact, setImpact] = useState<ImpactLoad>({ state: 'idle' });
  const [note, setNote] = useState<string | null>(null);
  /** Bumped on every new project or start: an older answer is dropped. */
  const epoch = useRef(0);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selected;
  const viewRef = useRef(view);
  viewRef.current = view;
  const alive = useRef(true);
  // Set back to true on every mount: React.StrictMode (the app's root) mounts,
  // unmounts and mounts again, and a guard left false drops every answer.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const errorText = useCallback((code: string): string => {
    const head = code.split(':')[0]?.trim() ?? code;
    return KNOWN_ERRORS.has(head) ? t(`codeGraph.error.${head}`) : t('codeGraph.error.generic', { error: code });
  }, [t]);

  const projects = scan.status === 'done' ? scan.data.projects : [];

  // A project the search did not find (moved, or never there) is not kept.
  useEffect(function dropAProjectNotFound() {
    if (scan.status !== 'done') return;
    const paths = scan.data.projects.map((p) => p.path);
    if (project && paths.includes(project)) return;
    setProject(paths[0] ?? null);
  }, [scan, project]);

  const startGods = useCallback(function openOnGods(path: string) {
    const mine = ++epoch.current;
    setMeta({ state: 'reading' });
    setView(emptyView());
    setSelected(null);
    setImpact({ state: 'idle' });
    setMatches({ state: 'idle' });
    setNote(null);
    readSlice(path, { op: 'open' })
      .then((data) => {
        if (!alive.current || mine !== epoch.current || data.op !== 'open') return;
        setMeta({ state: 'ready', data: data.graph });
        setView(startFromGods(data.gods, data.links));
        setFitKey((k) => k + 1);
      })
      .catch((err: unknown) => {
        if (!alive.current || mine !== epoch.current) return;
        console.error('[CodeGraph] open failed:', err);
        setMeta({ state: 'error', error: errorOf(err) });
      });
  }, []);

  // Only once the search found it: main reads no project a search has not found.
  const projectFound = scan.status === 'done' && !!project && scan.data.projects.some((p) => p.path === project);
  useEffect(() => {
    if (!project || !projectFound) return;
    saveProject(project);
    startGods(project);
  }, [project, projectFound, startGods]);

  const loadImpact = useCallback(function askImpact(path: string, node: CodeGraphNode) {
    if (nodeKind(node) !== 'symbol') { setImpact({ state: 'idle' }); return; }
    setImpact({ state: 'reading' });
    withIpcTimeout(window.mnemo.codeGraph.impact(path, node.id), 'codeGraph.impact', IMPACT_CEILING_MS)
      .then((res) => {
        if (!alive.current || selectedRef.current !== node.id) return;
        if (res.success && res.data) setImpact({ state: 'ready', data: res.data });
        else setImpact({ state: 'error', error: res.error ?? 'IMPACT_FAILED' });
      })
      .catch((err: unknown) => {
        if (!alive.current || selectedRef.current !== node.id) return;
        console.error('[CodeGraph] impact failed:', err);
        setImpact({ state: 'error', error: errorOf(err) });
      });
  }, []);

  /** Starts the view again from one node (a search hit). */
  const startAt = useCallback(function startAtNode(id: string) {
    if (!project) return;
    const mine = ++epoch.current;
    setNote(null);
    readSlice(project, { op: 'node', id })
      .then((data) => {
        if (!alive.current || mine !== epoch.current || data.op !== 'node') return;
        const next = startFromNode(data.center, data.neighbors, data.total, data.links);
        setView(next);
        setFitKey((k) => k + 1);
        setSelected(data.center.id);
        selectedRef.current = data.center.id;
        loadImpact(project, data.center);
      })
      .catch((err: unknown) => {
        if (!alive.current || mine !== epoch.current) return;
        console.error('[CodeGraph] start failed:', err);
        setNote(errorText(errorOf(err)));
      });
  }, [project, loadImpact, errorText]);

  /** A click on a shown node: the panel answers for it, and its neighbours open. */
  const pick = useCallback(function pickNode(id: string) {
    const shown = viewRef.current.nodes.get(id);
    if (!project || !shown) return;
    setSelected(id);
    selectedRef.current = id;
    loadImpact(project, shown.node);
    if (shown.expanded) return;
    const mine = epoch.current;
    readSlice(project, { op: 'node', id, visible: visibleIds(viewRef.current) })
      .then((data) => {
        if (!alive.current || mine !== epoch.current || data.op !== 'node') return;
        // From the state React holds, not the last render's: two quick clicks
        // whose answers land between two renders both keep their neighbours.
        setView((prev) => expandNode(prev, id, data.neighbors, data.total, data.links));
        setNote(null);
      })
      .catch((err: unknown) => {
        if (!alive.current || mine !== epoch.current) return;
        console.error('[CodeGraph] expand failed:', err);
        setNote(errorText(errorOf(err)));
      });
  }, [project, loadImpact, errorText]);

  const search = (e: FormEvent): void => {
    e.preventDefault();
    const text = query.trim();
    if (!project || !text) return;
    const mine = epoch.current;
    setMatches({ state: 'reading' });
    readSlice(project, { op: 'search', text })
      .then((data) => {
        if (!alive.current || mine !== epoch.current || data.op !== 'search') return;
        setMatches({ state: 'ready', data: { matches: data.matches, total: data.total } });
        const only = data.matches[0];
        if (data.total === 1 && only) startAt(only.id);
      })
      .catch((err: unknown) => {
        if (!alive.current || mine !== epoch.current) return;
        console.error('[CodeGraph] search failed:', err);
        setMatches({ state: 'error', error: errorOf(err) });
      });
  };

  const selectedNode = selected ? view.nodes.get(selected) ?? null : null;
  const shownCount = view.nodes.size;
  const groups = useMemo(function countGroups() {
    const seen = new Map<string, number>();
    for (const n of view.nodes.values()) {
      const name = n.node.communityName;
      if (name) seen.set(name, (seen.get(name) ?? 0) + 1);
    }
    return seen.size;
  }, [view]);

  let body: JSX.Element;
  if (scan.status === 'loading' && projects.length === 0) {
    body = <p className="cg-center" role="status">{t('graphify.searching')}</p>;
  } else if (scan.status === 'error') {
    body = <p className="cg-center cg-error" role="alert">{t('graphify.error').replace('{error}', scan.error)}</p>;
  } else if (projects.length === 0) {
    body = (
      <div className="cg-howto" data-testid="code-graph-none">
        <p>{t('graphify.noneFound')}</p>
        <GraphifyHowTo />
      </div>
    );
  } else if (meta.state === 'error') {
    body = <p className="cg-center cg-error" role="alert" data-testid="code-graph-error">{errorText(meta.error)}</p>;
  } else if (meta.state !== 'ready') {
    body = <p className="cg-center" role="status">{t('codeGraph.reading')}</p>;
  } else {
    body = (
      <CodeGraphReady errorText={errorText} fitKey={fitKey} groups={groups} impact={impact} matches={matches} meta={meta.data}
        note={note} pick={pick} selected={selected} selectedNode={selectedNode} shownCount={shownCount} startAt={startAt} t={t} view={view} />
    );
  }

  return (
    <WidgetShell {...props} icon="⌬" title={t('codeGraph.title')} initW={1180} initH={760} minW={520} minH={420} canMaximize canResize>
      <div className="cg-root" data-testid="code-graph">
        {projects.length > 0 && (
          <CodeGraphBar fitDisabled={meta.state !== 'ready'} project={project} projects={projects} query={query} search={search}
            searchDisabled={!query.trim() || meta.state !== 'ready'} setFitKey={setFitKey} setProject={setProject} setQuery={setQuery} startGods={startGods} t={t} />
        )}
        {body}
        <GraphifyCredit />
      </div>
    </WidgetShell>
  );
}

/** The search answer: nothing found, or the matches to start from when there are several. */
function CodeGraphMatches({ matches, startAt, t }: { matches: Matches; startAt: (id: string) => void; t: T }) {
  return (
    <>
      {matches.state === 'ready' && (
        matches.data.total === 0
          ? <p className="cg-note" data-testid="code-graph-no-match">{t('codeGraph.noMatch')}</p>
          : matches.data.total > 1 && (
            <div className="cg-matches" data-testid="code-graph-matches">
              <span className="cg-note">{t('codeGraph.matches', { n: matches.data.matches.length, total: matches.data.total })}</span>
              {matches.data.matches.map((m) => (
                <button key={m.id} type="button" onClick={() => startAt(m.id)} title={m.file ?? undefined}>
                  {m.label}
                </button>
              ))}
            </div>
          )
      )}
    </>
  );
}

/** A read graph: its figures, the notes, the search answer, the legend, the canvas with the impact panel, and the node list. */
function CodeGraphReady({ errorText, fitKey, groups, impact, matches, meta, note, pick, selected, selectedNode, shownCount, startAt, t, view }: {
  errorText: (code: string) => string;
  fitKey: number;
  groups: number;
  impact: ImpactLoad;
  matches: Matches;
  meta: GraphMeta;
  note: string | null;
  pick: (id: string) => void;
  selected: string | null;
  selectedNode: ReturnType<CodeGraphViewState['nodes']['get']> | null;
  shownCount: number;
  startAt: (id: string) => void;
  t: T;
  view: CodeGraphViewState;
}) {
  return (
    <>
      <div className="cg-meta" data-testid="code-graph-meta">
        <span>{t('codeGraph.counts', { nodes: meta.nodeCount, links: meta.linkCount })}</span>
        <span>{t('codeGraph.builtAt', { date: new Date(meta.builtAt).toLocaleString() })}</span>
        <span data-testid="code-graph-shown">{t('codeGraph.shown', { n: shownCount, max: MAX_NODES })}</span>
        {groups > 0 && <span>{t('codeGraph.groups', { n: groups })}</span>}
      </div>
      {meta.stale === true && <p className="cg-warn" data-testid="code-graph-stale">{t('codeGraph.stale')}</p>}
      {view.capRefused > 0 && <p className="cg-note" data-testid="code-graph-cap">{t('codeGraph.capReached', { max: MAX_NODES, n: view.capRefused })}</p>}
      {note && <p className="cg-note" data-testid="code-graph-note">{note}</p>}
      {matches.state === 'reading' && <p className="cg-note" role="status">{t('codeGraph.searching')}</p>}
      {matches.state === 'error' && <p className="cg-error" role="alert">{errorText(matches.error)}</p>}
      <CodeGraphMatches matches={matches} startAt={startAt} t={t} />
      <div className="cg-legend">
        <span><span className="cg-solid" aria-hidden />{t('codeGraph.legend.found')}</span>
        <span><span className="cg-dashed" aria-hidden />{t('codeGraph.legend.guessed')}</span>
        <span>{t('codeGraph.legend.groups')}</span>
      </div>
      <div className="cg-body">
        <CodeGraphCanvas view={view} selected={selected} fitKey={fitKey} onPick={pick} label={t('codeGraph.canvasLabel')} />
        <CodeImpactPanel node={selectedNode?.node ?? null} hidden={selectedNode?.hidden ?? null} impact={impact} />
      </div>
      <ul className="cg-a11y" aria-label={t('codeGraph.nodesList')} data-testid="code-graph-nodes">
        {[...view.nodes.values()].map((n) => (
          <li key={n.id}>
            <button type="button" onClick={() => pick(n.id)} aria-pressed={n.id === selected}>
              {n.hidden ? `${n.node.label} (+${n.hidden})` : n.node.label}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The bar above the graph: the project, the search, back to the central pieces, and fit. */
function CodeGraphBar({ fitDisabled, project, projects, query, search, searchDisabled, setFitKey, setProject, setQuery, startGods, t }: {
  fitDisabled: boolean;
  project: string | null;
  projects: Array<{ path: string }>;
  query: string;
  search: (e: FormEvent) => void;
  searchDisabled: boolean;
  setFitKey: Dispatch<SetStateAction<number>>;
  setProject: Dispatch<SetStateAction<string | null>>;
  setQuery: Dispatch<SetStateAction<string>>;
  startGods: (path: string) => void;
  t: T;
}) {
  return (
    <div className="cg-bar">
      <select
        aria-label={t('codeGraph.project')}
        value={project ?? ''}
        onChange={(e) => setProject(e.target.value || null)}
        data-testid="code-graph-project"
      >
        {projects.map((p) => (
          <option key={p.path} value={p.path} title={p.path}>{folderName(p.path)}</option>
        ))}
      </select>
      <form className="cg-search" onSubmit={search} role="search">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('codeGraph.searchPlaceholder')}
          aria-label={t('codeGraph.searchPlaceholder')}
          data-testid="code-graph-search"
        />
        <button type="submit" disabled={searchDisabled}>{t('codeGraph.search')}</button>
      </form>
      <button type="button" onClick={() => project && startGods(project)} disabled={!project}>{t('codeGraph.gods')}</button>
      <button type="button" onClick={() => setFitKey((k) => k + 1)} disabled={fitDisabled}>{t('codeGraph.fit')}</button>
    </div>
  );
}
