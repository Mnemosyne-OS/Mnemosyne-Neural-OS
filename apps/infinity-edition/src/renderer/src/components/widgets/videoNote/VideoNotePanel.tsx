// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VideoNotePanel — the VideoNote window's one screen (doc 245 §7, §7.1, §11.1):
 * the source, what was read, the film's design and format, the model that
 * writes the script, the script review, then the film.
 *
 * What it holds to:
 *  - **The person sees what leaves the machine.** With the cloud route, the
 *    notes that will be sent are listed before « Write the script » (§7).
 *  - **The budget is said before the model runs.** A source over the route's
 *    budget is refused on screen with its numbers; the button stays off.
 *  - **The review is shown by default** (§14.4). « Skip the review » is a
 *    per-viewer setting; it starts the film right after the script only when
 *    nothing blocks it (Mac, missing tools, a script over a limit).
 *  - **Three states everywhere** (rule 11): asking, the error with its reason,
 *    the answer. A known error code is said in words with the place that fixes
 *    it; any other is shown as main wrote it.
 *  - **Every wait has a ceiling** just above main's own: reading 60 s, writing
 *    11 min (one or two model calls), starting the film 60 s.
 *
 * The finished film plays through `dialog.mediaUrl`, which mints a grant for
 * that one file (main/ipc/displayHandlers): the film sits under `~/.mnemosyne`,
 * where the explorer's media key does not reach.
 *
 * @module widgets/videoNote/VideoNotePanel
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { PORTRAIT_SHAPES } from '@mnemosyne_os/avatar/portraitIds';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { OPEN_VIDEONOTE_EVENT, takeVideoNoteSource } from '../../../lib/videoNoteDeepLink';
import { VnFilmCard, VnFilmOptionsCard, VnModelCard, VnReviewCard, VnSourceCard, type Load, type VnCtx } from './VideoNoteCards';
import {
  defaultRoute, errorCode, filmBlock, jobEnded, jobProgress, overBudget, readSkipReview,
  routeUsable, scriptProblems, scriptToSend, sourceName, writeSkipReview,
  type Aspect, type Design, type Route, type VideoNoteEnv, type VideoNoteJob, type VideoNoteScript,
  type VideoNoteSource, type VideoNoteSourceView,
  keepVideoNoteJob, keptVideoNoteJob,
} from './videoNoteModel';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Main's own ceilings, plus a margin for the IPC round trip (videoNoteHandlers). */
const READ_CEILING_MS = 65_000;
const WRITE_CEILING_MS = 11 * 60_000 + 30_000;
const RENDER_CEILING_MS = 65_000;
const POLL_MS = 1_000;

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err));


/** The script can be written: a machine read, a license, a source read, a usable route, within budget. */
function writeReady(r: {
  machine: VideoNoteEnv | null; licensed: boolean; source: VideoNoteSource | null; readView: VideoNoteSourceView | null;
  route: Route; budget: number | null;
}): boolean {
  return !!r.machine && r.licensed && !!r.source && !!r.readView && routeUsable(r.machine, r.route) && r.budget === null;
}

/** The film can be made: a script from a source, nothing blocking the machine, no problem left in the script. */
function renderReady(r: { script: VideoNoteScript | null; scriptSource: VideoNoteSource | null; block: string | null; problems: readonly unknown[] }): boolean {
  return !!r.script && !!r.scriptSource && !r.block && r.problems.length === 0;
}

/**
 * The VideoNote window's one screen: the source, what was read, the design and format, the model that writes
 * the script, the script review, then the film.
 * On the cloud route it lists the notes that will be sent. A missing tool or an unsupported platform shows
 * in a banner as soon as the machine is read.
 */
