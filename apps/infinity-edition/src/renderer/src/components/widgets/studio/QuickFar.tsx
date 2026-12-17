// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QuickFar — the image studio seen from afar: make a picture now (doc 92 §32).
 *
 * Up close the studio is a workshop. From across the board the useful gesture
 * is the short one: words, a few models, go. So the far view keeps two things
 * at the board's scale, both sized from the window (`unit`, doc 59 §6.7):
 *
 *  - one wide target that opens the composer. The composer itself is PORTALLED
 *    (`QuickComposer`): typing into a field painted at 30% zoom is guessing;
 *  - one tile per model of the running batch, where its picture forms. That is
 *    the thing worth watching from a distance, and pictures read from afar.
 *
 * With no batch on screen, the board's planes are the scenery, as before
 * (field 2026-08-29: from afar, only the design should show).
 *
 * A finished tile is also where the picture is judged (§33): draw it again
 * (a NEW plane, the first one stays), keep it (the vault picker the capture
 * uses), or delete it, after a question that says what happens to the FILE:
 * off the board only, or off the disk too. A failed tile has no file, so its
 * delete asks nothing.
 *
 * @module studio/QuickFar
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Sparkles, RotateCw, X, Check, AlertTriangle, Save, Trash2 } from 'lucide-react';
import { fitGrid, heightFor, isFinished, queuePosition, type QuickJob } from './quickBatch';
import QuickComposer, { type QuickComposerProps } from './QuickComposer';
import QuickDeleteDialog from './QuickDeleteDialog';
import './quickStudio.css';

type T = (key: string, vars?: Record<string, string | number>) => string;

export interface QuickFarProps {
  jobs: readonly QuickJob[];
  /** The landed picture of a job's plane, or null. Never fetched here. */
  pictureOf: (boardId: string) => string | null;
  /** The composer's words, shown on the target so the window says what it will draw. */
  draft: string;
  /** How many models the next press draws with. */
  pickCount: number;
  /** Everything the composer needs, minus where it opens and how it closes. */
  composer: Omit<QuickComposerProps, 'anchor' | 'onClose' | 'insideRef'>;
  onOpenPlane: (boardId: string) => void;
  onRemove: (jobId: string) => void;
  onRetry: (jobId: string) => void;
  onClear: () => void;
  /** Draws a finished picture again, onto a new plane beside it. */
  onAgain: (jobId: string) => void;
  /** Keeps a picture: the vault picker, as « Save to a vault… » up close. */
  onKeep: (boardId: string) => void;
  /** Where the plane was kept: a vault name, '' when the name is unknown, null when not kept. */
  keptOf: (boardId: string) => string | null;
  /** Deletes a finished picture; resolves to an error code when the file stayed. */
  onDelete: (jobId: string, how: 'plan' | 'disk') => Promise<string | null>;
  /** Another plane shows this picture's file: « delete completely » is not offered. */
  fileShared: (boardId: string) => boolean;
  errorText: (code: string) => string;
  doorLabel: (route: string) => string;
  t: T;
  /** The board's planes, shown when there is no batch. */
  children: ReactNode;
  /** Shown under the tiles: the credit packs after a refusal for want of credit. */
  banner?: ReactNode;
}

/** The name line under a tile, as a share of `unit`. */
const FOOT = 0.8;

/**
 * The image studio's far view: one wide target that opens the composer, and one tile per job.
 * With no job, the board's planes show instead.
 * A done tile can be drawn again, kept or deleted. A failed one can be retried or deleted.
 */
