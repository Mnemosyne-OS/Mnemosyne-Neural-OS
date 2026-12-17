// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoBoard — the backlog looked at as PROJECTS (doc 170 §3), lazy.
 *
 * Six ways in, one component, because they share the rows and the actions:
 *
 *  - overview : the whole backlog on one screen — the day's counts, then one
 *               tile per project (TodoOverview, doc 170 §10).
 *  - projects : one tile per list — its progress, its work by status, what
 *               comes next in it, what is asleep, when it last moved. Lists
 *               with work done and nothing left fold at the bottom.
 *  - project  : one list, by step (the plan's own order), each step with its
 *               count and folded when it is done; notes apart, folded; done
 *               tasks behind « +N done » per step.
 *  - triage   : what an agent or a voice filed and nobody has looked at, by
 *               list, with the four answers (keep, today, later, drop).
 *  - stale    : the tasks asleep for 30 days or more, oldest first, with the
 *               same answers plus « done ». This is the review that turns 129
 *               old tasks into a list a person can work from.
 *  - search   : a word or a number, across every list.
 *
 * The rows themselves are drawn by the widget (`renderTask`): it owns the
 * overlays a row opens (alarm editor, menu, detail editor). The drag that
 * reorders a project's list lives HERE, so `todoDragDrop` stays out of the
 * boot graph with the rest of this file.
 *
 * 🎭 Every number is counted off the file in hand, and notes are in none.
 */
import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ChevronDown, ChevronRight, Moon, Inbox, Check, Sun, Pause, X, Archive, Plus, StickyNote, FolderOpen,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDropZone, anchorAt, startRowDrag, type DropAnchor } from './todoDragDrop';
import {
  keepTask, acceptAllTriage, setStatus, dropTask, toggleComplete, archiveCompleted, moveTaskNear,
} from './todoActions';
import {
  categoriesOf, catLabel, listOf, staleDays, isNote, parseTaskNumber, type TabKey, type Task, type TodoData,
} from './todoShared';
import {
  projectSteps, projectNotes, triageGroups, searchTasks,
} from './todoViews';
import { overviewModel } from './todoOverviewModel';
import TodoOverview, { ProjectTileGrid } from './TodoOverview';

export type BoardMode = 'overview' | 'projects' | 'project' | 'triage' | 'stale' | 'search';

/** What a row needs from the board when it can be dragged. */
export interface RowDrag {
  dragging: boolean;
  dropEdge: 'top' | 'bottom' | null;
  onDragStart: (task: Task, e: React.DragEvent) => void;
  onDragEnd: () => void;
}

export interface TodoBoardProps {
  mode: BoardMode;
  data: TodoData;
  now: number;
  projectKey: TabKey | null;
  query: string;
  renderTask: (task: Task, tab: TabKey, opts: { showList?: boolean; drag?: RowDrag }) => React.ReactNode;
  onOpenProject: (key: TabKey) => void;
  onBack: () => void;
  onShowStale: () => void;
  onManageLists: () => void;
  onShowToday: () => void;
  onShowTriage: () => void;
}

const smallButton: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4,
  background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: 5,
  color: 'var(--text-secondary)', cursor: 'pointer', padding: '2px 7px',
  fontSize: 9, fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap',
};

const sectionTitle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, width: '100%',
  background: 'transparent', border: 'none', cursor: 'pointer', padding: '6px 2px 2px',
  fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600,
};

export default function TodoBoard(props: TodoBoardProps) {
  switch (props.mode) {
    case 'overview': return <TodoOverview {...props} />;
    case 'projects': return <ProjectsOverview {...props} />;
    case 'project': return <ProjectView {...props} />;
    case 'triage': return <ReviewView {...props} kind="triage" />;
    case 'stale': return <ReviewView {...props} kind="stale" />;
    case 'search': return <SearchView {...props} />;
    default: return null;
  }
}

