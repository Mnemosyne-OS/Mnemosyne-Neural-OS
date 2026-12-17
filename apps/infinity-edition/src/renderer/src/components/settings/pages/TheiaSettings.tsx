// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TheiaSettings — Settings › Images (doc 86 §3.2). Everything the image
 * engine does is installed and switched from HERE: no hidden CLI, no env-var
 * ritual. The work runs in main and survives leaving the page; this page
 * reads it back on every mount.
 *
 * 2026-10-22 (Tony: « trop de bruit … plus simple à comprendre »), the shape
 * of Settings › Voice:
 *   ✦ the image ENGINE first, above the tabs: every tab needs it. It used to
 *     be offered only once « image memory » was switched on, so the picture
 *     tools (cut-out, enlarging, depth, drawing) could not be installed
 *     without turning on a memory nobody asked for. main never required it.
 *   ✦ Mémoire    — the image memory (switch, model, index) and the pictures
 *                  pulled out of Office documents
 *   ✦ Outils     — cut-out quality, enlarging, depth
 *   ✦ Génération — drawing on this machine (LocalEnginePanel, shared with
 *                  the studio)
 * One card per block, a title of one or two words, one line under a control,
 * secondary facts in a tooltip. The texts address nobody (no tu, no vous).
 *
 * 🚨 The panels are ALWAYS mounted and only hidden: a download's bar and the
 * index pass's live count must survive a tab switch.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Download, Loader2, Check, Wrench, Zap, Scissors, Maximize2, Layers, Images, Sparkles, Eye, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsLoader } from '../SettingsLoader';
import { Toggle } from './voice/voiceShared';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { IMAGES_TABS, readImagesTab, writeImagesTab, jobCard, type ImagesTab } from './images/imagesTabs';
import LocalEnginePanel from '../../widgets/studio/LocalEnginePanel';
import { downloadLine } from '../../../lib/downloadLine';
import PhraseMatteCard from './images/PhraseMatteCard';
import ImageDefaultCard from './images/ImageDefaultCard';
import { fmtPassAt } from '../../../lib/theiaFormat';

/** DERIVED from the preload contract — the third hand-copy of this shape had
 *  to be edited in lockstep with global.d.ts on every status change. */
type TheiaStatusData = NonNullable<Awaited<ReturnType<typeof window.mnemo.theia.status>>['data']>;

type JobKind = 'install' | 'download' | 'index' | 'gpu' | 'upscaler' | 'depth';

const TAB_ICON: Record<ImagesTab, typeof Images> = { memory: Images, tools: Wrench, create: Sparkles };

