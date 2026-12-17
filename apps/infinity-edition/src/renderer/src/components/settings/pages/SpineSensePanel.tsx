// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineSensePanel — the door to the LLM spine sort, for a human.
 *
 * The sorter has existed since doc 43 and was reachable ONLY from a cartridge:
 * `spine:llmScan:*` was registered in main and exposed on the preload, and no
 * screen in the app ever called it. So conversational memory piled up in the
 * unsorted SESSION bucket and nothing a person could click would move it.
 *
 * No new IPC: this reads `conversation:listVaults` for the vault list,
 * `vault:spineStats` for how much is actually unsorted, and drives the three
 * existing scan channels.
 *
 * What it refuses to do:
 *   - start blind. The button says how many memories it will read and that it
 *     calls a model, because the call is metered and the human pays it.
 *   - report a success that moved nothing. `refused` and its reasons are shown
 *     next to `updated` — a run that sorted zero rows and a bucket that was
 *     already clean are two different things.
 *   - claim work is happening. It shows counts the engine reported, never a
 *     "working…" that nothing can prove.
 *
 * Handles loading / error / data; strings via t(); the poll is cleaned up.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsLoader } from '../SettingsLoader';
import { panelCard as card, panelBtn as btn, panelField as field } from '../panelStyles';
import { spineDisplayName } from '../../../lib/spineColors';
import { labelVaults, groupVaults, needsAppNames, vaultKind, VAULT_KINDS, type VaultRow } from './spine/topicStudioModel';
import { readAppNames } from '../../../lib/appNames';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { SpineSortModelLine } from './spine/SpineSortModelLine';

/** Vaults counted, biggest first, while choosing the default: a bound on the IPC calls of one load. */
const DEFAULT_PROBES = 8;


/** The bucket the scanner reads. Mirrors runLlmSpineScan's `sourceSpine` default. */
const UNSORTED_SPINE = 'SESSION';

/** Ties the label to its select — one panel, so a constant id is enough. */
const VAULT_SELECT_ID = 'spine-sense-vault';

/**
 * How often the job is polled, in ms.
 *
 * Two cadences on purpose. A live job needs a tight one to move its counters,
 * but the idle case is the one that lasts: the Settings page can sit open for
 * hours, and a fixed 1.2s tick would keep waking the main process forever for a
 * snapshot that is null. The slow tick still exists because a scan can be
 * started from somewhere else (a cartridge, Dream State) and this panel must
 * notice rather than show a stale nothing.
 */
const POLL_RUNNING_MS = 1200;
const POLL_IDLE_MS = 10_000;


