// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LogTower — the Log viewer, up close.
 *
 * The journal read by WHO wrote it: a rail of the apps and engines that have
 * lines, and up to four panels beside it — where the problem is (the map), what
 * it is (one card per distinct problem), the lines themselves (the stream, in
 * one column or one per app) and what is running (the processes). A fifth, on
 * request: what the app sent over the network (doc 284 §12.4).
 *
 * One component at every size. The window shows as many panels as its width
 * holds; maximized, it is the same screen with four columns (towerView).
 *
 * Everything follows the app's theme (logTower.css reads globals.css and
 * nothing else), and nothing moves at rest: see the motion note in the CSS.
 *
 * @module components/widgets/dev/logTower/LogTower
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, Copy, Cpu, Radio, SquareTerminal, Terminal as TerminalIcon, Trash2, TriangleAlert, Waypoints, type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { useIconPack } from '../../../../theme/iconPacks';
import { compactCount, type CartridgeFace } from '../../../../lib/logTower/sourceFace';
import {
  problemsText, rankProblems, rankSources, type TowerState,
} from '../../../../lib/logTower/towerState';
import {
  capacityFor, loadTowerPrefs, railIsColumn, saveTowerPrefs, togglePanel, visiblePanels,
  PANEL_ORDER, type PanelId, type TowerPrefs,
} from '../../../../lib/logTower/towerView';
import MapPanel from './MapPanel';
import ProblemPanel from './ProblemPanel';
import ProcessPanel from './ProcessPanel';
import EgressPanel from './EgressPanel';
import StreamPanel from './StreamPanel';
import TowerRail from './TowerRail';
import { NEW_SESSION, whenOf, type TowerSession } from './towerTypes';
import { useFaceLookup, useFreshClock } from './towerHooks';
import { useCopyFeedback } from './useCopyFeedback';
import { useProcessSample } from './useProcessSample';
import './logTower.css';

interface LogTowerProps {
  tower: TowerState;
  loaded: boolean;
  loadError: string | null;
  onClear: () => void;
  cartridges: ReadonlyMap<string, CartridgeFace>;
  /**
   * What was chosen and typed here, held by whoever unmounts this screen (the
   * window swaps it for its distant view). Absent, the tower holds it itself:
   * it then lasts as long as the tower does.
   */
  session?: TowerSession;
  onSession?: (next: TowerSession) => void;
}

const PANEL_ICON: Record<PanelId, LucideIcon> = {
  map: Waypoints,
  problems: TriangleAlert,
  stream: SquareTerminal,
  processes: Cpu,
  egress: Radio,
};