export default function TheiaSettings() {
  const { t } = useI18n();
  const [status, setStatus] = useState<TheiaStatusData | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [tab, setTab] = useState<ImagesTab>(readImagesTab);
  /** `startedAt` is the renderer's own clock. It exists so the line under the
   *  bar keeps moving through a stretch where the percentage cannot: 1.5 GB of
   *  weights on a modest link sits inside one integer for tens of seconds, and
   *  a number that never moves reads as a hang (field 2026-09-03, M1). */
  const [job, setJob] = useState<
    { kind: string; pct: number; stage?: string; startedAt: number; bytes?: number; total?: number; bps?: number | null } | null
  >(null);
  /** Ticks once a second, only while a job is running, so the clock is redrawn
   *  between two progress pushes. Cleared on unmount (rule 10). */
  const [, setClockTick] = useState(0);
  const [indexLive, setIndexLive] = useState<{ vaultName: string; derived: number; failed: number; done?: number; total?: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Install stages → localized labels. Runtime-assembled keys are invisible to
  // the i18n completeness test (same caveat as ocr.stage.*) — declared by hand.
  const STAGE_KEY: Record<string, string> = {
    python: 'env', venv: 'env', pip: 'deps', torch: 'deps', transformers: 'deps', server: 'final',
    verify: 'final', validate: 'final', done: 'final',
  };
  const stageLabel = (s?: string) => t('theia.stage.' + (s ? (STAGE_KEY[s] ?? 'deps') : 'env'));

  const refresh = useCallback(async () => {
    try {
      const res = await window.mnemo.theia.status();
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'theia:status returned no data');
      setStatus(res.data);
      // Resume a bar the navigation interrupted. main keeps the percentage,
      // not the clock — so the clock restarts HERE, and says "since you came
      // back", which is true, instead of a duration nobody measured.
      // `...prev` FIRST: main's activeJob carries kind/pct/stage and nothing
      // else, so replacing outright would wipe the bytes and rate the last
      // push delivered. This refresh runs every 3 s whenever an index pass is
      // scheduled — which it is, right after enabling image memory, i.e. while
      // the very download this line describes is running. The byte line would
      // blink out twice a second and read as broken.
      const resumed = res.data.activeJob;
      setJob(prev => resumed
        ? prev?.kind === resumed.kind
          ? { ...prev, ...resumed, startedAt: prev.startedAt }
          : { ...resumed, startedAt: Date.now() }
        : null);
      setLoadState('ready');
    } catch (e) {
      console.error('[THEIA-SETTINGS] status refresh failed:', e);
      setLoadState('error');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  /**
   * Bumped each time the local generation panel installs, downloads, adds or
   * removes something. 2026-11-14 (images-generation-key-pointer): the default
   * card above it read the doors ONCE, so a model installed right below, where
   * that card points, left it saying « No way to draw is ready yet » until the
   * page was left. Stable, because the panel re-subscribes to its progress
   * stream whenever this callback changes.
   */
  const [localTick, setLocalTick] = useState(0);
  const onLocalChanged = useCallback(() => {
    setLocalTick(n => n + 1);
    void refresh();
  }, [refresh]);

  // AUTO passes emit no progress events (only button jobs stream them) — poll
  // lightly while one is armed or running, so « scheduled » and the spinner
  // never outlive their truth (review 2026-08-24). Cleanup returned (rule 10).
  useEffect(() => {
    if (!status || (!status.indexScheduled && !status.indexRunning)) return;
    const timer = setInterval(() => { void refresh(); }, 3_000);
    return () => clearInterval(timer);
  }, [status, refresh]);

  // The work runs in main and survives unmount: seed from status (above), then
  // follow the stream. Cleanup returned (rule 10).
  useEffect(() => {
    let mounted = true;
    const offProgress = window.mnemo.theia.onProgress((p) => {
      if (!mounted) return;
      if (p.done || p.pct >= 100) { setJob(null); setIndexLive(null); void refresh(); }
      // The clock belongs to the JOB, not to the event: a push arriving for a
      // job already on screen must not restart it, and a job seeded from a
      // reloaded window starts counting from the moment we first saw it.
      else setJob(prev => ({ ...p, startedAt: prev?.kind === p.kind ? prev.startedAt : Date.now() }));
    });
    const offIndex = window.mnemo.theia.onIndexProgress((p) => {
      if (mounted) setIndexLive(p as typeof indexLive);
    });
    return () => { mounted = false; offProgress(); offIndex(); };
  }, [refresh]);

  // A one-second heartbeat, alive only while a job is. Without it the elapsed
  // clock would only advance when a progress push happened to arrive — which
  // is precisely the moment it is needed and precisely when pushes are dull.
  // Keyed on WHETHER a job runs, never on the job object: that object is
  // replaced by every progress push, and a timer torn down every 1.5 s is a
  // timer that never gets to tick.
  const jobActive = job !== null;
  useEffect(() => {
    if (!jobActive) return;
    const timer = setInterval(() => setClockTick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [jobActive]);

  const toggleEnabled = async () => {
    if (!status) return;
    setErr(null);
    const res = await window.mnemo.theia.setEnabled(!status.config.enabled);
    if (!res?.success) setErr(res?.error ?? 'toggle-failed');
    await refresh();
  };

  const toggleDocImages = async () => {
    if (!status) return;
    setErr(null);
    const res = await window.mnemo.theia.setDocImages(!status.config.extractDocImages);
    if (!res?.success) setErr(res?.error ?? 'toggle-failed');
    await refresh();
  };

  const pickRmbg = async (model: 'lite' | 'hq') => {
    if (!status || status.config.rmbgModel === model) return;
    setErr(null);
    const res = await window.mnemo.theia.setRmbgModel(model);
    if (!res?.success) setErr(res?.error ?? 'rmbg-model-failed');
    await refresh();
  };

  const runJob = async (kind: JobKind) => {
    setErr(null); setJob({ kind, pct: 0, startedAt: Date.now() });
    // The pass summary is NOT captured here: main remembers its last completed
    // pass (auto or manual) and status carries it — one truth, no local mirror
    // that only ever saw this button's passes.
    let res: { success?: boolean; error?: string } | undefined;
    try {
      res = kind === 'index' ? await window.mnemo.theia.runIndex()
        : kind === 'install' ? await window.mnemo.theia.install()
        : kind === 'gpu' ? await window.mnemo.theia.upgradeGpu()
        : kind === 'upscaler' ? await window.mnemo.theia.downloadUpscaler()
        : kind === 'depth' ? await window.mnemo.theia.downloadDepth()
        : await window.mnemo.theia.downloadModel();
    } catch (e) {
      // A bridge that throws instead of answering must not leave the row frozen on its bar.
      console.error(`[theia] ${kind} did not answer:`, e);
      res = { success: false, error: e instanceof Error ? e.message : String(e) };
    }
    setJob(null);
    if (!res?.success) setErr(res?.error === 'ALREADY_RUNNING' ? t('theia.busy') : (res?.error ?? `${kind}-failed`));
    setIndexLive(null);
    await refresh();
  };

  const pickTab = (next: ImagesTab) => { setTab(next); writeImagesTab(next); };

  const engineReady = status?.engineReady === true;

  const readyChip = (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, flexShrink: 0, color: 'var(--accent-success-text, #7dd3a0)' }}>
      <Check size={14} /> {t('theia.ready')}
    </span>
  );

  /**
   * One line of a card: an icon, a short title, at most one line under it,
   * and on the right either « ready », the button that does it, or — before
   * the engine exists — the button that installs the engine, never a button
   * that cannot work.
   */
  const row = (o: {
    icon: ReactNode; title: string; sub?: ReactNode; hint?: string; done: boolean;
    action: { label: string; kind: JobKind } | null;
  }) => {
    const active = job !== null && o.action !== null && job.kind === o.action.kind;
    const blocked = !engineReady && o.action?.kind !== 'install';
    const installing = job?.kind === 'install';
    return (
      <div title={o.hint} style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <span style={{ flexShrink: 0, color: o.done ? 'var(--accent-success-text, #7dd3a0)' : 'var(--text-muted)' }}>{o.icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{o.title}</div>
          {o.sub && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, lineHeight: 1.4 }}>{o.sub}</div>}
        </div>
        {o.done ? readyChip
          : blocked
            // 2026-11-14 (images-memory-three-steps): « Image engine required »
            // was a dead end next to the switch that had just turned on. The
            // row now installs the engine itself (the same job as the engine
            // card above), and shows that job's stage while it runs.
            ? (
              <button
                onClick={() => { if (!job) void runJob('install'); }}
                disabled={job !== null}
                data-testid="theia-row-install-engine"
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, flexShrink: 0,
                  cursor: job ? 'default' : 'pointer', fontSize: 12,
                  background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                }}
              >
                {installing ? <Loader2 size={13} className="mnemo-spin" /> : <Download size={13} />}
                {installing ? `${stageLabel(job?.stage)} ${job?.pct ?? 0}%` : t('theia.installEngine')}
              </button>
            )
            : o.action && (
              <button
                onClick={() => { if (!job && o.action) void runJob(o.action.kind); }}
                disabled={job !== null}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, flexShrink: 0,
                  cursor: job ? 'default' : 'pointer', fontSize: 11.5,
                  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                }}
              >
                {active ? <Loader2 size={13} className="mnemo-spin" />
                  : o.action.kind === 'index' ? <RefreshCw size={13} />
                  : o.action.kind === 'gpu' ? <Zap size={13} />
                  : <Download size={13} />}
                {active
                  ? (o.action.kind === 'install' || o.action.kind === 'gpu' ? `${stageLabel(job?.stage)} ${job?.pct ?? 0}%` : `${job?.pct ?? 0}%`)
                  : o.action.label}
              </button>
            )}
      </div>
    );
  };

  /** The running job's bar, under the card that started it, with bytes, rate and a clock. */
  const barFor = (card: ReturnType<typeof jobCard>) => job && jobCard(job.kind) === card && (
    <div>
      <div style={{ height: 5, borderRadius: 3, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${job.pct}%`, borderRadius: 3, background: 'var(--accent-violet, #7c4dff)', transition: 'width 0.3s ease' }} />
      </div>
      {/* Bytes, rate, clock. The percentage above can be honest and still look
          dead for a minute at a time on a slow link — this line is what tells
          "slow" from "stuck". */}
      {(() => {
        const line = downloadLine(job, Date.now() - job.startedAt, t);
        return line && (
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 5, fontVariantNumeric: 'tabular-nums' }}>
            {line}
          </div>
        );
      })()}
    </div>
  );

  /** One tab's panel: mounted always, shown only when its tab is picked. */
  const panel = (id: ImagesTab, cards: ReactNode) => (
    <SettingsTabPanel idPrefix="images" id={id} active={tab === id}>{cards}</SettingsTabPanel>
  );

  /** What the index pass did last, or is doing — main's one truth, so an AUTO
   *  pass (boot, ingest, recall kick) reads exactly like a manual one. */
  const indexState = (s: TheiaStatusData): ReactNode => {
    // The index pass has no total upfront (the selector drains until dry):
    // the LIVE count, never a fabricated percentage.
    if (indexLive) {
      return (
        <>
          {indexLive.vaultName} · {indexLive.derived} {t('theia.derivedCount')}
          {/* Measured pass total (pre-counted debt) → an honest global %. */}
          {typeof indexLive.total === 'number' && indexLive.total > 0 && typeof indexLive.done === 'number' && (
            <> · {indexLive.done}/{indexLive.total} ({Math.min(99, Math.round((indexLive.done / indexLive.total) * 100))}%)</>
          )}
          {indexLive.failed > 0 && <span style={{ color: 'var(--accent-warning-text, #e0a030)' }}> · {indexLive.failed} {t('theia.failedCount')}</span>}
        </>
      );
    }
    if (s.indexRunning) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Loader2 size={12} className="mnemo-spin" /> {t('theia.indexInFlight')}
        </span>
      );
    }
    if (s.indexScheduled) return t('theia.indexScheduled');
    if (!s.lastPass) return t('theia.noPassYet');
    return (
      <>
        {t('theia.lastIndex')} {fmtPassAt(s.lastPass.at)} · {s.lastPass.derived} {t('theia.derivedCount')}
        {s.lastPass.auxRefreshed > 0 && <> · {s.lastPass.auxRefreshed} {t('theia.auxRefreshedCount')}</>}
        {s.lastPass.failed > 0 && <> · {s.lastPass.failed} {t('theia.failedCount')}</>}
        {s.lastPass.skippedMissingFile > 0 && <> · {s.lastPass.skippedMissingFile} {t('theia.missingCount')}</>}
        {/* A pass that DIED mid-way already carried its reason over the wire
            (theiaIndexer, M7). Without this its counters were read as a
            normal, quieter success. */}
        {s.lastPass.error && (
          <span data-testid="theia-last-pass-error" style={{ color: 'var(--accent-warning-text, #e0a030)' }}>
            {' '}· {t('theia.lastIndexFailed')} {s.lastPass.error}
          </span>
        )}
      </>
    );
  };

  const renderReady = (s: TheiaStatusData) => {
    // The GPU row: shown only when a CUDA GPU exists and the engine is not on
    // it yet. The optional chain guards a dev-HMR renderer ahead of its main.
    const gpuName = s.gpu?.gpuName ?? 'NVIDIA';
    const offerGpu = engineReady && s.gpu?.gpuDetected === true && s.gpu.venvOnGpu !== true;
    const rmbgModel = s.config.rmbgModel ?? 'lite';

    return (
      <>
        <SettingsCard title={t('theia.engineTitle')} aside={engineReady ? readyChip : undefined}>
          {engineReady
            ? <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {s.gpu?.venvOnGpu ? t('theia.engine.onGpu').replace('{name}', gpuName) : t('theia.engine.onCpu')}
              </div>
            : row({ icon: <Wrench size={16} />, title: t('theia.engineSub'), done: false, action: { label: t('theia.install'), kind: 'install' } })}
          {offerGpu && row({
            icon: <Zap size={16} />,
            title: t('theia.gpu.rowTitle').replace('{name}', gpuName),
            sub: t(s.gpu.wheelsPresent ? 'theia.gpu.rowSubReuse' : 'theia.gpu.rowSubDownload'),
            done: false,
            action: { label: t('theia.gpu.switch'), kind: 'gpu' },
          })}
          {barFor('engine')}
        </SettingsCard>

        <SettingsTabs
          tabs={IMAGES_TABS}
          active={tab}
          onPick={pickTab}
          idPrefix="images"
          label={t('theia.tab.label')}
          tabLabel={id => t(`theia.tab.${id}`)}
          icons={TAB_ICON}
        />

        {err && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-hover, #ff6666)' }}>⚠ {err}</div>}

        {panel('memory', <>
          <SettingsCard title={t('theia.card.memory')}>
            <Toggle
              label={t('theia.enableLabel')}
              sub={t('theia.enableSub')}
              on={s.config.enabled}
              onToggle={() => { void toggleEnabled(); }}
            />
            {s.config.enabled && row({
              icon: <Eye size={16} />, title: t('theia.modelTitle'), sub: t('theia.modelSub'),
              done: s.modelReady, action: { label: t('theia.download'), kind: 'download' },
            })}
            {s.config.enabled && engineReady && s.modelReady && row({
              icon: <Images size={16} />, title: t('theia.indexTitle'), hint: t('theia.indexAuto'),
              sub: indexState(s), done: false, action: { label: t('theia.indexNow'), kind: 'index' },
            })}
            {barFor('memory')}
          </SettingsCard>

          {/* [DOC-IMAGES] (doc 86 §19) Its own switch, because it is its own
              act: this one writes real files into the human's folders. */}
          <SettingsCard title={t('theia.docImages.section')}>
            <Toggle
              label={t('theia.docImages.label')}
              sub={t('theia.docImages.sub')}
              on={s.config.extractDocImages === true}
              onToggle={() => { void toggleDocImages(); }}
            />
            {s.config.extractDocImages && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>{t('theia.docImages.backfillNote')}</div>
            )}
          </SettingsCard>
        </>)}

        {panel('tools', <>
          {/* Background removal (doc 86 §17): works with the engine alone, the
              image memory switch has nothing to do with it. */}
          <SettingsCard title={t('theia.rmbg.section')}>
            <div role="radiogroup" aria-label={t('theia.rmbg.section')} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(['lite', 'hq'] as const).map((m) => {
                const selected = rmbgModel === m;
                const ready = s.rmbgReady?.[m] === true;
                return (
                  <button
                    key={m}
                    role="radio"
                    aria-checked={selected}
                    onClick={() => { void pickRmbg(m); }}
                    style={{
                      flex: '1 1 160px', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left',
                      padding: '10px 12px', borderRadius: 10, cursor: 'pointer', background: 'var(--bg-void, rgba(0,0,0,0.18))',
                      border: selected ? '1.5px solid var(--accent-violet, #7c4dff)' : '1.5px solid var(--border-subtle)',
                    }}
                  >
                    <Scissors size={15} style={{ flexShrink: 0, color: selected ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)' }} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 12.5, color: 'var(--text-primary)', fontWeight: 500 }}>{t(`theia.rmbg.${m}`)}</span>
                      <span style={{ display: 'block', fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                        {t(`theia.rmbg.${m}Sub`)} · {ready ? t('theia.ready') : t('theia.rmbg.firstUse')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div title={t('theia.rmbg.noteHint')} style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {engineReady ? t('theia.rmbg.note') : t('theia.engineRequired')}
            </div>
            {barFor('rmbg')}
          </SettingsCard>

          {/* The phrase matte (doc 189): its own engine, installed and turned on
              from here. It does not need the image engine above. */}
          <PhraseMatteCard />

          {/* Enlarging pictures (doc 88): its own install, from here, because
              any part of the app may use it (Tony, 2026-10-09), never from a
              cartridge. The size is on the button. */}
          <SettingsCard title={t('theia.upscaler.section')}>
            {row({
              icon: <Maximize2 size={16} />, title: t('theia.upscaler.title'), sub: t('theia.upscaler.sub'),
              done: s.upscalerReady === true, action: { label: t('theia.upscaler.download'), kind: 'upscaler' },
            })}
            {barFor('upscaler')}
          </SettingsCard>

          {/* Reading a picture's depth (doc 163, the décor in relief): the same
              kind of install as the upscaler, never from a cartridge. */}
          <SettingsCard title={t('theia.depth.section')}>
            {row({
              icon: <Layers size={16} />, title: t('theia.depth.title'), sub: t('theia.depth.sub'),
              done: s.depthReady === true, action: { label: t('theia.depth.download'), kind: 'depth' },
            })}
            {barFor('depth')}
          </SettingsCard>
        </>)}

        {/* Local image GENERATION (doc 92 §L9). The same panel the studio
            shows, because it answers the same question and a second copy would
            drift. It borrows the engine's Python: before that, nothing to
            install into. */}
        {panel('create', (<>
          {/* How a picture asked for in words is drawn (the chat's and the orb's
              image card). Read again whenever the panel below changes a model. */}
          <ImageDefaultCard reloadKey={localTick} />
          <SettingsCard wide title={t('imageStudio.localSection')}>
            {engineReady
              ? <LocalEnginePanel onChanged={onLocalChanged} />
              // 2026-11-14 (images-generation-key-pointer): the card above
              // sends people HERE; « Image engine required » alone was a dead
              // end. The row installs the engine, like every row of the page.
              : row({ icon: <Sparkles size={16} />, title: t('theia.engineRequired'), done: false, action: null })}
          </SettingsCard>
        </>))}
      </>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader title={t('theia.title')} subtitle={t('theia.subtitle')} />

      {/* The ∞ loader, like every other settings page and like the Suspense
          fallback that shows while this module itself loads. */}
      {loadState === 'loading' && <SettingsLoader label={t('theia.loading')} />}
      {loadState === 'error' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderRadius: 12, fontSize: 12.5,
          background: 'var(--bg-surface)', border: '1.5px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
          <span>{t('theia.loadError')}</span>
          <button
            onClick={() => { setLoadState('loading'); void refresh(); }}
            style={{ padding: '5px 12px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
              background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            {t('theia.retry')}
          </button>
        </div>
      )}

      {loadState === 'ready' && status && renderReady(status)}
    </div>
  );
}