export default function SpineSensePanel({ onDone, embedded = false }: { onDone?: () => void; embedded?: boolean }) {
  const { t } = useI18n();
  const [vaults, setVaults] = useState<VaultRow[]>([]);
  const [appNames, setAppNames] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string>('');
  /** The pick as the async default-chooser reads it, without depending on it. */
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  /** Unsorted rows in the SELECTED vault, or null when not measured yet. */
  const [unsorted, setUnsorted] = useState<number | null>(null);
  const [job, setJob] = useState<SpineLlmScanSnapshot | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** True once a finished run has been reported, so the tree can be refreshed once. */
  const reportedRef = useRef(false);
  /** False once the panel is gone: the default-chooser stops counting vaults for a screen nobody sees. */
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // ── Vault list (ACTIVE only: the handler refuses anything else) ───────────
  const loadVaults = useCallback(async () => {
    try {
      const res = await withDeadlineCode(window.mnemo.conversation.listVaults(), 'SENSE_TIMEOUT');
      if (!aliveRef.current) return;
      if (!res?.success) { setLoadState('error'); return; }
      const rows = (res.vaults ?? []).filter(v => v.state === 'ACTIVE');
      // Read before the list is shown, so the selector never flashes the raw folder names.
      const names = needsAppNames(rows) ? await readAppNames('SpineSense') : {};
      if (!aliveRef.current) return;
      // Shown by group (vaultGroups below); the default is chosen in its own order,
      // since on 18/10 the first ACTIVE vault in mount order was an empty app sandbox.
      const active = rows;
      setAppNames(names);
      setVaults(active);
      setLoadState('ready');
      if (active.length === 0) { setSelected(''); return; }
      await chooseDefaultVault(active, { selectedRef, setSelected, aliveRef });
    } catch (err) {
      console.warn('[SpineSense] vault list failed:', err);
      setLoadState('error');
    }
  }, []);

  useEffect(() => { void loadVaults(); }, [loadVaults]);
  const vaultGroups = useMemo(() => groupVaults(labelVaults(vaults, appNames)), [vaults, appNames]);

  // ── How much is actually unsorted in the selected vault ───────────────────
  useEffect(() => watchUnsorted(selected, setUnsorted), [selected, job?.running]);

  // ── Poll the job. A scan may already be running (a cartridge, Dream State) ─
  //
  // The interval is re-created when the cadence changes, which is exactly twice
  // per run (idle → running → idle), so the effect re-runs on `polling` and not
  // on every snapshot: keying it on `job` would tear down and rebuild the timer
  // on every tick.
  const polling = job?.running === true ? POLL_RUNNING_MS : POLL_IDLE_MS;
  useEffect(() => pollJob(polling, setJob), [polling]);

  // A finished run changes the taxonomy, so the tree above is stale.
  useEffect(() => {
    if (job && !job.running && !reportedRef.current) {
      reportedRef.current = true;
      onDone?.();
    }
    if (job?.running) reportedRef.current = false;
  }, [job, onDone]);

  const start = async () => {
    setActionError(null);
    setBusy(true);
    const vault = vaults.find(v => v.id === selected);
    const res = await window.mnemo.spineStudio.llmScanStart({ vault: vault?.name ?? '' });
    if (!res?.success) setActionError(res?.error ?? t('spineStudio.sense.startFailed'));
    setBusy(false);
  };

  const stop = async () => {
    setActionError(null);
    setBusy(true);
    const res = await window.mnemo.spineStudio.llmScanStop();
    if (!res?.success) setActionError(res?.error ?? t('spineStudio.sense.stopFailed'));
    setBusy(false);
  };

  if (loadState === 'loading') {
    return <div style={{ ...card, marginTop: '16px' }}><SettingsLoader compact label={t('spineStudio.sense.loading')} /></div>;
  }
  if (loadState === 'error') {
    return (
      <div style={{ ...card, marginTop: '16px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{t('spineStudio.sense.loadError')}</span>
        <button style={btn} onClick={() => { setLoadState('loading'); void loadVaults(); }}>{t('spineStudio.retry')}</button>
      </div>
    );
  }

  const { running, runningElsewhere, stats, pct } = jobView(job, vaults, selected);

  return (
    <div style={{ ...card, marginTop: embedded ? 0 : '16px' }}>
      {/* Inside a fold, the fold's own header already says the title. */}
      {!embedded && <h2 style={{ fontSize: '16px', fontWeight: 500, margin: '0 0 4px' }}>{t('spineStudio.sense.title')}</h2>}
      <p style={{ color: 'var(--text-muted)', margin: '0 0 14px', fontSize: '13px' }}>{t('spineStudio.sense.subtitle')}</p>

      {vaults.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{t('spineStudio.sense.noVault')}</div>
      ) : (
        <>
          {senseControls({ t, selected, running, setSelected, vaultGroups, unsorted, busy, start, stop })}

          {/* What the button will read. `—` when nobody has measured it yet:
              a 0 here would be a claim that the bucket is empty.
              2026-11-14 (SPINE-10): these lines say what a click costs: 12 px, secondary colour. */}
          <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
            {t('spineStudio.sense.unsorted')
              .replace('{count}', unsorted === null ? '—' : String(unsorted))
              .replace('{spine}', spineDisplayName(UNSORTED_SPINE, t))}
          </div>
          {/* The call is metered and the human pays it — say so before, not after. */}
          <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-secondary)' }}>
            {t('spineStudio.sense.cost')}
          </div>
          {/* SPINE-9: which model « the chosen model » is, local or cloud, and where it is chosen. */}
          <SpineSortModelLine t={t} style={{ display: 'block', marginTop: '4px', fontSize: '12px', color: 'var(--text-secondary)' }} />

          {runningElsewhere && (
            <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {t('spineStudio.sense.busyElsewhere').replace('{vault}', job?.vault ?? '')}
            </div>
          )}

          {actionError && (
            <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--accent-danger)' }}>
              {actionError}
            </div>
          )}

          {stats && jobStats({ t, running, job, stats, pct })}
        </>
      )}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** What the vault select and its buttons read. */
interface ControlsCtx {
  t: Translate;
  selected: string;
  running: boolean;
  setSelected: Dispatch<SetStateAction<string>>;
  vaultGroups: ReturnType<typeof groupVaults<VaultRow>>;
  unsorted: number | null;
  busy: boolean;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

/**
 * Kept if still there. Otherwise the vault that HAS conversation memory to
 * sort, biggest first; one with none at all is never preferred over one with some.
 */
async function chooseDefaultVault(
  active: VaultRow[],
  d: { selectedRef: MutableRefObject<string>; setSelected: Dispatch<SetStateAction<string>>; aliveRef: MutableRefObject<boolean> },
): Promise<void> {
  const { selectedRef, setSelected, aliveRef } = d;
  const kept = selectedRef.current;
  if (kept && active.some(v => v.id === kept)) return;
  setSelected('');
  // A Memory Pack is never the default: it holds public knowledge, no conversation to sort.
  const order = active
    .filter(v => vaultKind(v) !== 'packs')
    .sort((a, b) => VAULT_KINDS.indexOf(vaultKind(a)) - VAULT_KINDS.indexOf(vaultKind(b)) || (b.chronicleCount ?? 0) - (a.chronicleCount ?? 0));
  for (const v of order.filter(x => (x.chronicleCount ?? 0) > 0).slice(0, DEFAULT_PROBES)) {
    try {
      const stats = await withDeadlineCode(window.mnemo.vault.spineStats(v.id), 'SENSE_TIMEOUT');
      if (!aliveRef.current) return;
      const n = stats?.success ? (stats.stats ?? []).find(s => s.spine_type === UNSORTED_SPINE)?.total ?? 0 : 0;
      if (n > 0) { setSelected(prev => prev || v.id); return; }
    } catch (err) {
      console.warn('[SpineSense] could not count a vault while choosing the default:', err);
    }
  }
  // Nothing to sort anywhere: the first of the person's vaults, still never an empty sandbox first.
  setSelected(prev => prev || order[0]?.id || '');
}

/** Reads how much is unsorted in the selected vault; returns the cleanup that drops a late answer. */
function watchUnsorted(selected: string, setUnsorted: Dispatch<SetStateAction<number | null>>): (() => void) | undefined {
  let cancelled = false;
  if (!selected) { setUnsorted(null); return; }
  // Absent, not zero: until spineStats answers, nobody has measured it.
  setUnsorted(null);
  void (async () => {
    try {
      const res = await window.mnemo.vault.spineStats(selected);
      if (cancelled) return;
      if (!res?.success) { setUnsorted(null); return; }
      const row = (res.stats ?? []).find(s => s.spine_type === UNSORTED_SPINE);
      setUnsorted(row?.total ?? 0);
    } catch {
      if (!cancelled) setUnsorted(null);
    }
  })();
  return () => { cancelled = true; };
}

/** Polls the job at this cadence; returns the cleanup that stops it. */
function pollJob(polling: number, setJob: Dispatch<SetStateAction<SpineLlmScanSnapshot | null>>): () => void {
  let alive = true;
  const tick = async () => {
    try {
      const res = await window.mnemo.spineStudio.llmScanStatus();
      if (!alive) return;
      setJob(res?.success ? (res.data ?? null) : null);
    } catch {
      // A status poll that fails must not blank a job the engine is running —
      // leave the last snapshot and let the next tick correct it.
    }
  };
  void tick();
  const id = window.setInterval(() => { void tick(); }, polling);
  return () => { alive = false; window.clearInterval(id); };
}

/** Whether the job runs, here or elsewhere, and its stats with their percentage. */
function jobView(job: SpineLlmScanSnapshot | null, vaults: VaultRow[], selected: string) {
  const running = job?.running === true;
  const runningElsewhere = running && job?.vault !== vaults.find(v => v.id === selected)?.name;
  const stats = job?.stats;
  const pct = stats && stats.total > 0 ? Math.round((stats.scanned / stats.total) * 100) : null;
  return { running, runningElsewhere, stats, pct };
}

/** The vault select, then the start or the stop. */
function senseControls(c: ControlsCtx): JSX.Element {
  const { t, selected, running, setSelected, vaultGroups, unsorted, busy, start, stop } = c;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
      <label htmlFor={VAULT_SELECT_ID} style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
        {t('spineStudio.sense.vault')}
      </label>
      <select
        id={VAULT_SELECT_ID}
        style={{ ...field, minWidth: '160px' }}
        value={selected}
        disabled={running}
        onChange={e => setSelected(e.target.value)}
      >
        {!selected && <option value="">{t('spineTopics.pickVault')}</option>}
        {vaultGroups.map(g => (
          <optgroup key={g.kind} label={t(`spineTopics.group.${g.kind}`)}>
            {g.vaults.map(({ vault: v, label }) => <option key={v.id} value={v.id}>{label}</option>)}
          </optgroup>
        ))}
      </select>

      {!running && (
        <button
          style={{ ...btn, opacity: !unsorted || busy ? 0.5 : 1, cursor: !unsorted || busy ? 'default' : 'pointer' }}
          disabled={!unsorted || busy}
          onClick={() => { void start(); }}
        >
          {busy
            ? <Loader2 size={11} className="mnemo-spin" />
            : t('spineStudio.sense.start').replace('{count}', String(unsorted ?? 0))}
        </button>
      )}
      {running && (
        <button style={btn} disabled={busy} onClick={() => { void stop(); }}>
          {t('spineStudio.sense.stop')}
        </button>
      )}
    </div>
  );
}

/** What the job reported: progress or result, what was left, what it created, what failed. */
function jobStats(c: { t: Translate; running: boolean; job: SpineLlmScanSnapshot | null; stats: SpineLlmScanSnapshot['stats']; pct: number | null }): JSX.Element {
  const { t, running, job, stats, pct } = c;
  return (
    <div style={{
      marginTop: '12px', padding: '9px 11px', borderRadius: '8px',
      background: 'var(--bg-void)', fontSize: '12px', lineHeight: 1.7,
      color: 'var(--text-secondary)',
    }}>
      <div>
        {t(running ? 'spineStudio.sense.progress' : 'spineStudio.sense.result')
          .replace('{vault}', job?.vault ?? '')
          .replace('{scanned}', String(stats.scanned))
          .replace('{total}', String(stats.total))
          .replace('{pct}', pct === null ? '—' : String(pct))
          .replace('{updated}', String(stats.updated))}
      </div>
      {/* 🚨 The number that stops "done" from meaning "sorted". */}
      <div>
        {t('spineStudio.sense.refused').replace('{count}', String(stats.refused))}
      </div>
      {stats.createdSubspines.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '3px' }}>
          {stats.createdSubspines.map(id => (
            <span key={id} style={{
              fontSize: '12px', padding: '1px 7px', borderRadius: '8px',
              border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
            }} title={id}>{spineDisplayName(id, t)}</span>
          ))}
        </div>
      )}
      {/* Left in the bucket, never shown to the model: the person filed them (doc 161 §13). */}
      {stats.declared > 0 && (
        <div>{t('spineStudio.sense.declared').replace('{count}', String(stats.declared))}</div>
      )}
      {stats.failedBatches > 0 && (
        <div>{t('spineStudio.sense.failedBatches').replace('{count}', String(stats.failedBatches))}</div>
      )}
      {stats.refusedExamples.length > 0 && (
        <ul style={{ margin: '4px 0 0', paddingLeft: '16px', color: 'var(--text-muted)' }}>
          {stats.refusedExamples.map((r, i) => <li key={i}>{r}</li>)}
        </ul>
      )}
      {job?.error && (
        <div style={{ color: 'var(--accent-danger)', marginTop: '3px' }}>{job.error}</div>
      )}
    </div>
  );
}
