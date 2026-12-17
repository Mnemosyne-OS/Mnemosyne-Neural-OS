// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The cards of the VideoNote window (doc 245 §7): the source, the film's
 * options, the model, the script review and the film. Drawn by VideoNotePanel,
 * which owns every state and action and hands them over as one `ctx`.
 *
 * @module widgets/videoNote/VideoNoteCards
 */
import {
  Copy, FileText, Folder, FolderOpen, Hash, Loader2, RectangleHorizontal, RectangleVertical,
} from 'lucide-react';
import { PORTRAIT_SHAPES } from '@mnemosyne_os/avatar/portraitIds';
import AvatarFaceTile from '../../onboarding/AvatarFaceTile';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { CreditPacks } from '../wallet/CreditPacks';
import VideoNoteScriptEditor from './VideoNoteScript';
import {
  clock, errorAction, jobEnded, knownError, LIMITS, sourceName,
  type Aspect, type Design, type JobProgress, type Problem, type Route, type VideoNoteEnv, type VideoNoteJob, type VideoNoteScript,
  type VideoNoteSource, type VideoNoteSourceView,
} from './videoNoteModel';

type T = (key: string, params?: Record<string, string | number>) => string;

const NOTES_LISTED = 8;

export type Load<V> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; data: V };

/** Everything the cards show or do, owned by VideoNotePanel. */
export interface VnCtx {
  budget: number | null;
  kind: VideoNoteSource['kind'];
  num: (n: number) => string;
  pickFolder: (forVault: boolean) => Promise<void>;
  pickNote: () => Promise<void>;
  readTag: () => void;
  readView: VideoNoteSourceView | null;
  setKind: (k: VideoNoteSource['kind']) => void;
  setTag: (v: string) => void;
  setVault: (v: string) => void;
  source: VideoNoteSource | null;
  tag: string;
  vault: string;
  vaults: Array<{ path: string; name: string }> | null;
  view: Load<VideoNoteSourceView> | null;
  t: T;
  aspect: Aspect;
  design: Design;
  face: string;
  music: boolean;
  setAspect: (a: Aspect) => void;
  setDesign: (d: Design) => void;
  setFace: (id: string) => void;
  setMusic: (on: boolean) => void;
  setSubtitles: (on: boolean) => void;
  subtitles: boolean;
  canWrite: boolean;
  licensed: boolean;
  m: VideoNoteEnv;
  notes: VideoNoteSourceView['notes'];
  now: number;
  route: Route;
  setRoute: (r: Route) => void;
  setSkipReview: (on: boolean) => void;
  skipReview: boolean;
  writeError: string | null;
  writeScript: () => Promise<void>;
  writeStart: number;
  writing: boolean;
  canRender: boolean;
  filmRunning: boolean;
  linksDropped: string[];
  problems: Problem[];
  script: VideoNoteScript | null;
  scriptSource: VideoNoteSource | null;
  setScript: (s: VideoNoteScript) => void;
  startRender: (s: VideoNoteScript, from: VideoNoteSource) => Promise<void>;
  starting: boolean;
  progress: JobProgress | null;
  copied: boolean;
  copyPath: (p: string) => Promise<void>;
  reveal: (p: string) => Promise<void>;
  revealError: string | null;
  setVideoFailed: (on: boolean) => void;
  video: Load<string> | null;
  videoFailed: boolean;
  job: VideoNoteJob | null;
  renderError: string | null;
  statusError: string | null;
}

/** An error said in words when its code is known, as main wrote it otherwise. */
function ErrorLine({ raw, t }: { raw: string; t: T }) {
  const code = knownError(raw);
  const action = errorAction(code);
  return (
    <div className="vn-error" role="alert">
      <span>{code ? t(`videoNote.error.${code}`) : raw}</span>
      {action === 'video' && <button type="button" onClick={() => openSettingsAt({ page: 'video' })}>{t('videoNote.block.openVideo')}</button>}
      {action === 'api' && <button type="button" onClick={() => openSettingsAt({ page: 'api' })}>{t('videoNote.block.openApi')}</button>}
      {action === 'voice' && <button type="button" onClick={() => openSettingsAt({ page: 'voice' })}>{t('videoNote.block.openVoice')}</button>}
      {action === 'credits' && <div data-testid="videonote-credit-packs"><CreditPacks /></div>}
    </div>
  );
}

/** A sketch of the film's layout. The film's own colours are the design's, not the theme's. */
function DesignMock({ design }: { design: Design }) {
  if (design === 'avatar') {
    return <span className="vn-mock" aria-hidden="true"><span className="vn-mock-face" /><span className="vn-mock-sub" /></span>;
  }
  return (
    <span className="vn-mock" aria-hidden="true">
      <span className="vn-mock-kicker" /><span className="vn-mock-title" /><span className="vn-mock-line" /><span className="vn-mock-bar" />
    </span>
  );
}

