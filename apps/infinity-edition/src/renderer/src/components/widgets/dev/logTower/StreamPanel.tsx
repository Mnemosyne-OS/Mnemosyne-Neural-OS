// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StreamPanel — the journal itself, line by line, each line under the icon of
 * whoever wrote it.
 *
 * One stream, or one column per app (the lanes): the same lines, dealt out by
 * source, so two apps that talk at once can be read side by side.
 *
 * Nothing here animates. Plain lines arrive about once a second all day; a
 * stream that moved for each of them would be moving for nothing.
 *
 * @module components/widgets/dev/logTower/StreamPanel
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall, ArrowDownToLine, Check, Columns3, Copy, FolderOpen, List, OctagonAlert, Trash2, TriangleAlert,
} from 'lucide-react';
import type { IconPackId } from '../../../../theme/iconPacks';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { journalLine, type SourceStat, type TowerEntry } from '../../../../lib/logTower/towerState';
import type { TowerFont } from '../../../../lib/logTower/towerView';
import SourceIcon from './SourceIcon';
import { useCopyFeedback } from './useCopyFeedback';
import {
  clockOf, type FaceLookup, type LevelFilter, type NamedFace, type TowerSession, type Translate,
} from './towerTypes';

/**
 * Rows drawn while FOLLOWING the tail. Reading the end of a stream does not
 * need two thousand rows under it; turning follow off draws them all.
 */
const TAIL_ROWS = 300;
/** Rows a lane draws: it is one of several columns, each a glance, not an archive. */
const LANE_ROWS = 150;
/** Columns the lane view deals. More than this and none is wide enough to read. */
const LANES_MAX = 6;

interface StreamPanelProps {
  entries: readonly TowerEntry[];
  /** Sources by rank: which apps get a lane, and in what order. */
  ranked: readonly SourceStat[];
  faceOf: FaceLookup;
  pack: IconPackId;
  selected: string | null;
  /** What was typed and chosen here. Held by the tower: this panel comes and goes. */
  view: Pick<TowerSession, 'filter' | 'level' | 'follow'>;
  onView: (patch: Partial<Pick<TowerSession, 'filter' | 'level' | 'follow'>>) => void;
  lanes: boolean;
  /** Lanes need room: one panel wide, the toggle is not offered. */
  lanesOffered: boolean;
  font: TowerFont;
  onLanes: (on: boolean) => void;
  onFont: (font: TowerFont) => void;
  onClear: () => void;
  t: Translate;
}

const StreamRow = memo(function StreamRow({ entry, named, pack, showSource }: {
  entry: TowerEntry; named: NamedFace; pack: IconPackId; showSource: boolean;
}) {
  // An entry with a stack is thirty lines. In the stream it is its first one,
  // the message, and the rest opens on demand: unfolded, three errors in a row
  // push everything else off the screen (the problem card keeps it whole).
  const [open, setOpen] = useState(false);
  const firstBreak = entry.body.indexOf('\n');
  const hidden = firstBreak === -1 ? 0 : entry.body.split('\n').length - 1;
  const text = hidden === 0 || open ? entry.body : entry.body.slice(0, firstBreak);
  return (
    <div className="lt-row" data-level={entry.level}>
      {/* The hour alone: the lines are in order. The day is one hover away. */}
      <span className="lt-row-time" title={new Date(entry.ts).toLocaleString()}>{clockOf(entry.ts)}</span>
      {showSource && (
        <span className="lt-row-src" title={named.name}>
          <SourceIcon face={named.face} pack={pack} size={12} />
        </span>
      )}
      {/* The SEVERITY carries the colour; the message stays readable text. An
          error's payload is a long URL or a stack, and red on near-black is the
          hardest thing to read exactly when it has to be read. */}
      <span className="lt-row-level">[{entry.level.toUpperCase()}]</span>
      <span className="lt-row-text">{text}</span>
      {hidden > 0 && (
        <button type="button" className="lt-row-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open ? '−' : `+${hidden}`}
        </button>
      )}
      {entry.repeat > 1 && <span className="lt-row-repeat">×{entry.repeat}</span>}
    </div>
  );
});