export default function LogTower({
  tower, loaded, loadError, onClear, cartridges, session: heldSession, onSession,
}: LogTowerProps) {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [prefs, setPrefs] = useState<TowerPrefs>(loadTowerPrefs);
  const [ownSession, setOwnSession] = useState<TowerSession>(NEW_SESSION);
  const session = heldSession ?? ownSession;
  const setSession = onSession ?? setOwnSession;
  const patchSession = useCallback(
    (patch: Partial<TowerSession>) => setSession({ ...session, ...patch }),
    [session, setSession],
  );
  const { selected } = session;
  const setSelected = useCallback((id: string | null) => patchSession({ selected: id }), [patchSession]);
  const now = useFreshClock(tower);
  const { copied, copy } = useCopyFeedback();

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const update = useCallback((next: TowerPrefs) => {
    setPrefs(next);
    saveTowerPrefs(next);
  }, []);

  const faceOf = useFaceLookup(cartridges, t);

  const capacity = capacityFor(width);
  const hasProblems = tower.problems.size > 0;
  const shown = visiblePanels(prefs, capacity, hasProblems);
  // One sample for the two panels that draw what is running, taken only while
  // one of them is on screen: the map and the process list then show the same
  // reading, and a window on its stream alone asks the machine for nothing.
  const procs = useProcessSample(shown.includes('map') || shown.includes('processes'));
  const ranked = useMemo(() => rankSources(tower, now), [tower, now]);
  const problems = useMemo(() => rankProblems(tower, selected), [tower, selected]);

  // A chosen app that the view no longer holds (the view was cleared) is let go.
  useEffect(function dropVanishedSource() {
    if (selected !== null && !tower.sources.has(selected)) setSelected(null);
  }, [selected, tower.sources, setSelected]);

  const showLines = useCallback(function showLinesImpl(sourceId: string) {
    setSelected(sourceId);
    setPrefs(current => {
      const cap = capacityFor(rootRef.current?.clientWidth ?? 0);
      if (visiblePanels(current, cap, true).includes('stream')) return current;
      const next = togglePanel(current, 'stream', cap, true);
      saveTowerPrefs(next);
      return next;
    });
  }, [setSelected]);

  return (
    <div
      ref={rootRef}
      className="lt-root"
      data-cap={capacity}
      data-font={prefs.font}
      data-rail={railIsColumn(capacity) ? 'column' : 'strip'}
    >
      <header className="lt-head">
        <h2 className="lt-title">
          <TerminalIcon size={17} aria-hidden="true" />
          {t('devLogs.title')}
        </h2>
        {tower.since !== null && (
          <span className="lt-fact">
            {t('devLogs.linesSince', { n: compactCount(tower.lines), time: whenOf(tower.since, now) })}
          </span>
        )}
        <span className="lt-totals">
          {/* "—" while unread, never a 0 nobody measured (DevLogsFar's rule). */}
          <span className="lt-total" data-level="error" data-on={tower.errors > 0 || undefined}>
            <b>{loaded ? compactCount(tower.errors) : '—'}</b> {t('devLogs.far.errors')}
          </span>
          <span className="lt-total" data-level="warn" data-on={tower.warnings > 0 || undefined}>
            <b>{loaded ? compactCount(tower.warnings) : '—'}</b> {t('devLogs.far.warnings')}
          </span>
        </span>
        {/* Beside the totals they act on, whichever panels are shown: copy the
            errors alone, the warnings alone, empty the view. The stream panel
            has its own clear, and a window on its map alone had none. */}
        <span className="lt-seg" role="group">
          {(['error', 'warn'] as const).map(level => {
            const done = copied === level;
            const label = done ? t('devLogs.copied')
              : t(level === 'error' ? 'devLogs.copyErrorsTitle' : 'devLogs.copyWarningsTitle');
            return (
              <button
                key={level}
                type="button" className="lt-icon-btn" data-copy={level} data-copied={done || undefined}
                disabled={(level === 'error' ? tower.errors : tower.warnings) === 0}
                title={label} aria-label={label}
                onClick={() => copy(level, problemsText(tower, level))}
              >
                {done ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              </button>
            );
          })}
          <button
            type="button" className="lt-icon-btn" data-reset
            title={t('devLogs.clearTitle')} aria-label={t('devLogs.clearTitle')}
            onClick={onClear}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </span>
        <span className="lt-seg lt-panel-switch" role="group">
          {PANEL_ORDER.map(id => {
            const Icon = PANEL_ICON[id];
            const on = shown.includes(id);
            return (
              <button
                key={id}
                type="button"
                className="lt-icon-btn"
                data-panel-toggle={id}
                data-chosen={on || undefined}
                aria-pressed={on}
                title={t(`devLogs.panel.${id}`)}
                aria-label={t(`devLogs.panel.${id}`)}
                onClick={() => update(togglePanel(prefs, id, capacity, hasProblems))}
              >
                <Icon size={16} aria-hidden="true" />
              </button>
            );
          })}
        </span>
        {/* Why the journal could not be read, said once and above every panel:
            under the Problems tab alone it read « waiting for logs ». */}
        {loadError !== null && (
          <p className="lt-alert" role="alert">{t('devLogs.loadFailed', { why: loadError })}</p>
        )}
      </header>

      <TowerRail
        ranked={ranked}
        lines={tower.lines}
        errors={tower.errors}
        warnings={tower.warnings}
        loaded={loaded}
        faceOf={faceOf}
        pack={pack}
        now={now}
        selected={selected}
        onSelect={setSelected}
        column={railIsColumn(capacity)}
        t={t}
      />

      <div className="lt-panels">
        {shown.includes('map') && (
          <MapPanel
            tower={tower} faceOf={faceOf} pack={pack} now={now}
            selected={selected} onSelect={setSelected} procs={procs} t={t}
          />
        )}
        {shown.includes('problems') && (
          <ProblemPanel
            problems={problems} faceOf={faceOf} pack={pack} now={now} since={tower.since}
            loaded={loaded} onShowLines={showLines} t={t}
          />
        )}
        {shown.includes('stream') && (
          <StreamPanel
            entries={tower.entries} ranked={ranked} faceOf={faceOf} pack={pack} selected={selected}
            view={session} onView={patchSession}
            lanes={prefs.lanes} lanesOffered={capacity > 1} font={prefs.font}
            onLanes={lanes => update({ ...prefs, lanes })}
            onFont={font => update({ ...prefs, font })}
            onClear={onClear}
            t={t}
          />
        )}
        {shown.includes('processes') && <ProcessPanel tower={tower} now={now} procs={procs} t={t} />}
        {shown.includes('egress') && <EgressPanel t={t} />}
      </div>
    </div>
  );
}