function Empty({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6,
      padding: '28px 16px', textAlign: 'center', fontSize: 10, lineHeight: 1.5,
      fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
    }}>
      {icon}
      <div>{children}</div>
    </div>
  );
}

// ── Projects ────────────────────────────────────────────────────────────────

/**
 * Every project as a tile with a preview of what comes next in it (field
 * 2026-10-23, a maximized window of full-width rows: « met des tuiles c mieux
 * avec une sorte d'aperçu »). The tiles are the overview's own, so the two
 * views never show a project two ways.
 */
function ProjectsOverview({ data, now, onOpenProject, onShowStale, onManageLists }: TodoBoardProps) {
  const { t } = useI18n();
  const model = useMemo(() => overviewModel(data, now), [data, now]);
  const { open, asleep } = model.counts;

  return (
    <div data-testid="todo-projects" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
        <span style={{ flex: 1 }}>{t('todo.board.projects.summary', { open, projects: model.active.length })}</span>
        {asleep > 0 && (
          <button type="button" style={smallButton} onClick={onShowStale} data-testid="todo-show-stale">
            <Moon size={10} />{t('todo.board.projects.review', { count: asleep })}
          </button>
        )}
        <button type="button" style={smallButton} onClick={onManageLists}>
          <Plus size={10} />{t('todo.board.projects.add')}
        </button>
      </div>
      <ProjectTileGrid model={model} data={data} now={now} onOpenProject={onOpenProject} tileTestId="todo-project" />
    </div>
  );
}

// ── One project ─────────────────────────────────────────────────────────────

/** A project that no longer exists has no tasks: one array, so the memos keep their inputs. */
const NO_TASKS: Task[] = [];

