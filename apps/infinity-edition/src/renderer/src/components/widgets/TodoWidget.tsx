// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoWidget — the backlog, looked at three ways (doc 170).
 *
 * The widget shipped with one tab per list. The first real backlog it held had
 * 21 lists and 129 open tasks — 101 of them steps of plans an agent had filed,
 * the median one untouched for 41 days — and a strip of 21 tabs is not a way
 * to look at that. The screen now asks three questions of the same file:
 *
 *  - TODAY: what to do now (in progress, due, late, important). The default
 *    whenever it holds something.
 *  - PROJECTS: one tile per list with a preview of what comes next, then a
 *    list by its steps.
 *  - TO TRIAGE: what an agent or a voice filed and nobody has looked at.
 *
 * plus an OVERVIEW (every project as a tile, the day's counts on top: the view
 * for a maximized window), a search (a word, or a number: `#42`) and a review
 * of the tasks asleep for 30 days. Everything but Today is the lazy `TodoBoard`: this widget is
 * the one visible at boot, and what it imports statically is in every first
 * paint (bootImportsDrift.test.ts).
 *
 * It does not own the file: `todo_widget.json` is read and written by
 * todoStore, because a pinned task is a card on the CANVAS and its alarm has to
 * ring whether or not this window is open — two surfaces, one truth.
 *
 * 🚨 EVERY NUMBER ON SCREEN IS MEASURED, and notes are in none of them. When
 * there is no workspace there is no file, and the widget says exactly that
 * instead of an empty backlog that looks like a fresh start. When Today is
 * empty it says so WITH the counts (« 0 for today · 129 open in 15 projects »):
 * an empty default view over a full backlog reads as « my tasks are gone ».
 */
import { Suspense, useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import {
  ListTodo, RefreshCw, History, SlidersHorizontal, Flame, Trophy, Flag, Sun, LayoutGrid, Inbox, Search, X, Moon,
  LayoutDashboard,
} from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useFarView } from '../../hooks/useFarView';
import { ensureVisiblePosition, requestWidgetFocus } from '../canvas/canvasPan';
import { requestWidgetMode } from '../../lib/keybindings';
import TodoAddForm from './todo/TodoAddForm';
import TodoTaskRow from './todo/TodoTaskRow';
import TodoFar, { type FarDoor } from './todo/TodoFar';
import {
  farScopeStats, farScopeCounts, farNextTask, resolveFarScope, FAR_ALL, type FarScope,
} from './todo/todoFarModel';
import type { BoardMode, RowDrag } from './todo/TodoBoard';
/**
 * The surfaces that open on a gesture, split out of the boot bundle: the board
 * (projects, triage, review, search), the detail editor, the alarm editor, the
 * list manager, the archive, the quick-add modal and the two menus. Only Today,
 * the rows, the composer and the far view are what boot shows.
 */
const TodoBoard = lazyWithRetry(() => import('./todo/TodoBoard'), { name: 'TodoBoard' });
const TodoTaskDetail = lazyWithRetry(() => import('./todo/TodoTaskDetail'), { name: 'TodoTaskDetail' });
const TodoRowMenu = lazyWithRetry(() => import('./todo/TodoRowMenu'), { name: 'TodoRowMenu' });
const TodoAlarmEditor = lazyWithRetry(() => import('./todo/TodoAlarmEditor'), { name: 'TodoAlarmEditor' });
const TodoListsPanel = lazyWithRetry(() => import('./todo/TodoListsPanel'), { name: 'TodoListsPanel' });
const TodoHistoryPanel = lazyWithRetry(() => import('./todo/TodoHistoryPanel'), { name: 'TodoHistoryPanel' });
const TodoQuickAdd = lazyWithRetry(() => import('./todo/TodoQuickAdd'), { name: 'TodoQuickAdd' });
// Lazy like the other panels a GESTURE opens: the To-do is the only eager
// widget, so anything it imports statically lands in the first paint
// (bootImportsDrift.test.ts).
const TodoListMenu = lazyWithRetry(() => import('./todo/TodoListMenu'), { name: 'TodoListMenu' });
// The assistance rules' card (doc 221) renders nothing while both rules are off: it loads after the first paint.
const TodoAssistCard = lazyWithRetry(() => import('./todo/TodoAssistCard'), { name: 'TodoAssistCard' });
import { useTodoStore } from './todo/todoStore';
import { useNowTick, useRingingIds } from './todo/useTodoAlarms';
import { usePinOffers, writePinOnDone, type PinOnDone } from './todo/todoPinOffer';
import { useMirrorEnabled } from './todo/todoVaultSync';
import { msUntilRing, formatDelay } from './todo/todoAlarm';
import { OPEN_TODO_EVENT, consumeTodoDeepLink, todoLinkFromEvent } from '../../lib/plannerDeepLink';
import {
  addTask, deleteTask, toggleComplete, moveTask, reorderTask,
  duplicateTask, setPin, setAlarm, pinTask, dropTask, setNote,
  archiveTask, restoreArchived, deleteArchived, clearArchive,
  addCategory, editCategory, deleteCategory, reorderCategory, moveCategoryNear,
  unpinCompleted, countCompletedPins,
} from './todo/todoActions';
import {
  currentStreak, emptyStats, allTasks, categoriesOf, listOf, catLabel, isNote, isOpenTask, staleDays,
  type Task, type TabKey, type TaskAlarm,
} from './todo/todoShared';
import { todayPick, triageCount, TODAY_VISIBLE } from './todo/todoViews';

type TodoWidgetProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

/** What the body shows. `lists` and `history` are the two management panels. */
type View = 'today' | BoardMode | 'lists' | 'history';

export default function TodoWidget(props: TodoWidgetProps) {
  const { t } = useI18n();
  const { data, status, error, save, reload } = useTodoStore();
  const { pref: pinOnDone } = usePinOffers();
  const [vaultMirror, setVaultMirror] = useMirrorEnabled();
  const [view, setView] = useState<View>('today');
  /** The project open (or last open): what the composer writes into. */
  const [projectKey, setProjectKey] = useState<TabKey | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  /** The view to go back to when a search is cleared. */
  const beforeSearch = useRef<View>('today');
  /** The first view is chosen ONCE, when the file has been read. */
  const decided = useRef(false);
  const [todayAll, setTodayAll] = useState(false);

  const openProject = useCallback((key: TabKey) => {
    setProjectKey(key);
    setView('project');
  }, []);

  /**
   * "Open the backlog" from an arrival card lands on the LIST the agent wrote
   * into, not on whichever view happened to be open.
   *
   * Field report, Tony, 2026-09-11: « open backlog fonctionne mais n'affiche
   * pas où se trouve la task ». The card had named the list all along — the
   * destination simply never travelled with the request.
   *
   * 🚨 Both halves, and neither is enough alone: the window is often CLOSED
   * when the card is clicked, so the destination is read on mount; and just as
   * often already open, so the event has to be heard while mounted.
   *
   * 🎭 It CONSUMES rather than peeks: a destination read twice is a view that
   * moves under someone who came back for another reason.
   */
  useEffect(() => {
    const jump = (e?: Event) => {
      const link = (e ? todoLinkFromEvent(e) : null) ?? consumeTodoDeepLink();
      if (e) consumeTodoDeepLink();
      if (link?.listKey) {
        decided.current = true;
        openProject(link.listKey as TabKey);
      } else if (link?.view) {
        decided.current = true;
        setView(link.view);
      }
    };
    jump();
    window.addEventListener(OPEN_TODO_EVENT, jump);
    return () => window.removeEventListener(OPEN_TODO_EVENT, jump);
  }, [openProject]);

  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskDescription, setNewTaskDescription] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [showDetailsForm, setShowDetailsForm] = useState(false);
  // Collapsed, not expanded: a task WITH a description opens showing it, and
  // only an explicit collapse hides it.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // The quick-add dialog of the distance view. It is a portal over the app, so
  // it lives here rather than inside TodoFar, which stays a pure layout.
  const [quickAdd, setQuickAdd] = useState(false);
  // What the distance view counts: every list by default, or one list chosen
  // from out there. Separate from the view open up close.
  const [farScope, setFarScope] = useState<FarScope>(FAR_ALL);
  const [farTasksOpen, setFarTasksOpen] = useState(false);

  // Choosing a list from across the board is choosing it, full stop: coming
  // back up close lands on THAT project (field 2026-09-02: « ça ne la
  // sélectionne pas quand on zoom »). "All" leaves the near view alone.
  const handleFarScope = useCallback(function handleFarScopeImpl(scope: FarScope) {
    setFarScope(scope);
    if (scope !== FAR_ALL) { decided.current = true; openProject(scope); }
  }, [openProject]);

  /** The task whose detail editor is open in place of its row. */
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  // The two overlays, each holding the task they were opened on.
  const [alarmFor, setAlarmFor] = useState<
    { task: Task; anchor: { x: number; y: number }; trigger: HTMLElement } | null
  >(null);
  const [menuFor, setMenuFor] = useState<{ task: Task; at: { x: number; y: number } } | null>(null);
  const [listMenuOpen, setListMenuOpen] = useState(false);
  const listMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  // 🚨 A choice about "when a task is done" is read as being about the board
  // in front of the person, not only about the next tick (doc 96 §11).
  const handlePinOnDone = useCallback(function handlePinOnDoneImpl(value: PinOnDone) {
    writePinOnDone(value);
    if (value === 'always') void unpinCompleted();
  }, []);

  // The row countdowns need a second hand; the alarm ENGINE runs on the canvas,
  // never here — a reminder that only fires while its window is open is a label.
  const ringingIds = useRingingIds();
  const far = useFarView(props.id);
  // Coming back up close closes the quick-add rather than parking it.
  useEffect(function closeQuickAddWhenNear() { if (!far) { setQuickAdd(false); setFarTasksOpen(false); } }, [far]);

  const cats = categoriesOf(data);
  const everyTask = useMemo(() => allTasks(data), [data]);
  const archive = data.archive ?? [];
  // Only run a second hand when there is something to count.
  const anyAlarm = everyTask.some(({ task }) => task.alarm?.enabled);
  // A second hand only when something counts down; otherwise one tick a
  // minute, because Today, « due », « late » and « asleep » are all read off
  // `now`, and the To-do is the window that stays mounted past midnight.
  const now = useNowTick(true, anyAlarm || ringingIds.length > 0 ? 1000 : 60_000);
  const stats = data.stats ?? emptyStats();
  const streak = currentStreak(stats, now);

  // A project can be removed while it is on screen (from the manager): the
  // composer then writes into a list that exists.
  const activeKey = projectKey && cats.some(c => c.key === projectKey) ? projectKey : (cats[0]?.key ?? 'wip');
  const activeCat = cats.find(c => c.key === activeKey) ?? null;
  const activeLabel = activeCat ? catLabel(activeCat, t) : '';
  const labelOf = useCallback(function labelOfImpl(key: TabKey): string | null {
    const cat = cats.find(c => c.key === key);
    return cat ? catLabel(cat, t) : null;
  }, [cats, t]);

  const today = useMemo(() => todayPick(data, now), [data, now]);
  const toTriage = useMemo(() => triageCount(data), [data]);
  const openTotal = useMemo(() => everyTask.filter(({ task }) => isOpenTask(task)).length, [everyTask]);
  const asleep = useMemo(() => everyTask.filter(({ task }) => staleDays(task, now) !== null).length, [everyTask, now]);
  const openProjects = useMemo(
    () => cats.filter(c => listOf(data, c.key).some(isOpenTask)).length,
    [cats, data],
  );

  // The first view, once the file is read: Today when it holds something,
  // else the projects — never an empty default over a full backlog.
  useEffect(function pickFirstView() {
    if (status !== 'ready' || decided.current) return;
    decided.current = true;
    setView(today.length > 0 ? 'today' : 'projects');
  }, [status, today.length]);

  const counts = useMemo(function countsImpl() {
    const out: Record<string, number> = {};
    for (const cat of cats) out[cat.key] = listOf(data, cat.key).length;
    return out;
  }, [cats, data]);

  // What the window says from across the board. `open` is null while the file
  // is unread — a zero painted over an unread backlog reads as "nothing left".
  const farModel = useMemo(function farModelImpl() {
    const soonest = everyTask.reduce<number | null>((best, { task }) => {
      const left = msUntilRing(task.alarm, now);
      if (left === null || task.completed) return best;
      return best === null || left < best ? left : best;
    }, null);
    const firstRinging = everyTask.find(({ task }) => ringingIds.includes(task.id));
    const scope = resolveFarScope(farScope, cats.map(c => c.key));
    // The archive too: the gauge counts what the overview tiles count (doc 170 §10).
    const scoped = status === 'ready' ? farScopeStats(everyTask, scope, data.archive ?? []) : null;
    const colorOf = (key: TabKey) => cats.find(c => c.key === key)?.color ?? 'var(--accent)';
    const next = status === 'ready' ? farNextTask(everyTask, scope, now) : null;
    return {
      scope,
      // Null while unread: the readings and the next card are then absent, never zeros.
      counts: status === 'ready' ? farScopeCounts(everyTask, scope, now) : null,
      next: next ? {
        id: next.task.id, text: next.task.text, color: colorOf(next.tab),
        ...(next.task.num !== undefined ? { num: next.task.num } : {}),
      } : null,
      nextTab: next?.tab ?? null,
      open: scoped ? scoped.open : null,
      // Projects the overview keeps active: not finished = work left, or nothing
      // done yet (`isFinishedProject`, doc 170 §10), so the far number and the
      // board header agree. Counted here: the overview model is not in the boot graph.
      projects: status === 'ready'
        ? cats.filter(c => {
          const s = farScopeStats(everyTask, c.key, data.archive ?? []);
          return !(s.open === 0 && s.done > 0);
        }).length
        : null,
      pct: scoped ? scoped.pct : null,
      tasks: scoped
        ? everyTask
          .filter(({ tab, task }) => isOpenTask(task) && (scope === FAR_ALL || tab === scope))
          .map(({ tab, task }) => ({
            id: task.id, text: task.text, color: colorOf(tab),
            ...(task.group ? { group: task.group } : {}),
          }))
        : [],
      options: cats.map(c => ({
        key: c.key,
        label: catLabel(c, t),
        color: c.color,
        open: status === 'ready' ? farScopeStats(everyTask, c.key).open : null,
      })),
      pinned: everyTask.filter(({ task }) => task.pin).length,
      ringingText: firstRinging?.task.text ?? null,
      ringingCount: ringingIds.length,
      nextIn: soonest === null ? null : formatDelay(Math.max(0, soonest), {
        d: t('todo.unitShort.d'), h: t('todo.unitShort.h'),
        m: t('todo.unitShort.m'), s: t('todo.unitShort.s'),
      }),
    };
  }, [everyTask, cats, farScope, status, ringingIds, now, t, data.archive]);

  const handleAddTask = useCallback(async function handleAddTaskImpl(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!newTaskText.trim()) return;
    // A task written in Today is for today: it is filed « in progress » so it
    // stays on the screen it was typed into.
    const ok = await addTask(activeKey, {
      text: newTaskText,
      description: newTaskDescription,
      color: selectedColor,
      ...(view === 'today' ? { status: 'doing' as const } : {}),
    });
    if (!ok) return;
    setNewTaskText('');
    setNewTaskDescription('');
    setSelectedColor('');
    setShowDetailsForm(false);
  }, [activeKey, newTaskText, newTaskDescription, selectedColor, view]);

  // From the distance view. The list the task went to becomes the open
  // project, and a far view narrowed to one list follows it.
  const handleQuickAdd = useCallback(async function handleQuickAddImpl(key: TabKey, text: string): Promise<boolean> {
    const ok = await addTask(key, { text, description: '', color: '' });
    if (ok) {
      setProjectKey(key);
      setView(v => (v === 'today' ? v : 'project'));
      setFarScope(prev => (prev === FAR_ALL ? prev : key));
    }
    return ok;
  }, []);

  const handleTogglePin = useCallback(function handleTogglePinImpl(taskId: string) {
    const found = everyTask.find(x => x.task.id === taskId);
    if (!found) return;
    if (found.task.pin) { void setPin(taskId, null); return; }
    // The landing spot is computed against the CURRENT view.
    void pinTask(taskId, ensureVisiblePosition);
  }, [everyTask]);

  const handleAlarmChange = useCallback(function handleAlarmChangeImpl(alarm: TaskAlarm | null) {
    const id = alarmFor?.task.id;
    if (!id) return;
    void setAlarm(id, alarm);
    // Read the pin from the STORE, not from the snapshot the overlay opened on.
    const live = everyTask.find(x => x.task.id === id)?.task;
    // A task being reminded about is a task worth seeing: the first alarm pins it.
    if (alarm && live && !live.pin) void pinTask(id, ensureVisiblePosition);
  }, [alarmFor, everyTask]);

  // Overlays hold a task captured at open time; re-resolve it from the store.
  const liveAlarmTask = alarmFor ? everyTask.find(x => x.task.id === alarmFor.task.id)?.task ?? null : null;
  const liveMenu = menuFor ? everyTask.find(x => x.task.id === menuFor.task.id) ?? null : null;
  const menuList = liveMenu ? listOf(data, liveMenu.tab) : [];
  const menuIndex = liveMenu ? menuList.findIndex(x => x.id === liveMenu.task.id) : -1;

  const renderTask = useCallback(function renderTaskImpl(task: Task, tab: TabKey, opts: { showList?: boolean; drag?: RowDrag } = {}) {
    if (editingTaskId === task.id) {
      const steps = [...new Set(listOf(data, tab).map(x => x.group).filter((g): g is string => !!g))];
      return (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="TodoTaskDetail" surface="todo:TodoTaskDetail">
            <TodoTaskDetail task={task} steps={steps} onClose={() => setEditingTaskId(null)} />
          </ErrorBoundary>
        </Suspense>
      );
    }
    const cat = opts.showList ? cats.find(c => c.key === tab) : undefined;
    return (
      <TodoTaskRow
        task={task}
        isExpanded={!!task.description && !collapsed[task.id]}
        ringing={ringingIds.includes(task.id)}
        now={now}
        {...(cat ? { list: { label: catLabel(cat, t), color: cat.color } } : {})}
        {...(opts.drag ?? {})}
        onToggleComplete={(id, at) => { void toggleComplete(id, { at }); }}
        onStartEdit={(x) => setEditingTaskId(x.id)}
        onToggleExpand={id => setCollapsed(prev => ({ ...prev, [id]: !prev[id] }))}
        onTogglePin={handleTogglePin}
        onOpenAlarm={(x, anchor, trigger) => setAlarmFor({ task: x, anchor, trigger })}
        onContextMenu={(x, at) => setMenuFor({ task: x, at })}
      />
    );
  }, [editingTaskId, data, cats, collapsed, ringingIds, now, t, handleTogglePin]);

  const go = (next: View) => {
    setView(next);
    setEditingTaskId(null);
    if (searching) { setSearching(false); setQuery(''); }
  };

  // From across the board. Each door sets the near view FIRST and marks the
  // first view decided (the read must not flip it back), then brings the
  // camera — a gesture the person made, so the trip is wanted (doc 59 §6.7).
  const farDoor = (door: FarDoor) => {
    decided.current = true;
    go(door);
    requestWidgetFocus(props.id);
  };
  const farOpenNext = () => {
    if (!farModel.nextTab) return;
    decided.current = true;
    setEditingTaskId(null);
    openProject(farModel.nextTab);
    requestWidgetFocus(props.id);
  };
  const farOverview = () => {
    decided.current = true;
    go('overview');
    requestWidgetMode(props.id, 'max');
  };

  const onQuery = (q: string) => {
    setQuery(q);
    if (q.trim()) {
      setView(v => {
        if (v !== 'search') beforeSearch.current = v;
        return 'search';
      });
    } else {
      setView(v => (v === 'search' ? beforeSearch.current : v));
    }
  };

  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    setView(v => (v === 'search' ? beforeSearch.current : v));
  };

  const body = (() => {
    if (status === 'loading' || status === 'idle') {
      return <Centered>{t('todo.loading').toUpperCase()}</Centered>;
    }
    if (status === 'noVault') {
      return <Centered icon={<ListTodo size={20} style={{ opacity: 0.3 }} />}>{t('todo.noVault')}</Centered>;
    }
    if (status === 'error') {
      return (
        <Centered tone="var(--accent-danger)">
          {t('todo.loadError')}
          {error ? <div style={{ marginTop: 6, color: 'var(--text-muted)' }}>{error}</div> : null}
        </Centered>
      );
    }
    if (view === 'today') {
      if (today.length === 0) {
        return (
          <div data-testid="todo-today-empty" style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '24px 12px', textAlign: 'center',
            fontSize: 10, lineHeight: 1.5, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
          }}>
            <Sun size={20} style={{ opacity: 0.3 }} />
            <div style={{ color: 'var(--text-secondary)' }}>{t('todo.board.today.empty')}</div>
            <div>{t('todo.board.today.emptyCounts', { open: openTotal, projects: openProjects })}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" style={pill} onClick={() => go('projects')}>
                <LayoutGrid size={10} />{t('todo.board.view.projects')}
              </button>
              {asleep > 0 && (
                <button type="button" style={pill} onClick={() => go('stale')}>
                  <Moon size={10} />{t('todo.board.projects.review', { count: asleep })}
                </button>
              )}
            </div>
            <div style={{ maxWidth: 260 }}>{t('todo.board.today.hint')}</div>
          </div>
        );
      }
      const shown = todayAll ? today : today.slice(0, TODAY_VISIBLE);
      return (
        <div data-testid="todo-today" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {shown.map(({ tab, task }) => <div key={task.id}>{renderTask(task, tab, { showList: true })}</div>)}
          {today.length > TODAY_VISIBLE && (
            <button type="button" style={{ ...pill, alignSelf: 'center' }} onClick={() => setTodayAll(v => !v)}>
              {todayAll ? t('todo.board.today.less') : t('todo.board.today.more', { count: today.length - TODAY_VISIBLE })}
            </button>
          )}
        </div>
      );
    }
    // Drawn by their own panels below; returning here narrows `view` to a board mode.
    if (view === 'lists' || view === 'history') return null;
    return (
      <Suspense fallback={<Centered>{t('todo.loading').toUpperCase()}</Centered>}>
        <ErrorBoundary fallbackLabel="TodoBoard" surface="todo:TodoBoard">
          <TodoBoard
            mode={view}
            data={data}
            now={now}
            projectKey={activeKey}
            query={query}
            renderTask={renderTask}
            onOpenProject={(key) => { setEditingTaskId(null); openProject(key); }}
            onBack={() => go('projects')}
            onShowStale={() => go('stale')}
            onManageLists={() => go('lists')}
            onShowToday={() => go('today')}
            onShowTriage={() => go('triage')}
          />
        </ErrorBoundary>
      </Suspense>
    );
  })();

  const tabButton = (key: View, icon: React.ReactNode, label: string, count?: number) => {
    const on = view === key || (key === 'projects' && view === 'project');
    return (
      <button
        type="button"
        data-testid={`todo-view-${key}`}
        aria-pressed={on}
        onClick={() => go(key)}
        style={{
          display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0,
          background: 'transparent', border: 'none',
          borderBottom: `2px solid ${on ? 'var(--accent)' : 'transparent'}`,
          color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
          fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.04em',
          fontWeight: on ? 700 : 500, padding: '8px 8px', cursor: 'pointer',
          textTransform: 'uppercase', whiteSpace: 'nowrap',
        }}
      >
        {icon}{label}
        {count !== undefined && count > 0 && (
          <span style={{
            fontSize: 8, padding: '0 4px', borderRadius: 6, fontVariantNumeric: 'tabular-nums',
            background: key === 'triage' ? 'color-mix(in srgb, var(--accent) 22%, transparent)' : 'color-mix(in srgb, var(--text-primary) 8%, transparent)',
            color: key === 'triage' ? 'var(--accent)' : 'var(--text-secondary)',
          }}>{count}</span>
        )}
      </button>
    );
  };

  const showComposer = status === 'ready' && (view === 'today' || view === 'project');

  return (
    <WidgetShell
      {...props}
      icon="📋"
      title={t('todo.title').toUpperCase()}
      initW={360}
      initH={480}
      minW={290}
      minH={320}
      // Fullscreen is where the overview reads best: every project at once.
      canMaximize
      canResize={true}
      // Its rows are eleven pixels tall: at 40% zoom, ten of them fit in the
      // window and each is three screen pixels. The view below says what it is.
      hasFarView
    >
      {far ? (
        <TodoFar
          scope={farModel.scope}
          options={farModel.options}
          onScope={handleFarScope}
          open={farModel.open}
          projects={farModel.projects}
          pct={farModel.pct}
          tasks={farModel.tasks}
          tasksOpen={farTasksOpen}
          onToggleTasks={() => setFarTasksOpen(v => !v)}
          onToggleTask={(id, at) => { void toggleComplete(id, at ? { at } : {}); }}
          counts={farModel.counts}
          onDoor={farDoor}
          next={farModel.next}
          onOpenNext={farOpenNext}
          onOverview={farOverview}
          pinned={farModel.pinned}
          ringingText={farModel.ringingText}
          ringingCount={farModel.ringingCount}
          nextIn={farModel.nextIn}
          // Only once the file has been read: a mutation before the first read
          // writes nothing (todoStore), so a button here would press into a void.
          canAdd={status === 'ready'}
          onAdd={() => setQuickAdd(true)}
          t={t}
        />
      ) : (
      <div style={{
        display: 'flex', flexDirection: 'column', width: '100%', height: '100%',
        background: 'transparent', boxSizing: 'border-box', overflow: 'hidden', color: 'var(--text-primary)',
      }}>
        <style dangerouslySetInnerHTML={{ __html: `
          .spin { animation: spin 1.2s linear infinite; }
          @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
          .fade-in { animation: fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
          @keyframes fadeIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
          .todo-views::-webkit-scrollbar { height: 0; }
        ` }} />

        {/* The three views, the search, and the management controls. */}
        <div data-testid="todo-board-header" style={{
          display: 'flex', alignItems: 'center', gap: 4,
          borderBottom: '1px solid var(--border-subtle)', background: 'rgba(0, 0, 0, 0.15)', padding: '2px 6px 0',
        }}>
          <div className="todo-views" style={{ flex: 1, minWidth: 0, display: 'flex', gap: 2, overflowX: 'auto', scrollbarWidth: 'none' }}>
            {tabButton('today', <Sun size={11} />, t('todo.board.view.today'), status === 'ready' ? today.length : undefined)}
            {tabButton('projects', <LayoutGrid size={11} />, t('todo.board.view.projects'))}
            {tabButton('triage', <Inbox size={11} />, t('todo.board.view.triage'), status === 'ready' ? toTriage : undefined)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {/* The overview is an icon beside the tools, not a 4th tab: at the
                window's default 360 px a 4th tab is cut off by the strip. */}
            <button
              type="button"
              onClick={() => go(view === 'overview' ? 'projects' : 'overview')}
              title={t('todo.board.view.overview')} aria-label={t('todo.board.view.overview')} aria-pressed={view === 'overview'}
              data-testid="todo-view-overview"
              style={{ ...headerIcon, color: view === 'overview' ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              <LayoutDashboard size={11} />
            </button>
            <button
              type="button" onClick={() => (searching ? closeSearch() : setSearching(true))}
              title={t('todo.board.search.open')} aria-label={t('todo.board.search.open')} aria-pressed={searching}
              data-testid="todo-search-toggle" style={{ ...headerIcon, color: searching ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              <Search size={11} />
            </button>
            {/* Every list, at once: the door to a project from anywhere.
                🚨 RENDERED ONLY ONCE THE FILE IS READ, never greyed out. */}
            {status === 'ready' && (
              <button
                ref={listMenuBtnRef}
                onClick={() => setListMenuOpen(o => !o)}
                title={t('todo.lists.showAll')}
                aria-label={t('todo.lists.showAll')}
                aria-haspopup="menu"
                aria-expanded={listMenuOpen}
                style={{ ...headerIcon, color: listMenuOpen ? 'var(--text-primary)' : 'var(--text-muted)', gap: 3, fontSize: 9, fontFamily: 'var(--font-mono)' }}
              >
                <LayoutGrid size={10} />{cats.length}
              </button>
            )}
            <button
              onClick={() => go(view === 'lists' ? 'projects' : 'lists')}
              title={t('todo.lists.manage')} aria-label={t('todo.lists.manage')} aria-pressed={view === 'lists'}
              style={{ ...headerIcon, color: view === 'lists' ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              <SlidersHorizontal size={11} />
            </button>
            <button
              onClick={() => go(view === 'history' ? 'projects' : 'history')}
              title={t('todo.history.open', { count: archive.length })}
              aria-label={t('todo.history.open', { count: archive.length })}
              aria-pressed={view === 'history'}
              style={{ ...headerIcon, color: view === 'history' ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              <History size={11} />
            </button>
            <button
              onClick={() => { void reload(); }}
              title={t('todo.reload')} aria-label={t('todo.reload')}
              style={headerIcon}
            >
              <RefreshCw size={11} className={status === 'loading' ? 'spin' : ''} />
            </button>
            {save && (
              <span style={{
                fontSize: '8px', fontFamily: 'var(--font-mono)',
                color: save === 'saved' ? 'var(--accent)' : save === 'error' ? 'var(--accent-danger)' : 'var(--text-muted)',
              }}>
                {save === 'saved' ? t('todo.saved').toUpperCase() : save === 'error' ? t('todo.error').toUpperCase() : t('todo.saving').toUpperCase()}
              </span>
            )}
          </div>
        </div>

        {searching && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
            <Search size={11} style={{ color: 'var(--text-muted)' }} />
            <input
              autoFocus
              value={query}
              onChange={e => onQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); closeSearch(); } }}
              placeholder={t('todo.board.search.placeholder')}
              aria-label={t('todo.board.search.placeholder')}
              data-testid="todo-search"
              style={{
                flex: 1, background: 'transparent', border: 'none', outline: 'none',
                color: 'var(--text-primary)', fontSize: 11,
              }}
            />
            <button type="button" onClick={closeSearch} style={headerIcon} aria-label={t('todo.board.search.close')}><X size={11} /></button>
          </div>
        )}

        {/* The tally: only once the file is read, and only what is true. */}
        {status === 'ready' && view === 'today' && (streak > 0 || stats.completed > 0 || (stats.cleared ?? 0) > 0) && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '4px 12px',
            borderBottom: '1px solid var(--border-subtle)', background: 'rgba(0, 0, 0, 0.1)',
            fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums',
          }}>
            {streak > 0 && (
              <span title={t('todo.streakHint')} style={{ display: 'flex', alignItems: 'center', gap: 3, color: 'var(--accent-warning-text, #e5c07b)' }}>
                <Flame size={10} />{streak}
              </span>
            )}
            {stats.completed > 0 && (
              <span title={t('todo.totalHint')} style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                <Trophy size={10} />{stats.completed}
              </span>
            )}
            {(stats.cleared ?? 0) > 0 && (
              <span title={t('todo.clearedHint')} data-testid="todo-cleared" style={{ display: 'flex', alignItems: 'center', gap: 3, color: 'var(--accent)' }}>
                <Flag size={10} />{stats.cleared}
              </span>
            )}
          </div>
        )}

        {/* The assistance rules (doc 221): renders nothing while both are off. */}
        {status === 'ready' && view !== 'lists' && view !== 'history' && (
          <ErrorBoundary fallbackLabel="TodoAssistCard" surface="todo:TodoAssistCard">
            <Suspense fallback={null}>
              <TodoAssistCard data={data} now={now} t={t} onDone={id => { void toggleComplete(id, {}); }} />
            </Suspense>
          </ErrorBoundary>
        )}

        {view === 'lists' ? (
          <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="TodoListsPanel" surface="todo:TodoListsPanel">
          <TodoListsPanel
            categories={cats}
            counts={counts}
            pinOnDone={pinOnDone}
            onSetPinOnDone={handlePinOnDone}
            vaultMirror={vaultMirror}
            onSetVaultMirror={setVaultMirror}
            doneOnBoard={countCompletedPins(data)}
            onUnpinCompleted={() => { void unpinCompleted(); }}
            onAdd={(label, color) => { void addCategory(label, color); }}
            onEdit={(key, fields) => { void editCategory(key, fields); }}
            onDelete={deleteCategory}
            onReorder={(key, dir) => { void reorderCategory(key, dir); }}
            onMoveNear={(key, anchor, before) => { void moveCategoryNear(key, anchor, before); }}
            onClose={() => go('projects')}
            t={t}
          />
          </ErrorBoundary>
          </Suspense>
        ) : view === 'history' ? (
          <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="TodoHistoryPanel" surface="todo:TodoHistoryPanel">
          <TodoHistoryPanel
            entries={archive}
            listLabel={labelOf}
            fallbackLabel={cats[0] ? catLabel(cats[0], t) : ''}
            onRestore={id => { void restoreArchived(id); }}
            onDelete={id => { void deleteArchived(id); }}
            onClear={() => { void clearArchive(); }}
            onClose={() => go('projects')}
            t={t}
          />
          </ErrorBoundary>
          </Suspense>
        ) : (
          <>
            <div style={{ flex: 1, overflowY: 'auto', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {body}
            </div>
            {showComposer && (
              <TodoAddForm
                onSubmit={handleAddTask}
                newTaskText={newTaskText}
                setNewTaskText={setNewTaskText}
                newTaskDescription={newTaskDescription}
                setNewTaskDescription={setNewTaskDescription}
                selectedColor={selectedColor}
                setSelectedColor={setSelectedColor}
                showDetailsForm={showDetailsForm}
                setShowDetailsForm={setShowDetailsForm}
                activeTabLabel={view === 'today' ? t('todo.board.today.composerList', { list: activeLabel }) : activeLabel}
              />
            )}
          </>
        )}
      </div>
      )}

      {alarmFor && liveAlarmTask && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="TodoAlarmEditor" surface="todo:TodoAlarmEditor">
          <TodoAlarmEditor
            task={liveAlarmTask}
            anchor={alarmFor.anchor}
            trigger={alarmFor.trigger}
            onChange={handleAlarmChange}
            onClose={() => setAlarmFor(null)}
          />
          </ErrorBoundary>
        </Suspense>
      )}

      {menuFor && liveMenu && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="TodoRowMenu" surface="todo:TodoRowMenu">
          <TodoRowMenu
            task={liveMenu.task}
            moveTargets={cats.filter(c => c.key !== liveMenu.tab).map(c => ({ key: c.key, label: catLabel(c, t) }))}
            x={menuFor.at.x}
            y={menuFor.at.y}
            canMoveUp={menuIndex > 0}
            canMoveDown={menuIndex >= 0 && menuIndex < menuList.length - 1}
            onTogglePin={() => handleTogglePin(liveMenu.task.id)}
            onReorder={dir => { void reorderTask(liveMenu.task.id, dir); }}
            onMoveTo={to => { void moveTask(liveMenu.task.id, to); }}
            onDuplicate={() => { void duplicateTask(liveMenu.task.id); }}
            onArchive={() => { void archiveTask(liveMenu.task.id); }}
            onDrop={() => { void dropTask(liveMenu.task.id); }}
            onToggleNote={() => { void setNote(liveMenu.task.id, !isNote(liveMenu.task)); }}
            onDelete={() => { void deleteTask(liveMenu.task.id); }}
            onClose={() => setMenuFor(null)}
          />
          </ErrorBoundary>
        </Suspense>
      )}

      {/* Portalled over the app: it reads at screen size however far the board is. */}
      {quickAdd && far && status === 'ready' && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="TodoQuickAdd" surface="todo:TodoQuickAdd">
          <TodoQuickAdd
            lists={cats.map(c => ({ cat: c, label: catLabel(c, t) }))}
            initialKey={farModel.scope === FAR_ALL ? activeKey : farModel.scope}
            onAdd={handleQuickAdd}
            onClose={() => setQuickAdd(false)}
            t={t}
          />
          </ErrorBoundary>
        </Suspense>
      )}

      {/* Every list at once, anchored under its button and portalled out of the
          plane. 🚨 Only while the file is READ. */}
      {listMenuOpen && status === 'ready' && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="TodoListMenu" surface="todo:TodoListMenu">
          <TodoListMenu
            lists={cats.map(c => ({
              key: c.key,
              label: catLabel(c, t),
              color: c.color,
              // Counted here off the same data the board draws, never guessed.
              open: listOf(data, c.key).filter(isOpenTask).length,
            }))}
            activeKey={view === 'project' ? activeKey : ''}
            anchorRef={listMenuBtnRef}
            onPick={(key) => { setEditingTaskId(null); openProject(key); }}
            onClose={() => setListMenuOpen(false)}
            t={t}
          />
          </ErrorBoundary>
        </Suspense>
      )}
    </WidgetShell>
  );
}

const headerIcon: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'transparent', border: 'none', cursor: 'pointer', padding: '4px', color: 'var(--text-muted)',
};

const pill: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4,
  background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: 5,
  color: 'var(--text-secondary)', cursor: 'pointer', padding: '3px 8px',
  fontSize: 9, fontFamily: 'var(--font-mono)',
};

/** The non-list states share one frame — loading, no workspace, error. */
function Centered({ children, icon, tone }: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  tone?: string;
}) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      height: '100%', textAlign: 'center', padding: '0 16px', fontSize: '10px', lineHeight: 1.5,
      fontFamily: 'var(--font-mono)', color: tone ?? 'var(--text-muted)', gap: '6px',
    }}>
      {icon}
      <div>{children}</div>
    </div>
  );
}