export default function QuickFar({
  jobs, pictureOf, draft, pickCount, composer, onOpenPlane, onRemove, onRetry, onClear,
  onAgain, onKeep, keptOf, onDelete, fileShared, errorText, doorLabel, t, children, banner,
}: QuickFarProps): ReactNode {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  /** The picture whose delete is being asked about. */
  const [asking, setAsking] = useState<QuickJob | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const st = stageRef.current;
    if (!root || !st) return;
    const read = (): void => {
      setBox({ w: root.clientWidth, h: root.clientHeight });
      setStage({ w: st.clientWidth, h: st.clientHeight });
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(root);
    ro.observe(st);
    return () => ro.disconnect();
  }, []);

  // A clock for the tiles that have one: a cloud picture takes tens of seconds,
  // and a still tile over that long reads as a hang. Ticks only while one runs.
  const ticking = jobs.some(j => j.stage === 'loading' || (j.stage === 'drawing' && j.pct === null));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ticking]);

  /*
   * One unit drives the type, from whichever side runs out first — the rule
   * every far view shares, so two windows at the same distance read alike.
   * Unmeasured (0) falls back to a middle size rather than to nothing.
   */
  const unit = Math.max(20, Math.min(64, Math.min(box.h * 0.09, box.w * 0.065) || 44));
  const pad = Math.round(unit * 0.3);
  const gap = Math.round(unit * 0.32);
  const foot = Math.round(unit * FOOT);
  const ratio = jobs.reduce((r, j) => Math.max(r, heightFor(j.aspect, 1000) / 1000), 0) || 1;
  const grid = fitGrid(jobs.length, stage.w - pad * 2, stage.h - pad * 2, ratio, foot, gap);
  const anyFinished = jobs.some(isFinished);

  const openComposer = (): void => {
    const el = targetRef.current;
    if (!el) return;
    if (anchor) { setAnchor(null); return; }
    setAnchor(el.getBoundingClientRect());
  };

  return (
    <div ref={rootRef} className="qs-far" data-testid="studio-quick-far" style={{ gap, padding: pad }}>
      <button
        ref={targetRef}
        type="button"
        className="qs-card qs-create"
        data-testid="studio-quick-open"
        aria-haspopup="dialog"
        aria-expanded={anchor ? 'true' : 'false'}
        title={t('imageStudio.quick.open')}
        onClick={openComposer}
        style={{ gap: pad, padding: `${Math.round(unit * 0.32)}px ${Math.round(unit * 0.4)}px`, fontSize: Math.round(unit * 0.46) }}
      >
        <Sparkles className="qs-glyph" size={Math.round(unit * 0.6)} aria-hidden="true" />
        <span className={`qs-draft${draft.trim() ? '' : ' empty'}`}>
          {draft.trim() || t('imageStudio.quick.create')}
        </span>
        {pickCount > 0 && (
          <span className="qs-count" style={{ padding: `${Math.round(unit * 0.08)}px ${Math.round(unit * 0.28)}px` }}>
            ×{pickCount}
          </span>
        )}
      </button>

      <div ref={stageRef} className="qs-stage">
        {jobs.length === 0 ? children : (
          <div
            className="qs-grid"
            data-testid="studio-quick-tiles"
            style={{
              gap, padding: pad,
              gridTemplateColumns: `repeat(${grid.cols}, ${grid.tileW}px)`,
            }}
          >
            {jobs.map(job => (
              <Tile
                key={job.jobId}
                job={job}
                picture={job.stage === 'done' ? pictureOf(job.boardId) : null}
                position={queuePosition(jobs, job.jobId)}
                now={now}
                unit={unit}
                width={grid.tileW}
                foot={foot}
                onOpen={() => onOpenPlane(job.boardId)}
                onRemove={() => onRemove(job.jobId)}
                onRetry={() => onRetry(job.jobId)}
                onAgain={() => onAgain(job.jobId)}
                onKeep={() => onKeep(job.boardId)}
                kept={job.stage === 'done' ? keptOf(job.boardId) : null}
                // Nothing on disk for a failed one: nothing to ask.
                onDelete={() => (job.stage === 'failed' ? void onDelete(job.jobId, 'plan') : setAsking(job))}
                errorText={errorText}
                doorLabel={doorLabel}
                t={t}
              />
            ))}
          </div>
        )}
        {anyFinished && (
          <button
            type="button"
            className="qs-corner"
            data-testid="studio-quick-clear"
            title={t('imageStudio.quick.clear')}
            aria-label={t('imageStudio.quick.clear')}
            onClick={onClear}
            style={{ top: 0, right: 0, width: Math.round(unit * 0.7), height: Math.round(unit * 0.7) }}
          >
            <X size={Math.round(unit * 0.4)} aria-hidden="true" />
          </button>
        )}
      </div>

      {banner}

      {asking && (
        <QuickDeleteDialog
          job={asking}
          shared={fileShared(asking.boardId)}
          onClose={() => setAsking(null)}
          onDelete={onDelete}
          errorText={errorText}
          t={t}
        />
      )}

      {anchor && (
        <QuickComposer
          {...composer}
          anchor={anchor}
          insideRef={targetRef}
          onClose={() => setAnchor(null)}
          // The press is the last thing asked of the composer: it closes on
          // the tiles that now show the pictures forming.
          onGenerate={() => { composer.onGenerate(); setAnchor(null); }}
        />
      )}
    </div>
  );
}

