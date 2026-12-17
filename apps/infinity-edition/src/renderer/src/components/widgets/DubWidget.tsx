// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DubWidget.tsx — the dubbing window of the board (doc 215 lot 3).
 *
 * One video in, the same video in another language out. The window starts a
 * dub, follows it step by step (main pushes `dub:job`), lets the person read
 * and correct every line, listen to the original and to the clip, speak a line
 * again, and export.
 *
 *  - The video path comes from a dialog opened in main; nothing here types a path.
 *  - Cloning the voice of the person in the video needs the consent box (D2).
 *  - A line still too long stops the dub for review; exporting with overlaps
 *    is a box the person ticks, with the count of lines (D4).
 *  - Sounds play through `mnemo-media://`, behind the dub fence of main.
 *  - The look is the house HUD drawn on the app theme's variables (dub.css).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { mediaKey, withDeadline } from './review/reviewPanelModel';
import { mediaUrl } from './explorer/explorerView';
import { clock, errorKey, lineBadge, progressText, sourceSegment, stepStates } from './dub/dubModel';
import './dub/dub.css';
import type { DubJobState, DubLineState, DubRequest, DubSummary } from '../../../../shared/types/dub/dubJob';
import type { DubStatus } from '../../../../shared/types/ipc/dubHandlers';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Load<T> = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; data: T };
type VoiceKind = 'own' | 'library' | 'speaker';

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const leaf = (p: string) => p.replace(/\\/g, '/').split('/').pop() ?? p;

