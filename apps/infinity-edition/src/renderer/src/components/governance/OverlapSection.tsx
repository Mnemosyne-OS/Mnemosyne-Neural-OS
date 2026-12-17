// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OverlapSection — Cross-vault tracked-folder overlap resolution (Governance).
 *
 * Surfaces nested-folder overlaps (a broad vault engulfing a folder a more
 * specific vault already owns) and lets the human resolve them: AUTO sweeps all
 * (most-specific wins), or MANUAL resolves one row at a time. Resolving excludes
 * the sub-path from the broader vault and purges its duplicate chronicles — each
 * purge logged as a provenance `backup` ruling (never silent).
 *
 * 2026-11-14 (GOV-3): no purge in one click. The bridge exposes scan and resolve
 * only, so nothing in the app undoes a purge, and one stray click must not cost
 * a vault its copies. « Resolve » on a row takes two clicks: the first arms the
 * button for 4 s and its label becomes the count about to be purged, the second
 * purges. « Resolve all » sweeps every row at once, a loss bigger than one row:
 * it opens a dialog that lists each folder and its count before anything goes.
 *
 * 2026-11-14 (GOV-3, second pass): what is announced is what main purges.
 * - « Resolve all » confirms the rows its dialog listed, never « all »: main
 *   recomputes its plan, and a folder added since would go unseen.
 * - A list shown next to an error is not a measurement (a failed rescan keeps
 *   the previous one on screen): nothing purges from it until a scan succeeds.
 *
 * Main-side pass (doc 169 §11.7): main resolves the { vault, folder } PAIRS it
 * is sent, each with the count shown, so a row resolves that row only (a folder
 * engulfed by two broad vaults is two rows, and one click used to purge both).
 * Main refuses a plan that changed since it was shown (a pair gone, a count
 * grown): the list is read again and the person confirms again. A count main
 * could not measure comes as null: said « unknown », never 0, and that row can
 * neither be resolved nor enter « Resolve all ».
 *
 * Handles the three states (loading / error / data) and cleans up after itself.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { SettingsLoader } from '../settings/SettingsLoader';

/** How long an armed row button waits for its second click (the house two-step). */
const ARM_MS = 4000;
/** The `busy` value of « Resolve all » in flight. */
const ALL = '__all__';

interface OverlapAction {
  winnerVaultId: string; winnerDisplayName: string;
  loserVaultId: string; loserDisplayName: string;
  ancestorPath: string; excludedPath: string;
  /** null: main could not measure it. Never read as 0. */
  ignoreGlobs: string[]; duplicateCount: number | null;
}

/** A row whose count was measured. */
type MeasuredAction = OverlapAction & { duplicateCount: number };
const isMeasured = (a: OverlapAction): a is MeasuredAction => typeof a.duplicateCount === 'number';

/** One row: a folder leaves several broad vaults, one row (one action) for each. */
const rowKey = (a: OverlapAction): string => `${a.loserVaultId}:${a.excludedPath}`;

/** What `overlap:resolve` takes: each row as its pair, with the count the person was shown. */
const pairsOf = (list: MeasuredAction[]) => list.map(a => ({ vault: a.loserVaultId, folder: a.excludedPath, expected: a.duplicateCount }));

/** Main's refusals that mean « read the list again »: the plan changed, or a count is not measured. */
const STALE_PLAN = new Set(['PLAN_CHANGED', 'COUNT_UNKNOWN']);

const cardStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
  padding: '10px 12px', borderRadius: '8px',
  background: 'var(--bg-void, #141416)', border: '1px solid var(--border-subtle)',
};

const btn = (primary: boolean, disabled: boolean): React.CSSProperties => ({
  flexShrink: 0, padding: '7px 14px', borderRadius: '8px', fontSize: '12px',
  cursor: disabled ? 'default' : 'pointer', fontWeight: primary ? 600 : 400,
  background: primary ? 'var(--accent-info-bg)' : 'var(--bg-surface)',
  border: `1px solid ${primary ? 'var(--accent-info-border)' : 'var(--border-subtle)'}`,
  color: primary ? 'var(--accent-info-text)' : 'var(--text-secondary)',
  opacity: disabled ? 0.6 : 1,
});

/** An armed button reads as the danger it is about to do. */
const armedBtn = (base: React.CSSProperties): React.CSSProperties => ({
  ...base,
  background: 'var(--accent-error-bg)',
  border: '1px solid var(--accent-error-border)',
  color: 'var(--accent-error-text)',
  fontWeight: 600,
});

const dialogBtn: React.CSSProperties = {
  padding: '8px 14px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
  background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
  fontFamily: 'var(--font-family)',
};