function ProjectView({ data, projectKey, renderTask, onBack }: TodoBoardProps) {
  const { t } = useI18n();
  const cat = categoriesOf(data).find(c => c.key === projectKey) ?? null;
  const catKey = cat?.key ?? null;
  const tasks = useMemo(() => (catKey ? listOf(data, catKey) : NO_TASKS), [data, catKey]);
  const steps = useMemo(() => projectSteps(tasks), [tasks]);
  const notes = useMemo(() => projectNotes(tasks), [tasks]);
  const done = tasks.filter(x => x.completed && !isNote(x)).length;
  const triage = tasks.filter(x => x.triage && !x.completed).length;
  // Folded by the person, keyed by step name; a step with nothing open starts folded.
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [showDone, setShowDone] = useState<Record<string, boolean>>({});
  const [notesOpen, setNotesOpen] = useState(false);

  // ── Dragging a task within the project ──
  const dragRef = useRef<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [gap, setGap] = useState<DropAnchor | null>(null);
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  const endDrag = () => { dragRef.current = null; setDragId(null); setGap(null); };
  useDropZone(listEl, {
    enabled: () => dragRef.current !== null,
    autoScroll: true,
    onOver: e => setGap(anchorAt(e, 'data-todo-id')),
    onLeave: () => setGap(null),
    onDrop: e => {
      const id = dragRef.current;
      const anchor = anchorAt(e, 'data-todo-id');
      endDrag();
      if (id && anchor && anchor.id !== id) void moveTaskNear(id, anchor.id, anchor.before);
    },
  });
  const drag = (task: Task): RowDrag => ({
    dragging: dragId === task.id,
    dropEdge: gap && gap.id === task.id && dragId !== task.id ? (gap.before ? 'top' : 'bottom') : null,
    onDragStart: (dragged, e) => { dragRef.current = dragged.id; setDragId(dragged.id); startRowDrag(e, dragged.id); },
    onDragEnd: endDrag,
  });

  if (!cat) return <Empty>{t('todo.board.project.gone')}</Empty>;
  const color = cat.color;

  return (
    <div data-testid="todo-project-view" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button type="button" onClick={onBack} style={smallButton} data-testid="todo-back" aria-label={t('todo.board.back')}>
          <ArrowLeft size={10} />{t('todo.board.view.projects')}
        </button>
        <span aria-hidden style={{ width: 7, height: 7, borderRadius: 2, background: color }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {catLabel(cat, t)}
        </span>
        {triage > 0 && (
          <button type="button" style={smallButton} onClick={() => void acceptAllTriage(cat.key)} title={t('todo.board.triage.keepAllHint')}>
            <Check size={10} />{t('todo.board.triage.keepAll', { count: triage })}
          </button>
        )}
        {done > 0 && (
          <button type="button" style={smallButton} onClick={() => void archiveCompleted(cat.key)} title={t('todo.archiveDone', { count: done })} aria-label={t('todo.archiveDone', { count: done })}>
            <Archive size={10} />{done}
          </button>
        )}
      </div>

      <div ref={setListEl} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {steps.length === 0 && notes.length === 0 && <Empty>{t('todo.empty')}</Empty>}
        {steps.map((step) => {
          const key = step.name ?? '';
          const isFolded = folded[key] ?? (step.open === 0 && step.done > 0);
          const open = step.tasks.filter(x => !x.completed);
          const finished = step.tasks.filter(x => x.completed);
          const doneShown = showDone[key] === true;
          const total = step.open + step.done;
          return (
            <div key={`step-${key}`} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {step.name !== null && (
                <button
                  type="button"
                  data-testid="todo-group-header"
                  aria-expanded={!isFolded}
                  onClick={() => setFolded(f => ({ ...f, [key]: !isFolded }))}
                  style={{ ...sectionTitle, color }}
                >
                  {isFolded ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{step.name}</span>
                  <span aria-hidden style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
                  <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', letterSpacing: 0 }}>{step.done}/{total}</span>
                </button>
              )}
              {!isFolded && open.map(task => <div key={task.id}>{renderTask(task, cat.key, { drag: drag(task) })}</div>)}
              {!isFolded && finished.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowDone(s => ({ ...s, [key]: !doneShown }))}
                    style={{ ...sectionTitle, color: 'var(--text-muted)', paddingTop: 0, textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}
                  >
                    {doneShown ? <ChevronDown size={9} /> : <ChevronRight size={9} />}
                    {t('todo.board.project.doneToggle', { count: finished.length })}
                  </button>
                  {doneShown && finished.map(task => <div key={task.id}>{renderTask(task, cat.key, { drag: drag(task) })}</div>)}
                </>
              )}
            </div>
          );
        })}

        {notes.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <button
              type="button"
              aria-expanded={notesOpen}
              data-testid="todo-notes-toggle"
              onClick={() => setNotesOpen(v => !v)}
              style={{ ...sectionTitle, color: 'var(--text-secondary)' }}
            >
              {notesOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
              <StickyNote size={10} />{t('todo.board.project.notes', { count: notes.length })}
            </button>
            {notesOpen && notes.map(task => <div key={task.id}>{renderTask(task, cat.key, { drag: drag(task) })}</div>)}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Triage and the review of asleep tasks ───────────────────────────────────

function Answers({ task, stale }: { task: Task; stale: boolean }) {
  const { t } = useI18n();
  const b = (key: string, icon: React.ReactNode, label: string, run: () => void, tone?: string) => (
    <button
      key={key}
      type="button"
      data-testid={`todo-answer-${key}`}
      onClick={run}
      style={{ ...smallButton, ...(tone ? { color: tone, borderColor: `color-mix(in srgb, ${tone} 45%, transparent)` } : {}) }}
    >
      {icon}{label}
    </button>
  );
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 0 2px 22px' }}>
      {b('keep', <Check size={10} />, t(stale ? 'todo.board.answer.stillRelevant' : 'todo.board.answer.keep'), () => void keepTask(task.id), 'var(--accent)')}
      {b('today', <Sun size={10} />, t('todo.board.answer.today'), () => void setStatus(task.id, 'doing'))}
      {b('later', <Pause size={10} />, t('todo.board.answer.later'), () => void setStatus(task.id, 'someday'))}
      {stale && b('done', <Check size={10} />, t('todo.board.answer.done'), () => void toggleComplete(task.id, { celebrate: false }))}
      {b('drop', <X size={10} />, t('todo.board.answer.drop'), () => void dropTask(task.id), 'var(--accent-danger)')}
    </div>
  );
}

function ReviewView({ data, now, renderTask, onOpenProject, kind }: TodoBoardProps & { kind: 'triage' | 'stale' }) {
  const { t } = useI18n();
  const cats = categoriesOf(data);
  const groups = useMemo(() => {
    if (kind === 'triage') return triageGroups(data).map(g => ({ tab: g.tab, tasks: g.tasks, by: g.by }));
    return cats
      .map(c => ({
        tab: c.key,
        tasks: listOf(data, c.key)
          .filter(x => staleDays(x, now) !== null)
          .sort((a, b) => (staleDays(b, now) ?? 0) - (staleDays(a, now) ?? 0)),
        by: undefined as string | undefined,
      }))
      .filter(g => g.tasks.length > 0);
  }, [data, now, kind, cats]);

  if (groups.length === 0) {
    return (
      <Empty icon={kind === 'triage' ? <Inbox size={18} style={{ opacity: 0.35 }} /> : <Moon size={18} style={{ opacity: 0.35 }} />}>
        {t(kind === 'triage' ? 'todo.board.triage.empty' : 'todo.board.stale.empty')}
      </Empty>
    );
  }

  const count = groups.reduce((n, g) => n + g.tasks.length, 0);
  return (
    <div data-testid={kind === 'triage' ? 'todo-triage' : 'todo-stale'} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t(kind === 'triage' ? 'todo.board.triage.intro' : 'todo.board.stale.intro', { count })}
      </div>
      {groups.map(g => {
        const cat = cats.find(c => c.key === g.tab);
        const color = cat?.color ?? 'var(--accent)';
        return (
          <div key={g.tab} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ ...sectionTitle, cursor: 'default', color }}>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {cat ? catLabel(cat, t) : g.tab}
              </span>
              <span style={{ color: 'var(--text-muted)', letterSpacing: 0 }}>· {g.tasks.length}{g.by ? ` · ${t('todo.board.byAgent', { name: g.by })}` : ''}</span>
              <span aria-hidden style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
              {kind === 'triage' && (
                <button type="button" style={smallButton} onClick={() => void acceptAllTriage(g.tab)}>
                  <Check size={10} />{t('todo.board.triage.keepAll', { count: g.tasks.length })}
                </button>
              )}
              <button type="button" style={smallButton} onClick={() => onOpenProject(g.tab)}>
                <FolderOpen size={10} />{t('todo.board.open')}
              </button>
            </div>
            {g.tasks.map(task => (
              <div key={task.id} data-testid="todo-review-item">
                {renderTask(task, g.tab, {})}
                <Answers task={task} stale={kind === 'stale'} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ── Search ──────────────────────────────────────────────────────────────────

function SearchView({ data, query, renderTask }: TodoBoardProps) {
  const { t } = useI18n();
  const hits = useMemo(() => searchTasks(data, query), [data, query]);
  if (!query.trim()) return <Empty>{t('todo.board.search.hint')}</Empty>;
  if (hits.length === 0) {
    // A number that names an ARCHIVED task is not « nothing »: it is in the history.
    const num = /^#?\d+$/.test(query.trim()) ? parseTaskNumber(query) : null;
    const archived = num !== null ? (data.archive ?? []).find(a => a.task.num === num) : undefined;
    if (archived) return <Empty>{t('todo.board.search.archived', { num: num as number, task: archived.task.text })}</Empty>;
    return <Empty>{t('todo.board.search.none', { query: query.trim() })}</Empty>;
  }
  return (
    <div data-testid="todo-search-results" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
        {t('todo.board.search.count', { count: hits.length })}
      </div>
      {hits.map(({ tab, task }) => <div key={task.id}>{renderTask(task, tab, { showList: true })}</div>)}
    </div>
  );
}
