// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoOverview — the whole backlog on one screen (doc 170 §10).
 *
 * Asked for with the window in fullscreen: « une vue spéciale, visuel
 * global ». The day's counts across the top, each one a door to the view that
 * lists it; then one tile per project, in the person's order, laid out in as
 * many columns as the window holds (one at 360 px, five or six maximized).
 * The tile grid is also what the PROJECTS view draws (« met des tuiles c
 * mieux avec une sorte d'aperçu », same day): `ProjectTileGrid`.
 * The text grows with the WINDOW (container units, `cqi`), never with the
 * screen: the same view in a 360 px window on a large monitor stays small.
 *
 * A tile shows what a list IS without listing it: its progress, its open work
 * split by status, its steps as pills that fill, and the next two or three
 * things to do, each with a box that ticks it. Everything else is one click
 * away, in the project view. The arithmetic is in `todoOverviewModel`.
 *
 * 🎭 Every number is counted off the file in hand; notes are in none of them.
 */
import { useMemo, useState } from 'react';
import {
  Sun, AlarmClock, PlayCircle, Hourglass, Inbox, Moon, ListTodo, ChevronDown, ChevronRight, FolderOpen, Flag, StickyNote,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { formatElapsed } from '../../../lib/formatElapsed';
import { toggleComplete } from './todoActions';
import { categoriesOf, catLabel, type TabKey, type TodoData } from './todoShared';
import { daysUntilDue } from './todoViews';
import {
  overviewModel, splitWidths, STEPS_PER_TILE,
  type Overview, type OverviewNext, type OverviewTile, type StatusSplit,
} from './todoOverviewModel';

export interface TodoOverviewProps {
  data: TodoData;
  now: number;
  onOpenProject: (key: TabKey) => void;
  onShowToday: () => void;
  onShowTriage: () => void;
  onShowStale: () => void;
}

/** Light glass on whatever the window sits on: the house style for a tile. */
const glass: React.CSSProperties = {
  background: 'color-mix(in srgb, var(--text-primary) 5%, transparent)',
  border: '1px solid var(--border-subtle)',
  backdropFilter: 'blur(16px) saturate(170%)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 10%, transparent)',
  borderRadius: 10,
};

const mono: React.CSSProperties = { fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' };

/** Sizes that follow the overview's own width (see the root's `containerType`). */
const SIZE = {
  kpiValue: 'clamp(20px, 2.2cqi, 34px)',
  kpiLabel: 'clamp(9px, 0.65cqi, 11px)',
  name: 'clamp(12px, 0.95cqi, 15px)',
  text: 'clamp(11px, 0.8cqi, 13px)',
  small: 'clamp(9px, 0.65cqi, 11px)',
} as const;

export default function TodoOverview({ data, now, onOpenProject, onShowToday, onShowTriage, onShowStale }: TodoOverviewProps) {
  const { t } = useI18n();
  const model = useMemo(() => overviewModel(data, now), [data, now]);
  const { counts } = model;

  const kpis: Array<{ id: string; icon: React.ReactNode; label: string; value: number; tone?: string; onClick?: () => void }> = [
    { id: 'today', icon: <Sun size={12} />, label: t('todo.board.view.today'), value: counts.today, onClick: onShowToday },
    {
      id: 'overdue', icon: <AlarmClock size={12} />, label: t('todo.board.overview.kpi.overdue'), value: counts.overdue,
      ...(counts.overdue > 0 ? { tone: 'var(--accent-danger)' } : {}), onClick: onShowToday,
    },
    { id: 'doing', icon: <PlayCircle size={12} />, label: t('todo.board.status.doing'), value: counts.doing, tone: 'var(--accent)', onClick: onShowToday },
    { id: 'waiting', icon: <Hourglass size={12} />, label: t('todo.board.status.waiting'), value: counts.waiting },
    { id: 'triage', icon: <Inbox size={12} />, label: t('todo.board.view.triage'), value: counts.triage, onClick: onShowTriage },
    { id: 'asleep', icon: <Moon size={12} />, label: t('todo.board.overview.kpi.asleep'), value: counts.asleep, onClick: onShowStale },
    { id: 'open', icon: <ListTodo size={12} />, label: t('todo.board.overview.kpi.open'), value: counts.open },
  ];

  return (
    <div data-testid="todo-overview" style={{ display: 'flex', flexDirection: 'column', gap: 10, containerType: 'inline-size' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: 6 }}>
        {kpis.map(k => {
          const body = (
            <>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: SIZE.kpiLabel, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', ...mono }}>
                {k.icon}{k.label}
              </span>
              <span style={{ fontSize: SIZE.kpiValue, fontWeight: 700, lineHeight: 1.1, color: k.tone ?? 'var(--text-primary)', ...mono }}>{k.value}</span>
            </>
          );
          const style: React.CSSProperties = {
            ...glass, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4,
            padding: '8px 10px', textAlign: 'left', font: 'inherit', color: 'var(--text-primary)',
          };
          return k.onClick
            ? <button key={k.id} type="button" data-testid={`todo-overview-kpi-${k.id}`} onClick={k.onClick} style={{ ...style, cursor: 'pointer' }}>{body}</button>
            : <div key={k.id} data-testid={`todo-overview-kpi-${k.id}`} style={style}>{body}</div>;
        })}
      </div>

      <ProjectTileGrid model={model} data={data} now={now} onOpenProject={onOpenProject} tileTestId="todo-overview-tile" />
    </div>
  );
}

const tileGrid: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: 8, alignItems: 'start',
};

/**
 * Every project as a tile, in the person's order, finished ones folded at the
 * end. Drawn by the overview AND by the projects view, so the two never show
 * a project two ways. Its root is the container the tile text sizes from.
 */
export function ProjectTileGrid({ model, data, now, onOpenProject, tileTestId }: {
  model: Overview; data: TodoData; now: number; onOpenProject: (key: TabKey) => void; tileTestId: string;
}) {
  const { t } = useI18n();
  const [showFinished, setShowFinished] = useState(false);
  const cats = categoriesOf(data);
  const tile = (tl: OverviewTile) => {
    const cat = cats.find(c => c.key === tl.key);
    if (!cat) return null;
    return (
      <ProjectTile
        key={tl.key} tile={tl} label={catLabel(cat, t)} color={cat.color} now={now}
        onOpen={() => onOpenProject(tl.key)} testId={tileTestId}
      />
    );
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, containerType: 'inline-size' }}>
      {model.active.length === 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '28px 16px', fontSize: 10, color: 'var(--text-muted)', ...mono }}>
          <FolderOpen size={18} style={{ opacity: 0.35 }} />
          {t('todo.board.projects.none')}
        </div>
      )}
      <div style={tileGrid}>{model.active.map(tile)}</div>
      {model.finished.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setShowFinished(v => !v)}
            aria-expanded={showFinished}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, background: 'transparent', border: 'none', cursor: 'pointer',
              padding: '4px 2px', fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600,
              color: 'var(--text-muted)', ...mono,
            }}
          >
            {showFinished ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
            {t('todo.board.projects.finished', { count: model.finished.length })}
          </button>
          {showFinished && <div style={tileGrid}>{model.finished.map(tile)}</div>}
        </>
      )}
    </div>
  );
}

