// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalEnginePanel — turning "on this machine" from a greyed row into a door.
 *
 * The local route is unavailable for three different reasons and they are not
 * interchangeable: no Python environment at all, an environment without
 * diffusers, or an engine with no weights on disk. Each one has a different
 * next step, so each one gets its own button rather than a shared "not
 * available".
 *
 * Sizes and fit are said BEFORE the download, never after: a 7 GB model on a
 * machine that will run it at one minute per picture is a choice the human is
 * entitled to make with the numbers in front of them.
 *
 * Two hosts: the Settings page, where it is one section of a scrolling page and
 * shows everything, and the studio, where it is a door beside the board and
 * FOLDS. Sixteen model rows with no ceiling pushed the board and the prompt bar
 * clean out of the widget (field 2026-08-28): a settings list had eaten the
 * tool it belonged to. The fold and the ceiling are the studio's alone —
 * `collapsible` — because a panel that scrolls inside a page that scrolls is
 * the opposite problem.
 *
 * 🚨 A download outlives this panel, so the panel does NOT own its state. Which
 * job is running and which one died are read back from the host on every mount
 * (`activeJob`, `lastFailure`), because a download of gigabytes is exactly the
 * thing a person walks away from. Keeping it here meant a job at 40 % came back
 * as an untouched Download button, and a job that DIED came back as the same
 * button — the failure had landed on a component that no longer existed.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, ChevronDown } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsLoader } from '../../settings/SettingsLoader';
import LocalEngineBody from './LocalEngineBody';
import LocalEngineMemoryChip from './LocalEngineMemoryChip';
import { FIT_RANK, SORTS, type Catalogue, type SortMode } from './localModels';
import { panelStyle, foldHeaderStyle, foldToggleStyle, cappedStyle, foldBodyStyle, statusRowStyle, retryBtnStyle } from './LocalEnginePanel.styles';
import { withCeiling, STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT } from './callCeiling';


/**
 * The order the categories are read in, and their headings.
 *
 * Browsing is by INTENTION: someone who wants a manga panel does not care that
 * the photographic model is bigger. A category with nothing under it is not
 * rendered at all, because an empty heading reads as a broken filter.
 */
/**
 * How the list is ordered.
 *
 * 'category' is the default because browsing is by intention. The other three
 * answer a question the categories cannot: what will this machine actually run,
 * what finishes soonest, what draws best. Each one FLATTENS the list, because a
 * sort that still groups is not a sort.
 */

const SORT_KEY = 'mnemo_studio_model_sort';
const FOLD_KEY = 'mnemo_studio_local_open';
/**
 * How often the memory gauge asks, while the panel is open.
 *
 * Cheap on purpose: the channel answers from nothing when the sidecar is cold
 * and writes one JSON line to it when it is already up. It never spawns it.
 */
const MEMORY_POLL_MS = 8_000;