export default function VideoNotePanel({ t, lang }: { t: T; lang: string }) {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const num = useCallback((n: number) => n.toLocaleString(lang), [lang]);

  // ── What this machine can do ─────────────────────────────────────────────
  const [env, setEnv] = useState<Load<VideoNoteEnv>>({ status: 'loading' });
  const [route, setRoute] = useState<Route>('local');
  const loadEnv = useCallback(async function loadEnvImpl() {
    setEnv({ status: 'loading' });
    try {
      const r = await withDeadlineCode(window.mnemo.videoNote.env(), 'TIMEOUT');
      if (!alive.current) return;
      if (!r?.success || !r.data) { setEnv({ status: 'error', error: r?.error ?? 'ENV_FAILED' }); return; }
      setEnv({ status: 'ready', data: r.data });
      setRoute(defaultRoute(r.data));
    } catch (err) {
      console.error('[VideoNote] env failed:', err);
      if (alive.current) setEnv({ status: 'error', error: msg(err) });
    }
  }, []);
  useEffect(() => { void loadEnv(); }, [loadEnv]);
  const machine = env.status === 'ready' ? env.data : null;
  const block = machine ? filmBlock(machine) : null;

  // ── The source ───────────────────────────────────────────────────────────
  const [kind, setKind] = useState<VideoNoteSource['kind']>('note');
  const [source, setSource] = useState<VideoNoteSource | null>(null);
  const [tag, setTag] = useState('');
  const [vault, setVault] = useState('');
  const [vaults, setVaults] = useState<Array<{ path: string; name: string }> | null>(null);
  const [view, setView] = useState<Load<VideoNoteSourceView> | null>(null);
  const readSeq = useRef(0);

  // The explorer's « Make a video » (videoNoteDeepLink): on mount, and while open.
  useEffect(() => {
    const take = () => {
      const s = takeVideoNoteSource();
      if (!s) return;
      setKind(s.kind);
      if (s.kind === 'tag') { setTag(s.tag); setVault(s.vault); }
      setSource(s);
    };
    take();
    window.addEventListener(OPEN_VIDEONOTE_EVENT, take);
    return () => window.removeEventListener(OPEN_VIDEONOTE_EVENT, take);
  }, []);

  useEffect(function readObsidianVaults() {
    if (kind !== 'tag' || vaults !== null) return;
    let cancelled = false;
    withDeadlineCode(window.mnemo.obsidian.vaults(), 'TIMEOUT').then(
      (r) => {
        if (cancelled) return;
        const list = r?.success ? r.data?.vaults ?? [] : [];
        if (!r?.success) console.warn('[VideoNote] Obsidian vaults unread:', r?.error);
        setVaults(list);
        setVault((v) => v || list[0]?.path || '');
      },
      (err) => {
        console.warn('[VideoNote] Obsidian vaults unread:', err);
        if (!cancelled) setVaults([]);
      },
    );
    return () => { cancelled = true; };
  }, [kind, vaults]);

  // ── The script and the film ──────────────────────────────────────────────
  const [design, setDesign] = useState<Design>('velvet');
  const [aspect, setAspect] = useState<Aspect>('16:9');
  const [subtitles, setSubtitles] = useState(true);
  const [music, setMusic] = useState(true);
  const [face, setFace] = useState<string>(PORTRAIT_SHAPES[0]);
  const [skipReview, setSkipReviewState] = useState<boolean>(readSkipReview);
  const setSkipReview = (on: boolean) => { setSkipReviewState(on); writeSkipReview(on); };

  const [writing, setWriting] = useState(false);
  const [writeStart, setWriteStart] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [writeError, setWriteError] = useState<string | null>(null);
  const [script, setScript] = useState<VideoNoteScript | null>(null);
  /** The source the script was written from: main reads it again at render time. */
  const [scriptSource, setScriptSource] = useState<VideoNoteSource | null>(null);
  const [linksDropped, setLinksDropped] = useState<string[]>([]);
  const [starting, setStarting] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  // The film outlives the window: reopened, the window follows it again (main keeps the job).
  const [job, setJobState] = useState<VideoNoteJob | null>(() => keptVideoNoteJob());
  const setJob = (next: VideoNoteJob | null): void => { keepVideoNoteJob(next); setJobState(next); };
  const [statusError, setStatusError] = useState<string | null>(null);
  const [video, setVideo] = useState<Load<string> | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);

  /** The source on screen now: a script answered for another one is dropped (writing can take minutes). */
  const sourceRef = useRef<VideoNoteSource | null>(null);
  sourceRef.current = source;
  /** Bumped when a status call fails: the next call is scheduled all the same. */
  const [pollRetry, setPollRetry] = useState(0);

  // A new source: read it, and forget the script written from the last one.
  useEffect(function readNewSource() {
    const seq = ++readSeq.current;
    setScript(null);
    setWriteError(null);
    setRenderError(null);
    if (!source) { setView(null); return; }
    setView({ status: 'loading' });
    withDeadlineCode(window.mnemo.videoNote.read({ source }), 'TIMEOUT', READ_CEILING_MS).then(
      (r) => {
        if (seq !== readSeq.current || !alive.current) return;
        if (!r?.success || !r.data) setView({ status: 'error', error: r?.error ?? 'READ_FAILED' });
        else setView({ status: 'ready', data: r.data });
      },
      (err) => {
        console.error('[VideoNote] read failed:', err);
        if (seq === readSeq.current && alive.current) setView({ status: 'error', error: msg(err) });
      },
    );
  }, [source]);

  // The clock the person watches while the model writes.
  useEffect(() => {
    if (!writing) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [writing]);

  // Follow the film, one status call at a time, until it ends: each answer (a
  // new job object, or a failure) schedules the next call, so two calls never
  // overlap. A failed call is said and retried: main may be busy drawing
  // frames. Only a job main no longer knows (`UNKNOWN_JOB`) is let go, or the
  // window would stay locked on a film that will never end.
  useEffect(function pollRenderJob() {
    if (!job || jobEnded(job.state)) return;
    const jobId = job.id;
    let cancelled = false;
    const failed = (error: string) => {
      setStatusError(error);
      if (errorCode(error) === 'UNKNOWN_JOB') setJob(null);
      else setPollRetry((n) => n + 1);
    };
    const timer = window.setTimeout(async () => {
      try {
        const r = await withDeadlineCode(window.mnemo.videoNote.status({ jobId }), 'TIMEOUT');
        if (cancelled) return;
        if (!r?.success || !r.data) { failed(r?.error ?? 'STATUS_FAILED'); return; }
        setStatusError(null);
        setJob(r.data.job);
      } catch (err) {
        console.error('[VideoNote] status failed:', err);
        if (!cancelled) failed(msg(err));
      }
    }, POLL_MS);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [job, pollRetry]);

  // The finished film: a grant for that one file.
  const progress = job ? jobProgress(job) : null;
  const donePath = progress?.state === 'done' ? progress.path : null;
  useEffect(function readDoneVideo() {
    if (!donePath) { setVideo(null); return; }
    let cancelled = false;
    setVideo({ status: 'loading' });
    setVideoFailed(false);
    withDeadlineCode(window.mnemo.dialog.mediaUrl(donePath), 'TIMEOUT').then(
      (r) => {
        if (cancelled) return;
        if (r?.success && r.data?.url) setVideo({ status: 'ready', data: r.data.url });
        else setVideo({ status: 'error', error: r?.error ?? 'MEDIA_URL_FAILED' });
      },
      (err) => {
        console.error('[VideoNote] media url failed:', err);
        if (!cancelled) setVideo({ status: 'error', error: msg(err) });
      },
    );
    return () => { cancelled = true; };
  }, [donePath]);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  // ── Derived ──────────────────────────────────────────────────────────────
  const readView = view?.status === 'ready' ? view.data : null;
  const budget = readView ? overBudget(readView, route) : null;
  const problems = useMemo(() => (script ? scriptProblems(script) : []), [script]);
  const filmRunning = !!job && !jobEnded(job.state);
  // The app's model writing the script takes a license (doc 245 §14.5); an absent answer counts as licensed, main still refuses.
  const licensed = machine?.scriptLicensed !== false;
  const busy = writing || starting || filmRunning;
  const canWrite = writeReady({ machine, licensed, source, readView, route, budget }) && !busy;
  const canRender = renderReady({ script, scriptSource, block, problems }) && !busy;

  // ── Actions ──────────────────────────────────────────────────────────────
  const pickNote = async () => {
    try {
      const p = await withDeadlineCode(window.mnemo.dialog.selectFile([{ name: 'Markdown', extensions: ['md'] }]), 'TIMEOUT', 10 * 60_000);
      if (p) setSource({ kind: 'note', path: p });
    } catch (err) {
      console.error('[VideoNote] note picker failed:', err);
      setView({ status: 'error', error: msg(err) });
    }
  };
  const pickFolder = async (forVault: boolean) => {
    try {
      const p = await withDeadlineCode(window.mnemo.dialog.selectFolder(), 'TIMEOUT', 10 * 60_000);
      if (!p) return;
      if (forVault) {
        setVaults((list) => (list && !list.some((v) => v.path === p) ? [...list, { path: p, name: sourceName({ kind: 'folder', path: p }) }] : list));
        setVault(p);
      } else setSource({ kind: 'folder', path: p });
    } catch (err) {
      console.error('[VideoNote] folder picker failed:', err);
      setView({ status: 'error', error: msg(err) });
    }
  };
  const readTag = () => {
    const name = tag.trim().replace(/^#/, '');
    if (name && vault) setSource({ kind: 'tag', vault, tag: name });
  };

  const startRender = async (s: VideoNoteScript, from: VideoNoteSource) => {
    setStarting(true);
    setRenderError(null);
    setStatusError(null);
    setJob(null);
    try {
      const r = await withDeadlineCode(window.mnemo.videoNote.render({
        source: from, script: scriptToSend(s), design, aspect, subtitles,
        music: design === 'velvet' ? music : false,
        ...(design === 'avatar' ? { face } : {}),
      }), 'TIMEOUT', RENDER_CEILING_MS);
      if (!alive.current) return;
      if (!r?.success || !r.data) setRenderError(r?.error ?? 'RENDER_FAILED');
      else setJob(r.data.job);
    } catch (err) {
      console.error('[VideoNote] render failed:', err);
      if (alive.current) setRenderError(msg(err));
    } finally {
      if (alive.current) setStarting(false);
    }
  };

  const writeScript = async () => {
    if (!source || !machine) return;
    const from = source;
    setWriting(true);
    setWriteStart(Date.now());
    setNow(Date.now());
    setWriteError(null);
    setRenderError(null);
    setScript(null);
    try {
      const r = await withDeadlineCode(window.mnemo.videoNote.write({ source: from, route }), 'TIMEOUT', WRITE_CEILING_MS);
      if (!alive.current) return;
      // The person moved to another source meanwhile: this script tells the old one.
      if (sourceRef.current !== from) return;
      if (!r?.success || !r.data) { setWriteError(r?.error ?? 'WRITE_FAILED'); return; }
      setScript(r.data.script);
      setScriptSource(from);
      setLinksDropped(r.data.linksDropped);
      // « Skip the review »: only when nothing would stop the film anyway.
      if (skipReview && !filmBlock(machine) && scriptProblems(r.data.script).length === 0) {
        setWriting(false);
        await startRender(r.data.script, from);
      }
    } catch (err) {
      console.error('[VideoNote] write failed:', err);
      if (alive.current) setWriteError(msg(err));
    } finally {
      if (alive.current) setWriting(false);
    }
  };

  const copyPath = async (p: string) => {
    try {
      const r = await withDeadlineCode(window.mnemo.dialog.copyText(p), 'TIMEOUT');
      if (r?.success) setCopied(true);
      else setRevealError(r?.error ?? 'COPY_FAILED');
    } catch (err) {
      console.error('[VideoNote] copy failed:', err);
      setRevealError(msg(err));
    }
  };
  const reveal = async (p: string) => {
    setRevealError(null);
    try {
      const r = await withDeadlineCode(window.mnemo.dialog.openInOS(p), 'TIMEOUT');
      if (!r?.success) setRevealError(r?.error ?? 'REVEAL_FAILED');
    } catch (err) {
      console.error('[VideoNote] reveal failed:', err);
      setRevealError(msg(err));
    }
  };

  // ── Screen ───────────────────────────────────────────────────────────────
  if (env.status === 'loading') {
    return <div className="vn-root"><div className="vn-muted" role="status"><Loader2 size={14} className="vn-spin" /></div></div>;
  }
  if (env.status === 'error') {
    return (
      <div className="vn-root">
        <div className="vn-error" role="alert">
          <span>{t('videoNote.error.env')}</span>
          <span className="vn-muted">{env.error}</span>
          <button type="button" onClick={() => void loadEnv()}>{t('videoNote.retry')}</button>
        </div>
      </div>
    );
  }
  const m = env.data;
  const notes = readView?.notes ?? [];

  const ctx: VnCtx = {
    budget, kind, num, pickFolder, pickNote, readTag, readView, setKind, setTag, setVault, source, tag, vault, vaults,
    view, t, aspect, design, face, music, setAspect, setDesign, setFace, setMusic, setSubtitles, subtitles, canWrite,
    licensed, m, notes, now, route, setRoute, setSkipReview, skipReview, writeError, writeScript, writeStart, writing,
    canRender, filmRunning, linksDropped, problems, script, scriptSource, setScript, startRender, starting, progress,
    copied, copyPath, reveal, revealError, setVideoFailed, video, videoFailed, job, renderError, statusError,
  };

  return (
    <div className="vn-root">
      {block && (
        <div className="vn-banner" role="status" data-testid="vn-block">
          <span className="vn-grow">{t(block === 'mac' ? 'videoNote.block.mac' : 'videoNote.block.ffmpeg')}</span>
          {block === 'ffmpeg' && <button type="button" onClick={() => openSettingsAt({ page: 'video' })}>{t('videoNote.block.openVideo')}</button>}
        </div>
      )}

      <div className="vn-grid">
        {/* The source and what was read. */}
        <VnSourceCard ctx={ctx} />

        {/* The film: design, format, options. */}
        <VnFilmOptionsCard ctx={ctx} />

        {/* The model that writes the script. */}
        <VnModelCard ctx={ctx} />

        {/* The script review. */}
        <VnReviewCard ctx={ctx} />

        {/* The film. */}
        <VnFilmCard ctx={ctx} />
      </div>
    </div>
  );
}