function ProjectTile({ tile, label, color, now, onOpen, testId }: {
  tile: OverviewTile; label: string; color: string; now: number; onOpen: () => void; testId: string;
}) {
  const { t } = useI18n();
  const { stats, split } = tile;
  const steps = tile.steps.slice(0, STEPS_PER_TILE);
  const moreSteps = tile.steps.length - steps.length;
  const units = { s: t('todo.unitShort.s'), m: t('todo.unitShort.m'), h: t('todo.unitShort.h'), d: t('todo.unitShort.d') };
  // A date in the future is a clock problem, not a fact to print.
  const lastAgo = stats.lastAt !== null && stats.lastAt <= now ? formatElapsed(now - stats.lastAt, units) : null;
  return (
    <div
      data-testid={testId}
      data-todo-project={tile.key}
      style={{ ...glass, borderTop: `3px solid ${color}`, display: 'flex', flexDirection: 'column', gap: 7, padding: '9px 11px' }}
    >
      <button
        type="button"
        onClick={onOpen}
        title={t('todo.board.open')}
        style={{
          display: 'flex', alignItems: 'baseline', gap: 8, width: '100%', padding: 0,
          background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'var(--text-primary)',
        }}
      >
        <span style={{ flex: 1, minWidth: 0, fontSize: SIZE.name, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
        <span style={{ fontSize: SIZE.small, color: 'var(--text-secondary)', ...mono }}>{t('todo.board.project.open', { count: stats.open })}</span>
        {tile.pct !== null && <span style={{ fontSize: SIZE.small, fontWeight: 700, color, ...mono }}>{tile.pct}%</span>}
      </button>

      <SplitBar split={split} color={color} />

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', fontSize: SIZE.small, color: 'var(--text-muted)', ...mono }}>
        {tile.overdue > 0 && <Fact icon={<AlarmClock size={9} />} tone="var(--accent-danger)" title={t('todo.board.overview.kpi.overdue')}>{tile.overdue}</Fact>}
        {split.waiting > 0 && <Fact icon={<Hourglass size={9} />} title={t('todo.board.status.waiting')}>{split.waiting}</Fact>}
        {stats.triage > 0 && <Fact icon={<Inbox size={9} />} tone="var(--accent)" title={t('todo.board.view.triage')}>{stats.triage}</Fact>}
        {stats.stale > 0 && <Fact icon={<Moon size={9} />} title={t('todo.board.overview.kpi.asleep')}>{stats.stale}</Fact>}
        {stats.notes > 0 && <Fact icon={<StickyNote size={9} />} title={t('todo.board.project.notes', { count: stats.notes })}>{stats.notes}</Fact>}
        {lastAgo && <span style={{ marginLeft: 'auto' }}>{t('todo.board.project.last', { ago: lastAgo })}</span>}
      </div>

      {steps.length > 0 && (
        <div data-testid="todo-overview-steps" style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
          {steps.map((s, i) => {
            const total = s.open + s.done;
            const fill = total ? (s.done / total) * 100 : 0;
            return (
              <span
                key={`${i}-${s.name}`}
                title={t('todo.board.overview.step', { name: s.name, done: s.done, total })}
                style={{ flex: 1, minWidth: 8, height: 6, borderRadius: 3, background: 'var(--border-subtle)', overflow: 'hidden' }}
              >
                <span style={{ display: 'block', width: `${fill}%`, height: '100%', background: color }} />
              </span>
            );
          })}
          {moreSteps > 0 && <span style={{ fontSize: 8, color: 'var(--text-muted)', ...mono }}>+{moreSteps}</span>}
        </div>
      )}

      {tile.next.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {tile.next.map(n => <NextRow key={n.task.id} next={n} now={now} color={color} onOpen={onOpen} />)}
        </div>
      )}
      {tile.moreOpen > 0 && (
        <button
          type="button"
          onClick={onOpen}
          style={{ alignSelf: 'flex-start', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', fontSize: 9, color: 'var(--text-muted)', ...mono }}
        >
          {t('todo.board.overview.more', { count: tile.moreOpen })}
        </button>
      )}
    </div>
  );
}

/** The bar: done, in progress, to do, waiting, later — each as wide as its share. */
function SplitBar({ split, color }: { split: StatusSplit; color: string }) {
  const { t } = useI18n();
  const w = splitWidths(split);
  if (!w) return <div style={{ height: 5, borderRadius: 3, background: 'var(--border-subtle)' }} />;
  const parts: Array<{ id: keyof StatusSplit; label: string; bg: string }> = [
    { id: 'done', label: t('todo.board.answer.done'), bg: color },
    // Striped in the list's colour: a solid accent read the same as « done »
    // on a list whose colour IS the accent.
    { id: 'doing', label: t('todo.board.status.doing'), bg: `repeating-linear-gradient(135deg, ${color} 0 4px, color-mix(in srgb, ${color} 45%, transparent) 4px 8px)` },
    { id: 'todo', label: t('todo.board.status.todo'), bg: `color-mix(in srgb, ${color} 38%, transparent)` },
    { id: 'waiting', label: t('todo.board.status.waiting'), bg: 'color-mix(in srgb, var(--text-muted) 55%, transparent)' },
    { id: 'someday', label: t('todo.board.status.someday'), bg: 'color-mix(in srgb, var(--text-muted) 25%, transparent)' },
  ];
  return (
    <div data-testid="todo-overview-bar" style={{ display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', background: 'var(--border-subtle)' }}>
      {parts.map(p => (split[p.id] > 0 ? (
        <span
          key={p.id}
          data-segment={p.id}
          title={t('todo.board.overview.segment', { label: p.label, count: split[p.id] })}
          style={{ width: `${w[p.id]}%`, background: p.bg }}
        />
      ) : null))}
    </div>
  );
}

function Fact({ icon, tone, title, children }: { icon: React.ReactNode; tone?: string; title: string; children: React.ReactNode }) {
  return (
    <span title={title} aria-label={title} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: tone ?? 'inherit' }}>
      {icon}{children}
    </span>
  );
}

function NextRow({ next, now, color, onOpen }: { next: OverviewNext; now: number; color: string; onOpen: () => void }) {
  const { t } = useI18n();
  const { task, reason } = next;
  const days = daysUntilDue(task, now);
  let chip: { text: string; tone: string } | null = null;
  if (reason === 'overdue') chip = { text: t('todo.board.due.late', { count: Math.max(1, -(days ?? 0)) }), tone: 'var(--accent-danger)' };
  else if (reason === 'due') chip = { text: t('todo.board.due.today'), tone: 'var(--accent)' };
  else if (reason === 'doing') chip = { text: t('todo.board.status.doing'), tone: 'var(--accent)' };
  return (
    <div data-testid="todo-overview-next" style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <button
        type="button"
        onClick={e => { void toggleComplete(task.id, { at: { x: e.clientX, y: e.clientY } }); }}
        title={t('todo.board.answer.done')}
        aria-label={t('todo.board.overview.tick', { task: task.text })}
        style={{
          flexShrink: 0, width: 12, height: 12, padding: 0, borderRadius: 3, cursor: 'pointer',
          background: 'transparent', border: `1.5px solid ${color}`,
        }}
      />
      <button
        type="button"
        onClick={onOpen}
        style={{
          flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 5, padding: 0,
          background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'var(--text-primary)',
        }}
      >
        {task.num !== undefined && <span style={{ fontSize: 9, color: 'var(--text-muted)', ...mono }}>#{task.num}</span>}
        {reason === 'high' && <Flag size={9} style={{ color: 'var(--accent-danger)', flexShrink: 0 }} aria-label={t('todo.board.priority.high')} />}
        <span style={{ fontSize: SIZE.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{task.text}</span>
      </button>
      {chip && <span style={{ flexShrink: 0, fontSize: 8, color: chip.tone, ...mono }}>{chip.text}</span>}
    </div>
  );
}