export default function LocalEnginePanel({ onChanged, collapsible = false }: {
  onChanged: () => void;
  /** Fold into one line and cap the list. The studio does; the page does not. */
  collapsible?: boolean;
}) {
  const { t } = useI18n();
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // null = a job with no measurable percent (unknown total): the row shows the
  // stage and a spinner, never 0 % (D18).
  const [pct, setPct] = useState<number | null>(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** Something that WENT RIGHT and is worth a line. Never shown in red. */
  const [notice, setNotice] = useState<string | null>(null);
  const [source, setSource] = useState('');
  // null = never chosen, so the panel decides for itself below.
  const [folded, setFolded] = useState<boolean | null>(() => {
    try {
      const raw = window.localStorage.getItem(FOLD_KEY);
      return raw === 'open' ? false : raw === 'closed' ? true : null;
    } catch {
      return null;
    }
  });
  // What the engine is costing right now. null until the first answer: an
  // unknown must not render as "0 MB in memory".
  const [memory, setMemory] = useState<{
    running: boolean; loaded: boolean | null; residentMb: number | null;
  } | null>(null);
  const [releasing, setReleasing] = useState(false);
  /** Which model is one click away from deletion. Nothing is armed by default. */
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [sort, setSort] = useState<SortMode>(() => {
    try {
      const stored = window.localStorage.getItem(SORT_KEY);
      return SORTS.some(x => x.id === stored) ? (stored as SortMode) : 'category';
    } catch {
      return 'category';
    }
  });

  const load = useCallback(async function loadImpl(alive: () => boolean = () => true) {
    try {
      const res = await withCeiling(window.mnemo.forge.catalogue(), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      if (!alive()) return;
      if (res?.success && res.data) {
        const data = res.data as Catalogue;
        setCat(data);
        // The host is the authority on what is running. Adopting its job here
        // is what makes leaving the studio and coming back harmless.
        const job = data.activeJob;
        setBusy(job ? (job.kind === 'deps' ? 'deps' : job.modelId) : null);
        setPct(job ? job.pct : 0);
        setStage(job?.stage ?? '');
        // A job nobody is watching can still have died. A MODEL failure is
        // shown on its own row — one of sixteen — because a banner saying
        // "terminated" over a list leaves the human hunting for which one. The
        // banner keeps what has no row of its own: the install.
        const orphan = !job && data.lastFailure?.kind !== 'model' ? data.lastFailure?.error : null;
        setError(prev => (job ? null : (orphan ?? (data.lastFailure ? null : prev))));
      } else setError(res?.error ?? 'FAILED');
    } catch (err) {
      console.error('[STUDIO] forge catalogue failed:', err);
      if (alive()) setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // The page it sits on is navigated away from mid-request routinely; the reply
  // must not land on a component that is gone (rule 10, the same `mounted`
  // guard the page itself uses).
  useEffect(() => {
    let mounted = true;
    void load(() => mounted);
    return () => { mounted = false; };
  }, [load]);

  // Progress arrives on its own channel. Without the cleanup, a second mount
  // would stack listeners and the bar would jump between two jobs.
  useEffect(function pollMemory() {
    const off = window.mnemo.forge.onProgress(p => {
      setPct(p.pct);
      setStage(p.stage ?? '');
      // The row that is running comes from the EVENT, not from whoever clicked:
      // the click may have happened before this panel was even mounted.
      if (!p.done) setBusy(p.kind === 'deps' ? 'deps' : (p.modelId ?? null));
      if (p.error) setError(p.error);
      if (p.done) { setBusy(null); void load(); onChanged(); }
    });
    return off;
  }, [load, onChanged]);

  /**
   * The gauge. On a timer because the pipeline also lets go BY ITSELF after ten
   * idle minutes, and a figure that only refreshes on a click would still say
   * 3.7 GB long after the memory came back.
   */
  useEffect(() => {
    let mounted = true;
    const read = async (): Promise<void> => {
      try {
        const res = await withCeiling(window.mnemo.forge.memory(), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
        if (!mounted) return;
        setMemory(res?.success && res.data ? res.data : null);
      } catch (err) {
        // A gauge that cannot read shows nothing; it never costs the panel.
        console.warn('[STUDIO] memory read failed:', err);
        if (mounted) setMemory(null);
      }
    };
    void read();
    const timer = setInterval(() => { void read(); }, MEMORY_POLL_MS);
    return () => { mounted = false; clearInterval(timer); };
  }, []);

  const release = useCallback(async function releaseImpl() {
    setReleasing(true);
    try {
      const res = await withCeiling(window.mnemo.forge.unload(), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      if (!res?.success) setError(res?.error ?? 'FAILED');
      const after = await withCeiling(window.mnemo.forge.memory(), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      setMemory(after?.success && after.data ? after.data : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setReleasing(false);
    }
  }, []);

  /**
   * Stops the download in progress.
   *
   * 🚨 No optimistic clearing here. The host owns what is running, so the panel
   * asks and then re-reads — a spinner that vanishes before the worker has
   * actually stopped is the panel telling a story ahead of the facts.
   */
  const cancel = useCallback(async function cancelImpl() {
    try {
      const res = await withCeiling(window.mnemo.forge.cancel(), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      if (!res?.success) setError(res?.error ?? 'FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      await load();
      onChanged();
    }
  }, [load, onChanged]);

  /** Deletes a model's weights. Already confirmed by the two-click arming. */
  const deleteModel = useCallback(async function deleteModelImpl(id: string) {
    setConfirmingDelete(null);
    try {
      const res = await withCeiling(window.mnemo.forge.deleteModel(id), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      if (!res?.success) { setError(res?.error ?? 'FAILED'); return; }
      const freed = res.data?.freedBytes ?? 0;
      // Said in the numbers the human cares about: what came back, not what the
      // catalogue estimated it would.
      setNotice(t('imageStudio.localDeleted')
        .replace('{n}', (freed / 1e9).toFixed(1)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      await load();
      onChanged();
    }
  }, [load, onChanged, t]);

  const install = useCallback(async function installImpl() {
    setBusy('deps');
    setError(null);
    try {
      const res = await window.mnemo.forge.install();
      if (!res?.success) setError(res?.error ?? 'FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      // `load` re-reads the host's own job, so it clears `busy` exactly when
      // the host has really finished — never one render early.
      await load();
      onChanged();
    }
  }, [load, onChanged]);

  const download = useCallback(async function downloadImpl(id: string) {
    setBusy(id);
    setError(null);
    try {
      const res = await window.mnemo.forge.download(id);
      if (!res?.success) setError(res?.error ?? 'FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      await load();
      onChanged();
    }
  }, [load, onChanged]);

  const add = useCallback(async function addImpl() {
    const s = source.trim();
    if (!s) return;
    setError(null);
    try {
      const res = await withCeiling(window.mnemo.forge.addModel({ source: s }), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      if (!res?.success) { setError(res?.error ?? 'FAILED'); return; }
      setSource('');
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [source, load, onChanged]);

  const pickSort = useCallback((mode: SortMode) => {
    setSort(mode);
    try {
      window.localStorage.setItem(SORT_KEY, mode);
    } catch (err) {
      // A sort that forgets itself is a mild annoyance, never a failure.
      console.warn('[STUDIO] sort could not be saved:', err);
    }
  }, []);

  /** The flat list, when a sort other than the categories is chosen. */
  const sorted = useMemo(function sortRows() {
    const rows = [...(cat?.models ?? [])];
    if (sort === 'machine') {
      return rows.sort((a, b) => FIT_RANK[a.fit] - FIT_RANK[b.fit] || a.approxBytes - b.approxBytes);
    }
    if (sort === 'fast') {
      // The distilled family first, then by weight: fewer bytes is fewer
      // seconds, on any machine.
      return rows.sort((a, b) =>
        Number(b.category === 'fast') - Number(a.category === 'fast') || a.approxBytes - b.approxBytes);
    }
    if (sort === 'quality') {
      // Heaviest first, but never above something this machine cannot load.
      return rows.sort((a, b) =>
        Number(a.fit === 'tight') - Number(b.fit === 'tight') || b.approxBytes - a.approxBytes);
    }
    return rows;
  }, [cat, sort]);

  const remove = useCallback(async (id: string) => {
    try {
      await withCeiling(window.mnemo.forge.removeModel(id), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      await load();
      onChanged();
    } catch (err) {
      console.error('[STUDIO] removeModel failed:', err);
    }
  }, [load, onChanged]);

  /** What is usable right now: a catalogue weight on disk, or a model of yours. */
  const readyCount = (cat?.models.filter(m => m.ready).length ?? 0) + (cat?.custom.length ?? 0);
  // Open while there is something to DO, folded once the machine can draw —
  // until a human says otherwise, and then their choice is the answer.
  const open = !collapsible || (folded === null ? readyCount === 0 : !folded);

  const toggleFold = useCallback(function toggleFoldImpl() {
    setFolded(prev => {
      // Whatever it is showing right now, the click asks for the other one.
      const next = prev === null ? readyCount === 0 : !prev;
      try {
        window.localStorage.setItem(FOLD_KEY, next ? 'closed' : 'open');
      } catch (err) {
        // A panel that forgets it was folded is a mild annoyance, never a failure.
        console.warn('[STUDIO] fold state could not be saved:', err);
      }
      return next;
    });
  }, [readyCount]);

  /**
   * The frame both hosts share, and the fold only one of them gets.
   *
   * Wrapping rather than branching per state: the loader, the read failure and
   * the list all have to sit in the same box, or the panel changes height and
   * shape three times while it is starting up.
   */
  /**
   * What the engine is holding, and the way to hand it back.
   *
   * It rides the FOLD LINE rather than the body, because the panel spends its
   * life folded and gigabytes of RAM are exactly what you want to see without
   * unfolding anything. Shown only when a pipeline is actually loaded: a live
   * process costs a few hundred MB of torch and is not worth a control.
   */
  // `loaded === null` (D18): the server could not be asked. The chip stays —
  // releasing is harmless when nothing is loaded — and its figure is a dash,
  // because "in memory" would be a claim nobody measured either.
  const memoryChip = memory && memory.loaded !== false ? (
    <LocalEngineMemoryChip memory={memory} release={release} releasing={releasing} t={t} />
  ) : null;

  const shell = (children: ReactNode): ReactNode => {
    if (!collapsible) {
      return (
        <div style={panelStyle} data-testid="local-engine-panel">
          {memoryChip && <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{memoryChip}</div>}
          {children}
        </div>
      );
    }
    return (
      <div style={{ ...panelStyle, ...cappedStyle }} data-testid="local-engine-panel">
        {/* A row, not a button: the release control lives here too, and a
            button inside a button is not a thing the DOM allows. */}
        <div style={foldHeaderStyle}>
          <button onClick={toggleFold} aria-expanded={open} style={foldToggleStyle}>
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <span style={{ flex: 1, textAlign: 'left' }}>{t('imageStudio.localSection')}</span>
          </button>
          {/* Folded, the one fact worth a line: whether this machine can draw
              at all. WHY it cannot is already said by the route notice above,
              so it is not repeated here. */}
          {readyCount > 0 && !memoryChip && (
            <span style={{ color: 'var(--text-muted)', textTransform: 'none', letterSpacing: 0 }}>
              {t('imageStudio.localReadyCount').replace('{n}', String(readyCount))}
            </span>
          )}
          {memoryChip}
        </div>
        {open && <div style={foldBodyStyle}>{children}</div>}
      </div>
    );
  };

  // The three states this page already has a shape for (CONVENTIONS rule 11).
  // 🪤 This used to render `t('imageStudio.drawing')` — "Drawing…" — as its
  // loading label, on a settings page, for a list of models. It also showed an
  // error in the same place as the wait, with no way out of it.
  if (!cat && !error) {
    // The house loader, at section density: this is a panel inside a page.
    return shell(<SettingsLoader compact label={t('imageStudio.localLoading')} />);
  }
  if (!cat) {
    return shell(
      <div style={statusRowStyle}>
        <span style={{ flex: 1 }}>{t('imageStudio.localLoadError')}</span>
        <button onClick={() => { setError(null); void load(); }} style={retryBtnStyle}>
          {t('theia.retry')}
        </button>
      </div>,
    );
  }


  return shell(
    <LocalEngineBody add={add} busy={busy} cancel={cancel} cat={cat} confirmingDelete={confirmingDelete} deleteModel={deleteModel} download={download} error={error} install={install} load={load} notice={notice} pct={pct} pickSort={pickSort} remove={remove} setConfirmingDelete={setConfirmingDelete} setError={setError} setNotice={setNotice} setSource={setSource} sort={sort} sorted={sorted} source={source} stage={stage} t={t} />,
  );
}