/** One model's picture, from its place in the queue to the landed file. */
function Tile({
  job, picture, position, now, unit, width, foot, onOpen, onRemove, onRetry, onAgain, onKeep, kept, onDelete,
  errorText, doorLabel, t,
}: {
  job: QuickJob;
  picture: string | null;
  position: number | null;
  now: number;
  unit: number;
  width: number;
  foot: number;
  onOpen: () => void;
  onRemove: () => void;
  onRetry: () => void;
  onAgain: () => void;
  onKeep: () => void;
  kept: string | null;
  onDelete: () => void;
  errorText: (code: string) => string;
  doorLabel: (route: string) => string;
  t: T;
}): ReactNode {
  const local = job.model.local;
  const secs = job.startedAt ? Math.max(0, Math.floor((now - job.startedAt) / 1000)) : 0;
  const big = Math.round(unit * 0.62);
  const small = Math.round(unit * 0.38);
  const bar = Math.max(3, Math.round(unit * 0.09));
  const done = job.stage === 'done';
  const failed = job.stage === 'failed';

  // The footer carries the model's NAME, whole width: at this distance a name
  // sharing its line with a state was cut to three letters. What the job is
  // doing is said inside the picture, where there is room; the footer keeps
  // only an icon for the two answers (ready, failed).
  let state: ReactNode = null;
  let stateTone = '';
  if (done && !(local && job.released === false)) {
    state = <Check size={small} aria-label={t('imageStudio.quick.ready')} />;
    stateTone = 'ok';
  } else if (failed) {
    state = <AlertTriangle size={small} aria-label={t('imageStudio.quick.failed')} />;
    stateTone = 'bad';
  }

  const body = (
    <>
      <div className="qs-pic" style={{ width, height: Math.round(width * heightFor(job.aspect, 1000) / 1000) }}>
        {done && picture && (
          <img className="qs-develop" src={picture} alt={job.prompt} draggable={false} />
        )}
        {done && !picture && <span className="qs-big waiting" style={{ fontSize: small }}>…</span>}
        {job.stage === 'drawing' && job.preview && (
          <img className="qs-latent" src={job.preview} alt="" draggable={false} />
        )}
        {(job.stage === 'loading' || (job.stage === 'drawing' && !job.preview)) && (
          <span className={`qs-sweep${job.stage === 'loading' ? ' slow' : ''}`} aria-hidden="true" />
        )}
        {job.stage === 'drawing' && !job.preview && (
          <span className="qs-big" style={{ fontSize: big }}>
            {job.pct !== null ? `${job.pct} %` : t('imageStudio.quick.seconds', { s: secs })}
          </span>
        )}
        {job.stage === 'loading' && (
          <span className="qs-big" style={{ fontSize: small, padding: `0 ${Math.round(unit * 0.3)}px` }}>
            {t('imageStudio.quick.loading')}
          </span>
        )}
        {job.stage === 'queued' && (
          <span className="qs-big waiting" style={{ fontSize: Math.round(unit * 1.1) }}>
            {position ?? 1}
            <span style={{ display: 'block', fontSize: small, fontWeight: 600 }}>
              {t('imageStudio.quick.queued', { n: position ?? 1 })}
            </span>
          </span>
        )}
        {job.stage === 'drawing' && job.preview && job.pct !== null && (
          <span className="qs-chip" style={{ fontSize: small, padding: `${Math.round(unit * 0.06)}px ${Math.round(unit * 0.2)}px` }}>
            {job.pct} %
          </span>
        )}
        {kept !== null && (
          <span className="qs-chip" data-testid={`studio-quick-kept-${job.boardId}`} style={{ fontSize: small, padding: `${Math.round(unit * 0.06)}px ${Math.round(unit * 0.2)}px` }}>
            {kept ? `${t('imageStudio.quick.kept')} · ${kept}` : t('imageStudio.quick.kept')}
          </span>
        )}
        {done && local && job.released === false && (
          <span className="qs-chip" style={{ fontSize: small, padding: `${Math.round(unit * 0.06)}px ${Math.round(unit * 0.2)}px` }}>
            {t('imageStudio.quick.releasing')}
          </span>
        )}
        {failed && (
          <span className="qs-err" style={{ fontSize: small, padding: `0 ${Math.round(unit * 0.3)}px` }}>
            {errorText(job.error ?? 'FAILED')}
          </span>
        )}
        {job.stage === 'drawing' && job.pct !== null && (
          <span className="qs-bar" style={{ height: bar }}><i style={{ width: `${job.pct}%` }} /></span>
        )}
        {(job.stage === 'loading' || (local && job.released === false)) && (
          <span className="qs-bar busy" style={{ height: bar }}><i /></span>
        )}
      </div>
      <div className="qs-foot" style={{ height: foot, gap: Math.round(unit * 0.2), padding: `0 ${Math.round(unit * 0.26)}px`, fontSize: Math.round(unit * 0.42) }}>
        <span className="qs-model-name" title={`${doorLabel(job.model.route)} · ${job.model.label}`}>{job.model.label}</span>
        {state && <span className={`qs-state ${stateTone}`}>{state}</span>}
      </div>
    </>
  );

  const corner = Math.round(unit * 0.7);
  return (
    <div style={{ position: 'relative' }}>
      {done ? (
        <button
          type="button"
          className="qs-card qs-tile done"
          data-testid={`studio-quick-tile-${job.boardId}`}
          data-stage={job.stage}
          title={t('imageStudio.quick.openPlane')}
          onClick={onOpen}
        >
          {body}
        </button>
      ) : (
        <div
          className={`qs-card qs-tile${failed ? ' failed' : ''}`}
          data-testid={`studio-quick-tile-${job.boardId}`}
          data-stage={job.stage}
        >
          {body}
        </div>
      )}
      {job.stage === 'queued' && (
        <button
          type="button"
          className="qs-corner"
          data-testid={`studio-quick-remove-${job.boardId}`}
          title={t('imageStudio.quick.remove')}
          aria-label={t('imageStudio.quick.remove')}
          onClick={onRemove}
          style={{ width: corner, height: corner }}
        >
          <X size={Math.round(unit * 0.4)} aria-hidden="true" />
        </button>
      )}
      {(done || failed) && (
        <div className="qs-acts" style={{ gap: Math.round(unit * 0.14) }}>
          <Act
            testId={`studio-quick-${failed ? 'retry' : 'again'}-${job.boardId}`}
            label={t(failed ? 'imageStudio.quick.retry' : 'imageStudio.quick.again')}
            onClick={failed ? onRetry : onAgain}
            size={corner}
            icon={<RotateCw size={Math.round(unit * 0.38)} aria-hidden="true" />}
          />
          {done && kept === null && (
            <Act
              testId={`studio-quick-keep-${job.boardId}`}
              label={t('imageStudio.quick.keep')}
              onClick={onKeep}
              size={corner}
              icon={<Save size={Math.round(unit * 0.38)} aria-hidden="true" />}
            />
          )}
          <Act
            testId={`studio-quick-delete-${job.boardId}`}
            label={t('imageStudio.quick.delete')}
            onClick={onDelete}
            size={corner}
            icon={<Trash2 size={Math.round(unit * 0.38)} aria-hidden="true" />}
          />
        </div>
      )}
    </div>
  );
}

/** One act in a tile's corner: an icon, its word in the tooltip and for a reader. */
function Act({ testId, label, onClick, size, icon }: {
  testId: string; label: string; onClick: () => void; size: number; icon: ReactNode;
}): ReactNode {
  return (
    <button
      type="button"
      className="qs-corner"
      data-testid={testId}
      title={label}
      aria-label={label}
      onClick={onClick}
      style={{ width: size, height: size }}
    >
      {icon}
    </button>
  );
}
