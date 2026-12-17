// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProblemPanel — the errors and warnings, one card per DISTINCT problem.
 *
 * A card says who (the app's icon), what (the message, as logged), how often,
 * and when. Opened, it shows WHERE: the chain from the process down to the
 * failing component, and the whole entry.
 *
 * The message is quoted verbatim and clipped by CSS, never rewritten: a clipped
 * line is visibly clipped, a paraphrased one is a lie (DevLogsFar's rule).
 *
 * What moves here moves because the problem happened in the last two minutes:
 * the light on the card, the dashes along its path. An old problem is still.
 *
 * @module components/widgets/dev/logTower/ProblemPanel
 */
import { createContext, useContext, useMemo, useState } from 'react';
import { AppWindow, Check, CircleCheck, Copy, Ellipsis, ListFilter, Server } from 'lucide-react';
import type { IconPackId } from '../../../../theme/iconPacks';
import { parseTrail, wasCut } from '../../../../lib/logTower/logTrail';
import { shortFile } from '../../../../lib/logTower/sourceFace';
import { DEDUP_WINDOW_MS } from '../../../../lib/errorCapture';
import { countIsFloor, isFresh, problemLine, type LogProblem } from '../../../../lib/logTower/towerState';
import { whenBuckets } from '../../../../lib/logTower/towerView';
import SourceIcon from './SourceIcon';
import { useCopyFeedback } from './useCopyFeedback';
import { whenOf, type FaceLookup, type Translate } from './towerTypes';

/** Past this many cards the list is a wall again; the rest is one line saying so. */
const CARDS_MAX = 60;

interface ProblemPanelProps {
  /** Already ranked and filtered to the chosen app (rankProblems). */
  problems: readonly LogProblem[];
  faceOf: FaceLookup;
  pack: IconPackId;
  now: number;
  /** When the oldest counted line was written: what "no problem" is true since. */
  since: number | null;
  /** Whether the journal has answered: an unanswered read claims no calm. */
  loaded: boolean;
  onShowLines: (sourceId: string) => void;
  t: Translate;
}

/**
 * What every part of a card draws with.
 *
 * A context local to this file: handed down as props, these would travel
 * panel → card → chain, one level past the two CONVENTIONS §10.1 allows, to
 * reach the component that reads them.
 */
interface ProblemDraw {
  faceOf: FaceLookup;
  pack: IconPackId;
  now: number;
  onShowLines: (sourceId: string) => void;
  t: Translate;
}

const ProblemDrawContext = createContext<ProblemDraw | null>(null);

function useProblemDraw(): ProblemDraw {
  const draw = useContext(ProblemDrawContext);
  if (!draw) throw new Error('ProblemPanel: a card was rendered outside its panel');
  return draw;
}

/** When it happened: a bar per slice of time, the tallest slice full height. */
function WhenBars({ problem }: { problem: LogProblem }) {
  const { now } = useProblemDraw();
  const bars = useMemo(() => whenBuckets(problem.stamps, now), [problem.stamps, now]);
  return (
    <span className="lt-when" aria-hidden="true">
      {bars.map((h, i) => (
        <span key={i} className="lt-when-bar" data-on={h > 0 || undefined} style={{ height: `${Math.max(h > 0 ? 18 : 6, h * 100)}%` }} />
      ))}
    </span>
  );
}

/** The chain from the process to the failure, the failing place last. */
function ProblemTrail({ problem, fresh }: { problem: LogProblem; fresh: boolean }) {
  const { faceOf, pack, t } = useProblemDraw();
  const trail = useMemo(() => parseTrail(problem.body), [problem.body]);
  const { face, name } = faceOf(problem.sourceId);
  const SideIcon = problem.side === 'renderer' ? AppWindow : Server;
  // A hole is drawn where the entry was CUT before its window frame, and only
  // there. A stack that simply has no window frame is whole: a call stack (a
  // handler, an effect, a timer) never had one, nor has anything main wrote.
  // 30 of the 35 holes drawn from 19 real days were on stacks nothing had cut.
  const gap = trail.open && wasCut(problem.body);
  const last = trail.frames.length - 1;
  return (
    <ol className="lt-trail" data-level={problem.level} data-fresh={fresh || undefined}>
      <li className="lt-trail-node" data-role="side">
        <SideIcon size={14} strokeWidth={1.6} aria-hidden="true" />
        <span className="lt-trail-name">{t(`devLogs.side.${problem.side}`)}</span>
      </li>
      <li className="lt-trail-node" data-role={trail.frames.length === 0 ? 'culprit' : 'source'}>
        <SourceIcon face={face} pack={pack} size={14} />
        <span className="lt-trail-name">{name}</span>
      </li>
      {gap && (
        <li className="lt-trail-node" data-role="gap" title={t('devLogs.trailCut')} aria-label={t('devLogs.trailCut')}>
          <Ellipsis size={14} aria-hidden="true" />
        </li>
      )}
      {trail.frames.map((frame, i) => (
        <li key={`${frame.name}-${i}`} className="lt-trail-node" data-role={i === last ? 'culprit' : 'frame'}>
          <span className="lt-trail-name">{frame.element ? `<${frame.name}>` : frame.name}</span>
          {frame.file && (
            <span className="lt-trail-file">{shortFile(frame.file)}{frame.line !== undefined ? `:${frame.line}` : ''}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function ProblemCard({ problem, open, onToggle }: { problem: LogProblem; open: boolean; onToggle: () => void }) {
  const { faceOf, pack, now, onShowLines, t } = useProblemDraw();
  const { face, name } = faceOf(problem.sourceId);
  const fresh = isFresh(problem.lastTs, now);
  const floor = countIsFloor(problem);
  const { copied, copy } = useCopyFeedback();
  return (
    <article className="lt-card" data-level={problem.level} data-fresh={fresh || undefined} data-open={open || undefined}>
      <button type="button" className="lt-card-head" aria-expanded={open} onClick={onToggle}>
        <SourceIcon face={face} pack={pack} size={20} />
        <span className="lt-card-main">
          <span className="lt-card-msg">{problem.head}</span>
          <span className="lt-card-meta">
            <span className="lt-card-who">{name}</span>
            <span>{t('devLogs.lastSeen', { time: whenOf(problem.lastTs, now) })}</span>
            {problem.count > 1 && <span>{t('devLogs.firstSeen', { time: whenOf(problem.firstTs, now) })}</span>}
          </span>
        </span>
        <span className="lt-card-side">
          {problem.count > 1 && (
            <span
              key={problem.count}
              className="lt-card-count"
              // A renderer-side count is the least it can be: the journal
              // writes identical errors that follow closely once.
              title={floor ? t('devLogs.countFloor', { n: problem.count, s: DEDUP_WINDOW_MS / 1000 }) : undefined}
            >
              ×{problem.count}{floor ? '+' : ''}
            </span>
          )}
          {problem.count > 1 && <WhenBars problem={problem} />}
        </span>
      </button>
      {open && (
        <div className="lt-card-body">
          <ProblemTrail problem={problem} fresh={fresh} />
          <pre className="lt-card-text" data-cut={wasCut(problem.body) || undefined}>{problem.body}</pre>
          <div className="lt-card-actions">
            <button
              type="button" className="lt-btn"
              // The journal's own format, like the stream's Copy: its last
              // occurrence, with its stamp, its level and its side.
              data-copied={copied !== null || undefined}
              onClick={() => copy(problem.key, problemLine(problem))}
            >
              {copied !== null
                ? <><Check size={15} aria-hidden="true" /> {t('devLogs.copied')}</>
                : <><Copy size={15} aria-hidden="true" /> {t('devLogs.copy')}</>}
            </button>
            <button type="button" className="lt-btn" onClick={() => onShowLines(problem.sourceId)}>
              <ListFilter size={15} aria-hidden="true" /> {t('devLogs.showLines')}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export default function ProblemPanel({
  problems, faceOf, pack, now, since, loaded, onShowLines, t,
}: ProblemPanelProps) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const shown = problems.length > CARDS_MAX ? problems.slice(0, CARDS_MAX) : problems;
  const draw = useMemo<ProblemDraw>(
    () => ({ faceOf, pack, now, onShowLines, t }),
    [faceOf, pack, now, onShowLines, t],
  );

  return (
    <section className="lt-panel" data-panel="problems" aria-label={t('devLogs.panel.problems')}>
      <header className="lt-panel-head">
        <span className="lt-panel-title">{t('devLogs.panel.problems')}</span>
        {problems.length > 0 && <span className="lt-panel-fact">{t('devLogs.problemCount', { n: problems.length })}</span>}
      </header>
      <div className="lt-panel-body lt-cards">
        {!loaded ? (
          <p className="lt-empty">{t('devLogs.waitingOutput')}</p>
        ) : problems.length === 0 ? (
          <p className="lt-empty" data-calm>
            <CircleCheck size={16} aria-hidden="true" />
            <span>
              {t('devLogs.noProblem')}
              {since !== null && <span className="lt-empty-fact"> · {t('devLogs.since', { time: whenOf(since, now) })}</span>}
            </span>
          </p>
        ) : (
          <ProblemDrawContext.Provider value={draw}>
            {shown.map(problem => (
              <ProblemCard
                key={problem.key}
                problem={problem}
                open={openKey === problem.key}
                onToggle={() => setOpenKey(k => (k === problem.key ? null : problem.key))}
              />
            ))}
            {problems.length > shown.length && (
              <p className="lt-empty">+{problems.length - shown.length}</p>
            )}
          </ProblemDrawContext.Provider>
        )}
      </div>
    </section>
  );
}