function problemText(t: T, p: Problem): string {
  const where = (scene: number | null) => (scene === null ? t('videoNote.problem.script') : t('videoNote.problem.sceneN', { n: scene + 1 }));
  switch (p.kind) {
    case 'scenes': return t('videoNote.problem.scenes', { count: p.count, min: LIMITS.minScenes, max: LIMITS.maxScenes });
    case 'total': return t('videoNote.problem.total', { count: p.count, limit: p.limit });
    case 'items': return t('videoNote.problem.items', { scene: p.scene + 1, count: p.count, min: LIMITS.minItems, max: LIMITS.maxItems });
    case 'long': return t('videoNote.problem.long', { where: where(p.scene), field: t(`videoNote.field.${p.field}`), count: p.count, limit: p.limit });
    case 'missing': return t('videoNote.problem.missing', { where: where(p.scene), field: t(`videoNote.field.${p.field}`) });
    case 'figureNumber': return t('videoNote.problem.figureNumber', { where: where(p.scene) });
  }
}

/** The source and what was read. */
export function VnSourceCard({ ctx }: { ctx: VnCtx }) {
  const { budget, kind, num, pickFolder, pickNote, readTag, readView, setKind, setTag, setVault, source, tag, vault, vaults, view, t } = ctx;
  return (
    <>
      <section className="vn-card">
        <span className="vn-lab">{t('videoNote.source.label')}</span>
        <div className="vn-row" role="radiogroup" aria-label={t('videoNote.source.label')}>
          {([['note', FileText], ['folder', Folder], ['tag', Hash]] as const).map(([k, Icon]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={`chip-tile${kind === k ? ' chosen' : ''}`}
              onClick={() => setKind(k)}>
              <span className="vn-row" style={{ gap: 6 }}><Icon size={14} />{t(`videoNote.source.${k}`)}</span>
            </button>
          ))}
        </div>
        {kind === 'note' && (
          <button type="button" onClick={() => void pickNote()}>{source?.kind === 'note' ? t('videoNote.source.change') : t('videoNote.source.pickNote')}</button>
        )}
        {kind === 'folder' && (
          <button type="button" onClick={() => void pickFolder(false)}>{source?.kind === 'folder' ? t('videoNote.source.change') : t('videoNote.source.pickFolder')}</button>
        )}
        {kind === 'tag' && (
          <div className="vn-row">
            <input type="text" className="vn-grow" value={tag} placeholder={t('videoNote.source.tagPlaceholder')} aria-label={t('videoNote.source.tag')}
              onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') readTag(); }} />
            <select value={vault} aria-label={t('videoNote.source.vault')} onChange={(e) => setVault(e.target.value)} style={{ maxWidth: 220 }}>
              {!vault && <option value="">{t('videoNote.source.vaultPick')}</option>}
              {(vaults ?? []).map((v) => <option key={v.path} value={v.path}>{v.name}</option>)}
            </select>
            <button type="button" className="vn-icon" onClick={() => void pickFolder(true)} aria-label={t('videoNote.source.otherVault')} title={t('videoNote.source.otherVault')}>
              <FolderOpen size={14} />
            </button>
            <button type="button" disabled={!tag.trim() || !vault} onClick={readTag}>{t('videoNote.source.read')}</button>
          </div>
        )}

        {!source && <div className="vn-muted">{t('videoNote.source.none')}</div>}
        {source && <div className="vn-path" title={source.kind === 'tag' ? source.vault : source.path}>{readView?.label ?? sourceName(source)}</div>}
        {view?.status === 'loading' && <div className="vn-muted" role="status"><Loader2 size={12} className="vn-spin" /> {t('videoNote.source.reading')}</div>}
        {view?.status === 'error' && <ErrorLine raw={view.error} t={t} />}
        {readView && (
          <>
            <div className="vn-facts" data-testid="vn-facts">
              {t('videoNote.source.facts', { notes: num(readView.notes.length), chars: num(readView.chars), links: num(readView.links), images: num(readView.images) })}
            </div>
            {budget !== null && (
              <div className="vn-error" role="alert" data-testid="vn-over-budget">
                {t('videoNote.source.overBudget', { chars: num(readView.chars), budget: num(budget) })}
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}

/** The film: design, format, options. */
export function VnFilmOptionsCard({ ctx }: { ctx: VnCtx }) {
  const { aspect, design, face, music, setAspect, setDesign, setFace, setMusic, setSubtitles, subtitles, t } = ctx;
  return (
    <>
      <section className="vn-card">
        <span className="vn-lab">{t('videoNote.design.label')}</span>
        <div className="vn-row" role="radiogroup" aria-label={t('videoNote.design.label')}>
          {(['avatar', 'velvet'] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={design === d} className={`chip-tile vn-design${design === d ? ' chosen' : ''}`} onClick={() => setDesign(d)}>
              <DesignMock design={d} />
              <span>{t(`videoNote.design.${d}`)}</span>
            </button>
          ))}
        </div>
        <div className="vn-row">
          <span className="vn-lab">{t('videoNote.format.label')}</span>
          <div className="vn-row" role="radiogroup" aria-label={t('videoNote.format.label')} style={{ gap: 4 }}>
            {([['16:9', RectangleHorizontal, 'wide'], ['9:16', RectangleVertical, 'tall']] as const).map(([a, Icon, key]) => (
              <button key={a} type="button" role="radio" aria-checked={aspect === a} className={`vn-icon${aspect === a ? ' chosen' : ''}`}
                aria-label={t(`videoNote.format.${key}`)} title={t(`videoNote.format.${key}`)} onClick={() => setAspect(a)}>
                <Icon size={16} />
              </button>
            ))}
          </div>
          <span className="vn-grow" />
          <label className="vn-row" style={{ gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={subtitles} onChange={(e) => setSubtitles(e.target.checked)} />
            {t('videoNote.options.subtitles')}
          </label>
          {design === 'velvet' && (
            <label className="vn-row" style={{ gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={music} onChange={(e) => setMusic(e.target.checked)} />
              {t('videoNote.options.music')}
            </label>
          )}
        </div>
        {design === 'avatar' && (
          <>
            <span className="vn-lab">{t('videoNote.options.face')}</span>
            <div className="vn-faces" role="radiogroup" aria-label={t('videoNote.options.face')}>
              {PORTRAIT_SHAPES.map((id) => (
                <AvatarFaceTile key={id} id={id} label={t(`profile.face.${id}`)} on={face === id} photo={false} onPick={setFace} w={34} h={48} />
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
}

/** The model that writes the script, what leaves the machine, the wait. */
export function VnModelCard({ ctx }: { ctx: VnCtx }) {
  const { canWrite, licensed, m, notes, now, route, setRoute, setSkipReview, skipReview, writeError, writeScript, writeStart, writing, t } = ctx;
  return (
    <>
      <section className="vn-card vn-full">
        <div className="vn-row">
          <span className="vn-lab">{t('videoNote.model.label')}</span>
          <div className="vn-row" role="radiogroup" aria-label={t('videoNote.model.label')}>
            <button type="button" role="radio" aria-checked={route === 'local'} disabled={!m.local.ready}
              className={`chip-tile${route === 'local' ? ' chosen' : ''}`} onClick={() => setRoute('local')}>
              {t('videoNote.model.local')} · <span className="vn-muted">{m.local.model ?? t('videoNote.model.none')}</span>
            </button>
            <button type="button" role="radio" aria-checked={route === 'cloud'} disabled={!m.cloud.provider}
              className={`chip-tile${route === 'cloud' ? ' chosen' : ''}`} onClick={() => setRoute('cloud')}>
              {t('videoNote.model.cloud')} · <span className="vn-muted">{m.cloud.provider ? [m.cloud.provider, m.cloud.model].filter(Boolean).join(' · ') : t('videoNote.model.none')}</span>
            </button>
          </div>
          <span className="vn-grow" />
          <label className="vn-row" style={{ gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={skipReview} onChange={(e) => setSkipReview(e.target.checked)} />
            {t('videoNote.review.skip')}
          </label>
          <button type="button" className="primary" disabled={!canWrite} onClick={() => void writeScript()}>{t('videoNote.write.button')}</button>
        </div>
        {!licensed && <div className="vn-warn" data-testid="vn-licence">{t('videoNote.write.licence')}</div>}
        {route === 'cloud' && m.cloud.provider && notes.length > 0 && (
          <div className="vn-warn" data-testid="vn-leaves">
            <div>{t('videoNote.model.leaves', { provider: m.cloud.provider })}</div>
            <ul className="vn-list">
              {notes.slice(0, NOTES_LISTED).map((n) => <li key={n.path} title={n.path}>{n.title}</li>)}
              {notes.length > NOTES_LISTED && <li>{t('videoNote.model.more', { count: notes.length - NOTES_LISTED })}</li>}
            </ul>
          </div>
        )}
        {writing && (
          <div className="vn-muted" role="status">
            <Loader2 size={12} className="vn-spin" /> {t('videoNote.write.busy', { time: clock((now - writeStart) / 1000) })}
          </div>
        )}
        {writeError && <ErrorLine raw={writeError} t={t} />}
      </section>
    </>
  );
}

/** The script review, when there is a script. */
export function VnReviewCard({ ctx }: { ctx: VnCtx }) {
  const { canRender, filmRunning, linksDropped, problems, readView, script, scriptSource, setScript, startRender, starting, t } = ctx;
  return (
    <>
      {script && (
        <section className="vn-card vn-full" aria-label={t('videoNote.review.label')}>
          <span className="vn-lab">{t('videoNote.review.label')}</span>
          <VideoNoteScriptEditor script={script} problems={problems} linksDropped={linksDropped}
            offer={{ images: readView?.imageNames ?? [], links: readView?.linkNames ?? [] }} disabled={starting || filmRunning} t={t} onChange={setScript} />
          {problems.length > 0 && (
            <ul className="vn-problems" data-testid="vn-problems">
              {problems.map((p, i) => <li key={i}>{problemText(t, p)}</li>)}
            </ul>
          )}
          <div className="vn-row">
            <span className="vn-grow" />
            <button type="button" className="primary" disabled={!canRender} onClick={() => { if (script && scriptSource) void startRender(script, scriptSource); }}>
              {t('videoNote.render.button')}
            </button>
          </div>
        </section>
      )}
    </>
  );
}

/** The film being made: which step, how far. */
export function VnFilmProgress({ ctx }: { ctx: VnCtx }) {
  const { num, progress, t } = ctx;
  return (
    <>
      {progress && !jobEnded(progress.state) && (
        <>
          <div className="vn-facts" role="status">
            {progress.state === 'voice' && (progress.total ? t('videoNote.state.voice', { done: progress.done ?? 0, total: progress.total }) : t('videoNote.state.voicePlain'))}
            {progress.state === 'frames' && (progress.total ? t('videoNote.state.frames', { done: num(progress.done ?? 0), total: num(progress.total) }) : t('videoNote.state.framesPlain'))}
            {progress.state === 'encoding' && t('videoNote.state.encoding')}
            {progress.state === 'script' && t('videoNote.state.script')}
          </div>
          {progress.total ? (
            <div className="vn-progress"><span style={{ width: `${Math.min(100, Math.round(((progress.done ?? 0) / progress.total) * 100))}%` }} /></div>
          ) : null}
        </>
      )}
    </>
  );
}

/** The finished film: the player, its path, copy and reveal. */
export function VnFilmDone({ ctx }: { ctx: VnCtx }) {
  const { copied, copyPath, progress, reveal, revealError, setVideoFailed, video, videoFailed, t } = ctx;
  return (
    <>
      {progress?.state === 'done' && progress.path && (
        <>
          <div className="vn-ok" role="status">{t('videoNote.state.done')}</div>
          {video?.status === 'loading' && <Loader2 size={14} className="vn-spin" />}
          {video?.status === 'error' && <ErrorLine raw={video.error} t={t} />}
          {video?.status === 'ready' && !videoFailed && (
            <video className="vn-video" src={video.data} controls preload="metadata" data-testid="vn-video"
              onError={() => { console.warn('[VideoNote] film unplayable here:', progress.path); setVideoFailed(true); }} />
          )}
          {videoFailed && <div className="vn-warn">{t('videoNote.result.unplayable')}</div>}
          <div className="vn-row">
            <span className="vn-path vn-grow" data-testid="vn-path">{progress.path}</span>
            <button type="button" className="vn-icon" aria-label={t('videoNote.result.copyPath')} title={copied ? t('videoNote.result.copied') : t('videoNote.result.copyPath')}
              onClick={() => void copyPath(progress.path ?? '')}>
              <Copy size={14} />
            </button>
            <button type="button" className="vn-icon" aria-label={t('videoNote.result.reveal')} title={t('videoNote.result.reveal')}
              onClick={() => void reveal(progress.path ?? '')}>
              <FolderOpen size={14} />
            </button>
          </div>
          {copied && <div className="vn-muted" role="status">{t('videoNote.result.copied')}</div>}
          {revealError && <ErrorLine raw={revealError} t={t} />}
        </>
      )}
    </>
  );
}

/** The film, once one is starting, running, refused or lost. */
export function VnFilmCard({ ctx }: { ctx: VnCtx }) {
  const { job, progress, renderError, starting, statusError, t } = ctx;
  return (
    <>
      {(starting || job || renderError || statusError) && (
        <section className="vn-card vn-full" data-testid="vn-film">
          {starting && <div className="vn-muted" role="status"><Loader2 size={12} className="vn-spin" /> {t('videoNote.render.starting')}</div>}
          {renderError && <ErrorLine raw={renderError} t={t} />}
          <VnFilmProgress ctx={ctx} />
          {statusError && <ErrorLine raw={statusError} t={t} />}
          {progress?.state === 'failed' && (
            <>
              <div className="vn-error">{t('videoNote.state.failed')}</div>
              {progress.error && <ErrorLine raw={progress.error} t={t} />}
            </>
          )}
          <VnFilmDone ctx={ctx} />
        </section>
      )}
    </>
  );
}