/**
 * GOV-3: what « Resolve all » is about to do, row by row, before it does it.
 * The title is the total; each line is the folder, the vault that keeps it,
 * the vault it leaves and the copies purged there. Escape, a click outside and
 * « Cancel » close it and touch nothing. Built like Settings › Web's consent
 * dialog (a portal over the whole window).
 */
function ResolveAllDialog({ actions, total, onCancel, onConfirm }: {
  actions: MeasuredAction[];
  total: string;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return createPortal(
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0, zIndex: 13600,
        background: 'color-mix(in srgb, var(--bg-void) 70%, transparent)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="overlap-confirm-title"
        data-testid="overlap-confirm-dialog"
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(520px, 92vw)', maxHeight: '80vh', display: 'flex', flexDirection: 'column',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          borderRadius: '12px', padding: '20px 20px 16px',
          boxShadow: 'var(--shadow-widget)', fontFamily: 'var(--font-family)',
        }}
      >
        <div id="overlap-confirm-title" style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('overlap.confirmPurge', { count: total })}
        </div>
        <ul style={{ margin: '12px 0 0', paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
          {actions.map(a => (
            <li key={`${a.loserVaultId}:${a.excludedPath}`} style={{ fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              <div style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', wordBreak: 'break-all' }}>{a.excludedPath}</div>
              {t('overlap.keptBy').replace('{winner}', a.winnerDisplayName)}
              {' · '}
              {t('overlap.excludedFrom').replace('{loser}', a.loserDisplayName)}
              {' · '}
              <span style={{ color: 'var(--accent-warning-text)' }}>
                {t('overlap.duplicates').replace('{n}', String(a.duplicateCount))}
              </span>
            </li>
          ))}
        </ul>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}>
          <button type="button" onClick={onCancel} style={dialogBtn}>{t('common.cancel')}</button>
          <button type="button" data-testid="overlap-confirm-all" onClick={onConfirm} style={armedBtn(dialogBtn)}>
            {t('overlap.autoResolve')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** What a scan reads and writes: the section's refs and setters. */
interface ScanDeps {
  t: Translate;
  alive: { current: boolean };
  armTimer: { current: ReturnType<typeof setTimeout> | null };
  setScanning: (v: boolean) => void;
  setError: (v: string | null) => void;
  setNotice: (v: string | null) => void;
  setArmed: (v: string | null) => void;
  setConfirmAll: (v: MeasuredAction[] | null) => void;
  setActions: (v: OverlapAction[]) => void;
  setHasScanned: (v: boolean) => void;
}

/** Reads the overlaps; a new scan drops the armed label and the dialog first. */
async function runScan(d: ScanDeps): Promise<void> {
  const { t, alive, armTimer, setScanning, setError, setNotice, setArmed, setConfirmAll, setActions, setHasScanned } = d;
  // A new scan may change the counts an armed label or the dialog shows: both
  // are dropped first (GOV-3), the arming timer with them.
  if (armTimer.current) { clearTimeout(armTimer.current); armTimer.current = null; }
  if (alive.current) { setScanning(true); setError(null); setNotice(null); setArmed(null); setConfirmAll(null); }
  try {
    const res = await window.mnemo.overlap.scan();
    if (!alive.current) return;
    if (res.success && res.data) setActions(res.data.plan.actions);
    else setError(res.error ?? t('overlap.errorScan'));
  } catch (err) {
    if (alive.current) setError(String(err));
  } finally {
    if (alive.current) { setScanning(false); setHasScanned(true); }
  }
}

/** What a resolve reads and writes. */
interface ResolveDeps {
  t: Translate;
  alive: { current: boolean };
  scan: () => Promise<void>;
  setBusy: (v: string | null) => void;
  setError: (v: string | null) => void;
  setNotice: (v: string | null) => void;
  setPurged: (v: number | null) => void;
}

/** Resolves the rows named, and only them, each with the count it showed. */
async function runResolve(d: ResolveDeps, mode: 'auto' | 'manual', rows: MeasuredAction[], busyKey: string): Promise<void> {
  const { t, alive, scan, setBusy, setError, setNotice, setPurged } = d;
  if (rows.length === 0) {
    console.warn('[OVERLAP] resolve with no row not sent');
    return;
  }
  setBusy(busyKey);
  setError(null);
  setNotice(null);
  setPurged(null);
  try {
    const res = await window.mnemo.overlap.resolve({ mode, pairs: pairsOf(rows) });
    if (!alive.current) return;
    if (res.success && res.data) {
      setPurged(res.data.report.totalPurged);
      await scan();
    } else if (res.error && STALE_PLAN.has(res.error)) {
      // Nothing was purged: the list is read again, then the person confirms again.
      console.warn('[OVERLAP] resolve refused, the list is read again:', res.error, res.detail);
      await scan();
      if (alive.current) setNotice(t('overlap.planChanged'));
    } else {
      setError(res.error ?? t('overlap.errorResolve'));
    }
  } catch (err) {
    if (alive.current) setError(String(err));
  } finally {
    if (alive.current) setBusy(null);
  }
}

/** Everything the blocks of the section read. */
interface OverlapView {
  t: Translate;
  scanning: boolean;
  hasScanned: boolean;
  busy: string | null;
  actions: OverlapAction[];
  armed: string | null;
  error: string | null;
  scan: () => Promise<void>;
  resolve: (mode: 'auto' | 'manual', rows: MeasuredAction[], busyKey: string) => Promise<void>;
  disarm: () => void;
  setConfirmAll: (v: MeasuredAction[] | null) => void;
  measured: MeasuredAction[];
  allLocked: boolean;
  rowLocked: boolean;
  armOrRun: (target: string, act: () => void) => void;
  countLabel: (n: number) => string;
  countLine: (a: OverlapAction) => string;
}

/** The subtitle, the scan button and « Resolve all ». */
function headerBar(view: OverlapView): React.JSX.Element {
  const { t, scanning, hasScanned, busy, actions, scan, disarm, setConfirmAll, measured, allLocked } = view;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' }}>
      {/* The title is its card's (Settings › Governance). */}
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5, maxWidth: '640px', margin: 0 }}>
        {t('overlap.subtitle')}
      </p>
      <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
        <button onClick={() => scan()} disabled={scanning || busy !== null} style={btn(!hasScanned, scanning || busy !== null)}>
          {scanning ? t('overlap.scanning') : hasScanned ? t('overlap.rescan') : t('overlap.scan')}
        </button>
        {actions.length > 0 && (
          <button
            onClick={() => { disarm(); setConfirmAll(measured); }}
            disabled={allLocked}
            data-testid="overlap-resolve-all"
            style={btn(true, allLocked)}
          >
            {busy === ALL ? t('overlap.resolving') : t('overlap.autoResolve')}
          </button>
        )}
      </div>
    </div>
  );
}

/** One overlap: the folder, who keeps it, who loses it, its count and its two-step button. */
function overlapRow(a: OverlapAction, view: OverlapView): React.JSX.Element {
  const { t, busy, armed, resolve, rowLocked, armOrRun, countLabel, countLine } = view;
  return (
    <div key={rowKey(a)} style={cardStyle}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '12px', color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', wordBreak: 'break-all' }}>
          {a.excludedPath}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
          {t('overlap.keptBy').replace('{winner}', a.winnerDisplayName)}
          {' · '}
          {t('overlap.excludedFrom').replace('{loser}', a.loserDisplayName)}
          {' · '}
          <span style={{ color: 'var(--accent-warning-text)' }} data-testid="overlap-row-count">
            {countLine(a)}
          </span>
        </div>
      </div>
      {/* Armed per row, resolved per row: main runs that one pair. An unmeasured count cannot be resolved. */}
      <button
        onClick={() => { if (isMeasured(a)) armOrRun(rowKey(a), () => { void resolve('manual', [a], rowKey(a)); }); }}
        disabled={rowLocked || !isMeasured(a)}
        style={armed === rowKey(a) ? armedBtn(btn(false, rowLocked)) : btn(false, rowLocked || !isMeasured(a))}
      >
        {busy === rowKey(a)
          ? t('overlap.resolving')
          : armed === rowKey(a) && isMeasured(a)
            ? t('overlap.confirmPurge', { count: countLabel(a.duplicateCount) })
            : t('overlap.resolve')}
      </button>
    </div>
  );
}

/** Scanning, idle, nothing found, or the rows. */
function resultArea(view: OverlapView): React.ReactNode {
  const { t, scanning, hasScanned, actions, error } = view;
  return (
    scanning ? (
      <SettingsLoader label={t('overlap.scanning')} />
    ) : !hasScanned ? (
      <div style={{
        padding: '12px 14px', borderRadius: '8px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        fontSize: '11px', color: 'var(--text-muted)',
      }}>
        {t('overlap.idle')}
      </div>
    ) : actions.length === 0 && error === null ? (
      // 🎭 An empty result and a failed one are not the same thing: with an
      // error already shown above, `actions` is simply whatever the last
      // successful scan left behind (often still []), and "no overlapping
      // folders" would claim a measurement that never happened.
      <div style={{
        padding: '12px 14px', borderRadius: '8px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        fontSize: '11px', color: 'var(--text-muted)',
      }}>
        ✦ {t('overlap.none')}
      </div>
    ) : error !== null && actions.length === 0 ? null : (
      actions.map(a => overlapRow(a, view))
    )
  );
}

export default function OverlapSection() {
  const { t, lang } = useI18n();
  const alive = useRef(true);
  // Idle by default: the cross-vault overlap scan is heavy, so it must NEVER run
  // automatically when the Governance page mounts (that froze the panel on open).
  // The user triggers it explicitly via the button below.
  const [scanning, setScanning] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actions, setActions] = useState<OverlapAction[]>([]);
  const [busy, setBusy] = useState<string | null>(null);     // rowKey in flight, or '__all__'
  const [purged, setPurged] = useState<number | null>(null);
  /** Main refused because the plan changed since it was shown: said over the list read again. */
  const [notice, setNotice] = useState<string | null>(null);
  /** The row button waiting for its second click (its rowKey). */
  const [armed, setArmed] = useState<string | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * « Resolve all » asked: the list its dialog shows, kept as it was when the
   * dialog opened, so the confirmation sends exactly those folders (GOV-3).
   */
  const [confirmAll, setConfirmAll] = useState<MeasuredAction[] | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Rule 10: the arming timer dies with the section.
      if (armTimer.current) clearTimeout(armTimer.current);
    };
  }, []);

  const scan = useCallback(
    () => runScan({ t, alive, armTimer, setScanning, setError, setNotice, setArmed, setConfirmAll, setActions, setHasScanned }),
    [t],
  );

  /**
   * Resolves the rows named, and only them, each with the count it showed.
   * `busyKey` is the row in flight, or ALL for « Resolve all ». Main refuses
   * an empty list (NOTHING_CHOSEN); it is not sent.
   */
  const resolve = useCallback(
    (mode: 'auto' | 'manual', rows: MeasuredAction[], busyKey: string) =>
      runResolve({ t, alive, scan, setBusy, setError, setNotice, setPurged }, mode, rows, busyKey),
    [scan, t],
  );

  const disarm = () => {
    if (armTimer.current) { clearTimeout(armTimer.current); armTimer.current = null; }
    setArmed(null);
  };

  /**
   * 2026-11-14 (GOV-3): the house two-step for one row. The first click arms
   * `target` for ARM_MS (arming another row disarms the previous one); the
   * second click on the same row runs `act`.
   */
  const armOrRun = (target: string, act: () => void) => {
    if (armed !== target) {
      disarm();
      setArmed(target);
      armTimer.current = setTimeout(() => { if (alive.current) setArmed(null); }, ARM_MS);
      return;
    }
    disarm();
    act();
  };

  // Stable, so the dialog's Escape listener is not torn down at every render.
  const closeConfirmAll = useCallback(() => setConfirmAll(null), []);

  /** The count a confirmation names, in the app's language (« 1 240 »). */
  const countLabel = (n: number): string => n.toLocaleString(lang);
  const sumOf = (list: MeasuredAction[]): number => list.reduce((sum, a) => sum + a.duplicateCount, 0);
  /** A row's count as said on its line: unknown is said, never 0. */
  const countLine = (a: OverlapAction): string => (isMeasured(a)
    ? t('overlap.duplicates').replace('{n}', String(a.duplicateCount))
    : t('overlap.countUnknown'));

  /** A list shown next to an error is the last scan's, not a measurement: nothing purges from it (GOV-3). */
  const listStale = error !== null;
  const rowLocked = busy !== null || listStale;
  /** « Resolve all » takes the measured rows only. */
  const measured = actions.filter(isMeasured);
  const allLocked = busy !== null || scanning || listStale || measured.length === 0;

  const view: OverlapView = {
    t, scanning, hasScanned, busy, actions, armed, error, scan, resolve, disarm, setConfirmAll, measured, allLocked, rowLocked,
    armOrRun, countLabel, countLine,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {headerBar(view)}

      {confirmAll && confirmAll.length > 0 && (
        <ResolveAllDialog
          actions={confirmAll}
          total={countLabel(sumOf(confirmAll))}
          onCancel={closeConfirmAll}
          onConfirm={() => {
            // The rows the dialog listed, never « all »: main recomputes its
            // plan, and a folder added since would be purged unseen (GOV-3).
            const shown = confirmAll;
            setConfirmAll(null);
            void resolve('auto', shown, ALL);
          }}
        />
      )}

      {error && (
        <div style={{
          padding: '10px 12px', borderRadius: '8px',
          background: 'var(--accent-error-bg)', border: '1px solid var(--accent-error-border)',
          color: 'var(--accent-error-text)', fontSize: '11px',
        }}>
          {error}
        </div>
      )}

      {notice && (
        <div role="status" data-testid="overlap-plan-changed" style={{ fontSize: '11px', color: 'var(--accent-warning-text)' }}>
          {notice}
        </div>
      )}

      {purged !== null && !busy && (
        <div style={{ fontSize: '11px', color: 'var(--accent-green, #00e676)' }}>
          ✓ {t('overlap.resolved').replace('{n}', String(purged))}
        </div>
      )}

      {resultArea(view)}
    </div>
  );
}