export default function StreamPanel({
  entries, ranked, faceOf, pack, selected, view, onView, lanes, lanesOffered, font,
  onLanes, onFont, onClear, t,
}: StreamPanelProps) {
  const { filter, level, follow } = view;
  const bodyRef = useRef<HTMLDivElement>(null);
  const { copied, copy } = useCopyFeedback();

  const visible = useMemo(function visibleImpl() {
    const f = filter.trim().toLowerCase();
    return entries.filter(e => {
      if (selected !== null && e.sourceId !== selected) return false;
      if (level === 'error' && e.level !== 'error') return false;
      if (level === 'warn' && e.level !== 'warn' && e.level !== 'error') return false;
      if (f && !e.body.toLowerCase().includes(f)) return false;
      return true;
    });
  }, [entries, filter, level, selected]);

  const inLanes = lanes && lanesOffered;

  /**
   * Per app, when the lanes are on: the chosen app alone, or the busiest few.
   * `left` is how many apps have lines here and no lane, `older` how many of a
   * lane's lines are not drawn: both are said on screen. A cut that does not
   * announce itself reads as "that is all there is".
   */
  const laneSets = useMemo(function laneSetsImpl() {
    if (!inLanes) return { lanes: [], left: 0 };
    const bySource = new Map<string, TowerEntry[]>();
    for (const e of visible) {
      const list = bySource.get(e.sourceId);
      if (list) list.push(e); else bySource.set(e.sourceId, [e]);
    }
    const withLines = ranked.filter(s => bySource.has(s.source.id));
    return {
      lanes: withLines.slice(0, LANES_MAX).map(s => {
        const all = bySource.get(s.source.id) ?? [];
        return { stat: s, rows: all.slice(-LANE_ROWS), older: Math.max(0, all.length - LANE_ROWS) };
      }),
      left: Math.max(0, withLines.length - LANES_MAX),
    };
  }, [inLanes, visible, ranked]);

  const tail = follow && visible.length > TAIL_ROWS ? visible.slice(-TAIL_ROWS) : visible;
  const above = visible.length - tail.length;

  // Follow the tail by scrolling the stream box ITSELF.
  //
  // Deliberately NOT scrollIntoView (same lesson as lib/scrollToElement): it
  // walks up to EVERY scrollable ancestor, and on this shell that ancestor is
  // the canvas viewport. It scrolled the BOARD on every new line, and the pan
  // math has no term for scrollTop. The box that scrolls here is the stream.
  useEffect(function followNewestLine() {
    if (!follow) return;
    const boxes = bodyRef.current?.querySelectorAll<HTMLElement>('[data-lt-stream]') ?? [];
    for (const box of boxes) box.scrollTop = box.scrollHeight;
  }, [visible, follow, inLanes]);

  const openLogFile = async () => {
    try {
      const res = await withIpcTimeout(window.mnemo.logs.getFilePath(), 'logs.getFilePath');
      if (res?.success && res.data) await withIpcTimeout(window.mnemo.dialog.openInOS(res.data), 'dialog.openInOS');
      else console.warn('[DevLogs] no log file to open:', res?.error ?? 'file logging unavailable');
    } catch (err) {
      console.error('[DevLogs] openLogFile failed:', err);
    }
  };

  const levels: Array<{ id: LevelFilter; label: string; Icon: typeof List }> = [
    { id: 'all', label: t('devLogs.levelAll'), Icon: List },
    { id: 'warn', label: t('devLogs.levelWarn'), Icon: TriangleAlert },
    { id: 'error', label: t('devLogs.levelError'), Icon: OctagonAlert },
  ];

  const empty = entries.length === 0 ? t('devLogs.waitingOutput') : t('devLogs.noMatch');

  return (
    <section className="lt-panel" data-panel="stream" data-wide={inLanes || undefined} aria-label={t('devLogs.panel.stream')}>
      <header className="lt-panel-head lt-toolbar">
        <input
          className="lt-filter"
          value={filter}
          onChange={e => onView({ filter: e.target.value })}
          placeholder={t('devLogs.filterPlaceholder')}
          aria-label={t('devLogs.filterPlaceholder')}
        />
        <span className="lt-seg" role="group">
          {levels.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="lt-icon-btn"
              data-level={id}
              data-chosen={level === id || undefined}
              aria-pressed={level === id}
              title={label}
              aria-label={label}
              onClick={() => onView({ level: id })}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          ))}
        </span>
        <span className="lt-seg" role="group">
          <button
            type="button" className="lt-icon-btn" data-chosen={follow || undefined} aria-pressed={follow}
            title={t('devLogs.followTitle')} aria-label={t('devLogs.followTitle')}
            onClick={() => onView({ follow: !follow })}
          >
            <ArrowDownToLine size={16} aria-hidden="true" />
          </button>
          {lanesOffered && (
            <button
              type="button" className="lt-icon-btn" data-chosen={lanes || undefined} aria-pressed={lanes}
              title={t('devLogs.lanes')} aria-label={t('devLogs.lanes')}
              onClick={() => onLanes(!lanes)}
            >
              <Columns3 size={16} aria-hidden="true" />
            </button>
          )}
          <button
            type="button" className="lt-icon-btn"
            title={t('devLogs.fontSize')} aria-label={t('devLogs.fontSize')}
            onClick={() => onFont(((font + 1) % 3) as TowerFont)}
          >
            <ALargeSmall size={17} aria-hidden="true" />
          </button>
        </span>
        <span className="lt-seg" role="group">
          <button
            type="button" className="lt-icon-btn" data-copied={copied !== null || undefined}
            title={copied !== null ? t('devLogs.copied') : t('devLogs.copyTitle')}
            aria-label={copied !== null ? t('devLogs.copied') : t('devLogs.copyTitle')}
            onClick={() => copy('stream', visible.map(journalLine).join('\n'))}
          >
            {copied !== null ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          </button>
          <button
            type="button" className="lt-icon-btn" title={t('devLogs.fileTitle')} aria-label={t('devLogs.fileTitle')}
            onClick={() => { void openLogFile(); }}
          >
            <FolderOpen size={16} aria-hidden="true" />
          </button>
          <button
            type="button" className="lt-icon-btn" title={t('devLogs.clearTitle')} aria-label={t('devLogs.clearTitle')}
            onClick={onClear}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </span>
      </header>

      <div className="lt-panel-body" ref={bodyRef}>
        {visible.length === 0 ? (
          <div className="lt-stream" data-lt-stream>
            <p className="lt-empty">{empty}</p>
          </div>
        ) : inLanes ? (
          <>
            <div className="lt-lanes">
              {laneSets.lanes.map(({ stat, rows, older }) => {
                const named = faceOf(stat.source.id);
                return (
                  <div key={stat.source.id} className="lt-lane">
                    <div className="lt-lane-head" title={named.name}>
                      <SourceIcon face={named.face} pack={pack} size={15} />
                      <span className="lt-tile-name">{named.name}</span>
                      {stat.errors > 0 && <span className="lt-badge" data-level="error">{stat.errors}</span>}
                      {stat.warnings > 0 && <span className="lt-badge" data-level="warn">{stat.warnings}</span>}
                    </div>
                    <div className="lt-stream" data-lt-stream>
                      {older > 0 && <p className="lt-lane-older">{t('devLogs.olderHidden', { n: older })}</p>}
                      {rows.map(e => <StreamRow key={e.seq} entry={e} named={named} pack={pack} showSource={false} />)}
                    </div>
                  </div>
                );
              })}
            </div>
            {/* The apps that have lines and no column. One click shows them all, in one stream. */}
            {laneSets.left > 0 && (
              <button type="button" className="lt-older lt-lanes-more" onClick={() => onLanes(false)}>
                {t('devLogs.lanesMore', { n: laneSets.left })}
              </button>
            )}
          </>
        ) : (
          <div className="lt-stream" data-lt-stream>
            {above > 0 && (
              <button type="button" className="lt-older" onClick={() => onView({ follow: false })}>
                {t('devLogs.olderHidden', { n: above })}
              </button>
            )}
            {tail.map(e => (
              <StreamRow key={e.seq} entry={e} named={faceOf(e.sourceId)} pack={pack} showSource={selected === null} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