/** The dubbing window of the board. */
export default function DubWidget(props: Props) {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<Load<DubStatus>>({ state: 'reading' });
  const [list, setList] = useState<Load<DubSummary[]>>({ state: 'reading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [job, setJob] = useState<DubJobState | null>(null);
  const [mkey, setMkey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [video, setVideo] = useState<string | null>(null);
  const [target, setTarget] = useState('es');
  const [voice, setVoice] = useState<VoiceKind>('own');
  const [clone, setClone] = useState('');
  const [consent, setConsent] = useState(false);
  const [route, setRoute] = useState<Route>('local');
  const [overflow, setOverflow] = useState(false);

  const langName = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try { names = new Intl.DisplayNames([lang], { type: 'language' }); } catch (err) { console.warn('[dub] language names unavailable:', err); }
    return (code: string) => names?.of(code) ?? code;
  }, [lang]);

  const say = useCallback((code: string | null | undefined) => {
    const e = errorKey(code);
    return t(e.key, e.params);
  }, [t]);

  const refresh = useCallback(async function refreshImpl() {
    try {
      const [s, l] = await Promise.all([withDeadline(window.mnemo.dub.status()), withDeadline(window.mnemo.dub.list())]);
      setStatus(s.success && s.data ? { state: 'ready', data: s.data } : { state: 'error', error: s.error ?? 'UNKNOWN' });
      setList(l.success && l.data ? { state: 'ready', data: l.data } : { state: 'error', error: l.error ?? 'UNKNOWN' });
    } catch (err) {
      setStatus({ state: 'error', error: errorOf(err) });
      setList({ state: 'error', error: errorOf(err) });
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // Back on the window (a voice recorded elsewhere, an engine installed): read the status again.
  useEffect(() => {
    const onFocus = () => { void refreshRef.current(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    let live = true;
    void mediaKey().then((k) => { if (live) setMkey(k); });
    return () => { live = false; };
  }, []);

  // Every change of any dub arrives whole: the open one is replaced, the list refreshed.
  useEffect(function followDubJobs() {
    const off = window.mnemo.dub.onJob((s) => {
      setJob((cur) => (cur && cur.id === s.id ? s : cur));
      // A dub that stopped frees the start button: the status says so again.
      if (!s.running) void refreshRef.current();
      setList((cur) => {
        if (cur.state !== 'ready') return cur;
        const row: DubSummary = {
          id: s.id, title: s.title, video: s.video, target: s.request.target, phase: s.phase, running: s.running,
          lines: s.lines ? s.lines.length : null, tooLong: s.tooLong.length, updatedAt: s.updatedAt, output: s.output,
        };
        const rest = cur.data.filter((r) => r.id !== s.id);
        return { state: 'ready', data: [row, ...rest].sort((a, b) => b.updatedAt - a.updatedAt) };
      });
    });
    return off;
  }, []);

  useEffect(function openSelectedJob() {
    if (!selected) { setJob(null); return; }
    let live = true;
    void withDeadline(window.mnemo.dub.get({ id: selected }))
      .then((r) => { if (live) setJob(r.success && r.data ? r.data : null); })
      .catch((err) => { if (live) setActionError(errorOf(err)); });
    return () => { live = false; };
  }, [selected]);

  useEffect(function selectNewestDub() {
    if (selected === null && list.state === 'ready' && list.data[0]) setSelected(list.data[0].id);
  }, [selected, list]);

  const act = async (fn: () => Promise<{ success: boolean; error?: string; data?: unknown }>) => {
    setActionError(null);
    try {
      const r = await withDeadline(fn());
      if (!r.success) setActionError(r.error ?? 'UNKNOWN');
      return r;
    } catch (err) {
      setActionError(errorOf(err));
      return null;
    }
  };

  // No deadline on the picker: it stays open as long as the person is choosing.
  const pick = async () => {
    setActionError(null);
    try {
      const r = await window.mnemo.dub.pickVideo();
      // A consent is for one video: another video asks again.
      if (r.success) { if (r.data) { setVideo(r.data); setConsent(false); } } else setActionError(r.error ?? 'UNKNOWN');
    } catch (err) { setActionError(errorOf(err)); }
  };

  const st = status.state === 'ready' ? status.data : null;
  const request = dubRequest(video, target, voice, clone, consent, route);
  const blocked = startBlocked(st, request, voice, clone, consent, route);

  const start = async () => {
    if (!request) return;
    const r = await act(() => window.mnemo.dub.start({ request }));
    if (r?.success && r.data && typeof r.data === 'object' && 'id' in r.data) {
      setJob(r.data as DubJobState);
      setSelected((r.data as DubJobState).id);
      setVideo(null);
      setConsent(false);
      void refresh();
    }
  };

  return (
    <WidgetShell {...props} icon="🗣" title={t('dub.title').toUpperCase()} initW={1280} initH={820} minW={560} minH={460} canMaximize>
      <div className="dub-root">
        <section className="dub-hud dub-form" aria-label={t('dub.new')}>
          <DubChoices clone={clone} consent={consent} langName={langName} pick={pick} route={route} setClone={setClone} setConsent={setConsent} setRoute={setRoute} setTarget={setTarget} setVoice={setVoice} st={st} t={t} target={target} video={video} voice={voice} />
          <DubStartRow actionError={actionError} blocked={blocked} route={route} say={say} st={st} start={start} status={status} t={t} voice={voice} />
        </section>

        <div className="dub-body">
          <aside className="dub-list" aria-label={t('dub.list')}>
            <DubList langName={langName} list={list} say={say} selected={selected} setSelected={setSelected} t={t} />
          </aside>

          <main className="dub-main">
            {job ? <DubJobView job={job} mkey={mkey} langName={langName} overflow={overflow} setOverflow={setOverflow} act={act} say={say} /> : (
              <p className="lab dub-pad">{t('dub.pickOne')}</p>
            )}
          </main>
        </div>
      </div>
    </WidgetShell>
  );
}

type Act = (fn: () => Promise<{ success: boolean; error?: string; data?: unknown }>) => Promise<{ success: boolean } | null>;

function DubJobView({ job, mkey, langName, overflow, setOverflow, act, say }: {
  job: DubJobState; mkey: string | null; langName: (c: string) => string; overflow: boolean;
  setOverflow: (v: boolean) => void; act: Act; say: (code: string | null) => string;
}) {
  const { t } = useI18n();
  const progress = progressText(job);
  const review = job.phase === 'review' && !job.running;
  // The box is ticked for THIS dub and these lines: another dub, or a new
  // review after a correction, asks again.
  useEffect(() => { setOverflow(false); }, [job.id, job.tooLong.length, job.unmeasured.length, setOverflow]);
  return (
    <div className="dub-job">
      <header className="dub-job-head">
        <h3>{job.title} <span className="mono lab">→ {langName(job.request.target)}{job.language ? ` · ${t('dub.detected', { lang: langName(job.language) })}` : ''}</span></h3>
        <ol className="dub-steps">
          {stepStates(job).map((s) => <li key={s.step} className={`dub-step ${s.state}`}>{t(`dub.phase.${s.step}`)}</li>)}
        </ol>
        <div className="dub-row">
          {progress && <span className="mono">{t(progress.key, progress.params)}</span>}
          {job.waitingForVoice && <span className="dub-warn">{t('dub.waitingVoice')}</span>}
          {job.phase === 'failed' && <span className="dub-error" role="alert">{say(job.error)}</span>}
          {job.phase === 'cancelled' && <span className="lab">{t('dub.cancelled')}</span>}
          {job.running && <button onClick={() => void act(() => window.mnemo.dub.cancel({ id: job.id }))}>{t('dub.cancel')}</button>}
          {!job.running && (job.phase === 'failed' || job.phase === 'cancelled') && (
            <button onClick={() => void act(() => window.mnemo.dub.render({ id: job.id }))}>{t('dub.resume')}</button>
          )}
          <button onClick={() => void act(() => window.mnemo.dub.reveal({ id: job.id }))}>{t('dub.reveal')}</button>
        </div>
        {review && (
          <DubReview act={act} job={job} overflow={overflow} setOverflow={setOverflow} t={t} />
        )}
        {job.output && mkey && (
          <div className="dub-out">
            <video controls preload="metadata" src={mediaUrl(job.output.video, mkey)} />
            <span className="mono lab">{job.output.video}</span>
          </div>
        )}
      </header>

      {job.lines && (
        <table className="dub-lines">
          <thead>
            <tr><th>#</th><th>{t('dub.col.time')}</th><th>{t('dub.col.original')}</th><th>{t('dub.col.translation')}</th><th>{t('dub.col.clip')}</th></tr>
          </thead>
          <tbody>
            {job.lines.map((l) => <DubLineRow key={l.index} job={job} line={l} mkey={mkey} act={act} />)}
          </tbody>
        </table>
      )}
    </div>
  );
}

function DubLineRow({ job, line, mkey, act }: { job: DubJobState; line: DubLineState; mkey: string | null; act: Act }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(line.translation ?? '');
  useEffect(() => { setDraft(line.translation ?? ''); }, [line.translation]);
  const badge = lineBadge(line);
  const src = sourceSegment(job.dir, line);
  const changed = draft.trim() !== (line.translation ?? '') && draft.trim().length > 0;
  const save = () => { if (changed) void act(() => window.mnemo.dub.editLine({ id: job.id, index: line.index, text: draft })); };
  const tooLong = line.fit === 'too-long';
  return (
    <tr className={tooLong ? 'dub-line too-long' : 'dub-line'}>
      <td className="mono">{line.index + 1}</td>
      <td className="mono">{clock(line.start)}<br />{clock(line.end)}</td>
      <td>
        <p>{line.text}</p>
        {mkey && <audio controls preload="none" src={`${mediaUrl(src.path, mkey)}${src.fragment}`} aria-label={t('dub.playOriginal', { n: String(line.index + 1) })} />}
      </td>
      <td>
        <textarea value={draft} disabled={job.running} rows={2} aria-label={t('dub.editLine', { n: String(line.index + 1) })}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }} />
        {changed && !job.running && <button className="primary" onClick={save}>{t('dub.saveLine')}</button>}
        {line.edited && <span className="lab">{t('dub.edited')}</span>}
        {line.shortened && !line.edited && <span className="lab">{t('dub.shortened')}</span>}
      </td>
      <td>
        <span className={`dub-badge ${line.fit ?? 'none'}`}>{t(badge.key, badge.params)}</span>
        {mkey && line.clip && <audio controls preload="none" src={mediaUrl(line.clip.file, mkey)} aria-label={t('dub.playClip', { n: String(line.index + 1) })} />}
        {line.clip && !job.running && (
          <button onClick={() => void act(() => window.mnemo.dub.respeak({ id: job.id, index: line.index }))}>{t('dub.respeak')}</button>
        )}
      </td>
    </tr>
  );
}

type Route = 'local' | 'cloud';

/** What a dub would be asked for: the video, the language, the voice and the model; nothing without a video. */
function dubRequest(video: string | null, target: string, voice: VoiceKind, clone: string, consent: boolean, route: Route): DubRequest | null {
  return video ? {
    video, target,
    voice: voice === 'own' ? { kind: 'own' } : voice === 'library' ? { kind: 'library', name: clone } : { kind: 'speaker', consent },
    model: route === 'local' ? { route: 'local' } : { route: 'cloud' },
  } : null;
}

/** Whether « start » stays shut: an engine missing, a dub running, or a choice not made. */
function startBlocked(st: DubStatus | null, request: DubRequest | null, voice: VoiceKind, clone: string, consent: boolean, route: Route): boolean {
  return !st || !st.supported || !st.ffmpeg || !st.qwen3 || !st.whisper || !!st.running || !request
    || (voice === 'own' && !st.ownVoice) || (voice === 'library' && !clone) || (voice === 'speaker' && !consent)
    || (route === 'local' && !st.localModel);
}

/** The new dub: the video, the language, the voice, the model, and the consent a cloned speaker needs. */
function DubChoices({ clone, consent, langName, pick, route, setClone, setConsent, setRoute, setTarget, setVoice, st, t, target, video, voice }: {
  clone: string;
  consent: boolean;
  langName: (code: string) => string;
  pick: () => Promise<void>;
  route: Route;
  setClone: Dispatch<SetStateAction<string>>;
  setConsent: Dispatch<SetStateAction<boolean>>;
  setRoute: Dispatch<SetStateAction<Route>>;
  setTarget: Dispatch<SetStateAction<string>>;
  setVoice: Dispatch<SetStateAction<VoiceKind>>;
  st: DubStatus | null;
  t: ReturnType<typeof useI18n>['t'];
  target: string;
  video: string | null;
  voice: VoiceKind;
}) {
  return (
    <>
      <div className="dub-row">
        <button onClick={() => void pick()}>{video ? t('dub.changeVideo') : t('dub.pickVideo')}</button>
        <span className="dub-file mono">{video ? leaf(video) : t('dub.noVideo')}</span>
      </div>
      <div className="dub-row">
        <label className="lab" htmlFor="dub-target">{t('dub.target')}</label>
        <select id="dub-target" value={target} onChange={(e) => setTarget(e.target.value)}>
          {(st?.targets ?? []).map((c) => <option key={c} value={c}>{langName(c)}</option>)}
        </select>
        <span className="lab">{t('dub.voice')}</span>
        {(['own', 'library', 'speaker'] as const).map((k) => (
          <button key={k} className={voice === k ? 'chosen' : ''} aria-pressed={voice === k} onClick={() => setVoice(k)}>{t(`dub.voiceKind.${k}`)}</button>
        ))}
        {voice === 'library' && (
          <select aria-label={t('dub.voiceKind.library')} value={clone} onChange={(e) => setClone(e.target.value)}>
            <option value="">{t('dub.pickClone')}</option>
            {(st?.clones ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <span className="lab">{t('dub.model')}</span>
        {(['local', 'cloud'] as const).map((k) => (
          <button key={k} className={route === k ? 'chosen' : ''} aria-pressed={route === k} onClick={() => setRoute(k)}>
            {k === 'local' ? t('dub.modelLocal', { model: st?.localModel ?? '—' }) : t('dub.modelCloud')}
          </button>
        ))}
      </div>
      {voice === 'speaker' && (
        <label className="dub-consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          {t('dub.consent')}
        </label>
      )}
    </>
  );
}

/** The start button, every reason it is shut, and the last refused call. */
function DubStartRow({ actionError, blocked, route, say, st, start, status, t, voice }: {
  actionError: string | null;
  blocked: boolean;
  route: Route;
  say: (code: string | null | undefined) => string;
  st: DubStatus | null;
  start: () => Promise<void>;
  status: Load<DubStatus>;
  t: ReturnType<typeof useI18n>['t'];
  voice: VoiceKind;
}) {
  return (
    <>
      <div className="dub-row">
        <button className="primary" disabled={blocked} onClick={() => void start()}>{t('dub.start')}</button>
        {status.state === 'reading' && <span className="lab">{t('dub.loading')}</span>}
        {status.state === 'error' && <span className="dub-error" role="alert">{say(status.error)}</span>}
        {/* On Linux and macOS nothing can be installed to make a dub possible: say that, not "install Qwen3". */}
        {st && !st.supported && <span className="dub-warn">{t('dub.windowsOnly')}</span>}
        {st && st.supported && !st.ffmpeg && <span className="dub-warn">{t('dub.needFfmpeg')}</span>}
        {st && st.supported && !st.qwen3 && <span className="dub-warn">{t('dub.needQwen3')}</span>}
        {st && st.supported && !st.whisper && <span className="dub-warn">{t('dub.needWhisper')}</span>}
        {st && voice === 'own' && !st.ownVoice && <span className="dub-warn">{t('dub.needOwnVoice')}</span>}
        {st && route === 'local' && !st.localModel && <span className="dub-warn">{t('dub.needLocalModel')}</span>}
        {route === 'cloud' && <span className="dub-warn">{t('dub.cloudCost')}</span>}
      </div>
      {actionError && <p className="dub-error" role="alert">{say(actionError)}</p>}
    </>
  );
}

/** A dub stopped for review: what is left to fix, the box that exports anyway, and the export. */
function DubReview({ act, job, overflow, setOverflow, t }: {
  act: Act;
  job: DubJobState;
  overflow: boolean;
  setOverflow: (v: boolean) => void;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <div className="dub-hud dub-review">
      {job.tooLong.length > 0 && <p>{t('dub.tooLongCount', { n: String(job.tooLong.length) })}</p>}
      {job.unmeasured.length > 0 && <p>{t('dub.missingCount', { n: String(job.unmeasured.length) })}</p>}
      {job.tooLong.length === 0 && job.unmeasured.length === 0 && (
        <p>{(job.lines ?? []).some((l) => l.translation && !l.clip) ? t('dub.readyToVoice') : t('dub.readyToExport')}</p>
      )}
      {(job.tooLong.length > 0 || job.unmeasured.length > 0) && (
        <label className="dub-consent">
          <input type="checkbox" checked={overflow} onChange={(e) => setOverflow(e.target.checked)} />
          {[
            job.tooLong.length > 0 ? t('dub.exportAnyway', { n: String(job.tooLong.length) }) : null,
            job.unmeasured.length > 0 ? t('dub.exportWithout', { n: String(job.unmeasured.length) }) : null,
          ].filter(Boolean).join(' ')}
        </label>
      )}
      <button className="primary" disabled={(job.tooLong.length > 0 || job.unmeasured.length > 0) && !overflow}
        onClick={() => void act(() => window.mnemo.dub.render({ id: job.id, allowOverflow: overflow }))}>{t('dub.export')}</button>
    </div>
  );
}

/** The dubs already made or running, newest first. */
function DubList({ langName, list, say, selected, setSelected, t }: {
  langName: (code: string) => string;
  list: Load<DubSummary[]>;
  say: (code: string | null | undefined) => string;
  selected: string | null;
  setSelected: Dispatch<SetStateAction<string | null>>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {list.state === 'reading' && <p className="lab">{t('dub.loading')}</p>}
      {list.state === 'error' && <p className="dub-error" role="alert">{say(list.error)}</p>}
      {list.state === 'ready' && list.data.length === 0 && <p className="lab">{t('dub.empty')}</p>}
      {list.state === 'ready' && list.data.map((d) => (
        <button key={d.id} className={`dub-item ${d.id === selected ? 'chosen' : ''}`} onClick={() => setSelected(d.id)}>
          <span className="dub-item-title">{d.title}</span>
          <span className="mono lab">{langName(d.target)} · {t(`dub.phase.${d.phase}`)}{d.running ? ' ●' : ''}</span>
        </button>
      ))}
    </>
  );
}
