// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProcessPanel — what is running, next to what is failing.
 *
 * Mnemosyne's own processes (main, each window, the GPU process, Chromium's
 * services) with their cost, and the engines held in memory. The journal's
 * problems are laid over them: the errors each SIDE of the bridge wrote, and
 * the main loop's last freeze on the main process's own row.
 *
 * ⛔ It lists what Chromium and the runtime registry report, and nothing else:
 * a sidecar or a cartridge's dev server is neither, and its absence here is not
 * a statement that it is stopped (processMetrics says why).
 *
 * An unread number is a dash, never a zero. Three things move: an engine that
 * is working right now, a freeze that just happened, and the side of the bridge
 * that failed in the last two minutes.
 *
 * A process's CPU is written as a share of ONE core, and its bar is full at one
 * whole core. The reading itself is a share of the whole machine (Electron
 * divides by the number of processors): on 22 of them a main loop pinned on its
 * core read 4.5 %, and its bar stayed empty.
 *
 * The sample is taken by the screen (LogTower) and shared with the map, so the
 * two never draw two readings of the same process.
 *
 * @module components/widgets/dev/logTower/ProcessPanel
 */
import { useMemo } from 'react';
import { AppWindow, Cog, Server, Snowflake, Zap, type LucideIcon } from 'lucide-react';
import { describeProcess } from '../../../../lib/appProcessLabel';
import { totalBytes } from '../../../../lib/diagnosticsFormat';
import { coreShare } from '../../../../lib/logTower/liveMap';
import {
  isFresh, lastMainFreeze, sideTotals, type SideTotal, type TowerState,
} from '../../../../lib/logTower/towerState';
import type { LogSide } from '../../../../lib/logTower/logSource';
import { isKnownRuntimeKind, runtimeFamilyIcon } from '../runtimeKindIcon';
import CoreBar from './CoreBar';
import { NOT_SAMPLED, type AppProcessRow, type ProcessSampleState } from './useProcessSample';
import { coreText, whenOf, type Translate } from './towerTypes';

interface ProcessPanelProps {
  tower: TowerState;
  now: number;
  /** Our processes and the engines in memory, as the screen last sampled them. */
  procs: ProcessSampleState;
  t: Translate;
}

const ROLE_ICON: Record<AppProcessRow['role'], LucideIcon> = {
  main: Server,
  window: AppWindow,
  gpu: Zap,
  utility: Cog,
  other: Cog,
};

function SideChip({ side, totals, t }: { side: LogSide; totals: SideTotal; t: Translate }) {
  const Icon = side === 'main' ? Server : AppWindow;
  return (
    <div className="lt-side" data-heat={totals.heat}>
      <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
      <span className="lt-side-name">{t(`devLogs.side.${side}`)}</span>
      {totals.errors > 0 && <span className="lt-badge" data-level="error">{totals.errors}</span>}
      {totals.warnings > 0 && <span className="lt-badge" data-level="warn">{totals.warnings}</span>}
    </div>
  );
}

export default function ProcessPanel({
  tower, now,
  // The default only serves a hot reload that swaps this file before its parent.
  procs = NOT_SAMPLED,
  t,
}: ProcessPanelProps) {
  const sides = useMemo(() => sideTotals(tower, now), [tower, now]);
  const freeze = useMemo(() => lastMainFreeze(tower), [tower]);

  const rows = procs.status === 'ready' ? procs.sample.processes?.rows ?? null : null;
  const cores = procs.status === 'ready' ? procs.sample.cores : null;
  // Bars compare the rows to each other: the heaviest one is the full width.
  const peakMem = rows ? Math.max(1, ...rows.map(r => r.memBytes ?? 0)) : 1;

  return (
    <section className="lt-panel" data-panel="processes" aria-label={t('devLogs.panel.processes')}>
      <header className="lt-panel-head">
        <span className="lt-panel-title">{t('devLogs.panel.processes')}</span>
      </header>
      <div className="lt-panel-body lt-procs">
        <div className="lt-sides">
          <SideChip side="renderer" totals={sides.renderer} t={t} />
          <SideChip side="main" totals={sides.main} t={t} />
        </div>

        {procs.status === 'loading' && <p className="lt-empty">{t('devLogs.proc.loading')}</p>}
        {procs.status === 'error' && (
          <p className="lt-empty" data-failed role="alert">{t('devLogs.proc.failed', { why: procs.reason })}</p>
        )}

        {procs.status === 'ready' && (
          <>
            <h3 className="lt-sub">{t('devDiagnostics.appProcesses')}</h3>
            {rows === null ? (
              // Not read this time: a dash, never an empty list (which would
              // say our processes cost nothing) and never a sentence about the
              // build (useProcessSample says why there is none to write).
              <p className="lt-empty">—</p>
            ) : rows.map(row => {
              const label = describeProcess(row);
              const Icon = ROLE_ICON[row.role];
              const frozen = row.role === 'main' ? freeze : null;
              const share = coreShare(row.cpuPercent, cores);
              return (
                <div key={row.pid} className="lt-proc" data-role={row.role}>
                  <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
                  <span className="lt-proc-name">
                    {t(label.key, label.params)}
                    <span className="lt-proc-pid"> · {row.pid}</span>
                  </span>
                  <span className="lt-proc-cost">
                    {coreText(share, false, t)} · {row.memBytes === null ? '—' : totalBytes(row.memBytes)}
                  </span>
                  <span className="lt-proc-bars" aria-hidden="true">
                    <CoreBar share={share} />
                    <span className="lt-bar" data-kind="mem">
                      {row.memBytes !== null && <span className="lt-bar-fill" style={{ width: `${(row.memBytes / peakMem) * 100}%` }} />}
                    </span>
                  </span>
                  {frozen && (
                    <span className="lt-proc-note" data-fresh={isFresh(frozen.ts, now) || undefined}>
                      <Snowflake size={12} aria-hidden="true" />
                      {t('devLogs.proc.freeze', { ms: frozen.ms })} · {whenOf(frozen.ts, now)}
                      {frozen.count > 1 && <span className="lt-badge" data-level="warn">×{frozen.count}</span>}
                    </span>
                  )}
                </div>
              );
            })}

            <h3 className="lt-sub">{t('devDiagnostics.runtime.title')}</h3>
            {procs.sample.runtimes === null ? (
              <p className="lt-empty">—</p>
            ) : procs.sample.runtimes.length === 0 ? (
              <p className="lt-empty">{t('devLogs.proc.noRuntime')}</p>
            ) : procs.sample.runtimes.map(rt => {
              // The glyph the map's chip wears for the same engine (its
              // device is written beside it, where the chip wears a bolt).
              const Glyph = runtimeFamilyIcon(rt.kind);
              return (
                <div key={rt.id} className="lt-proc" data-busy={rt.busy || undefined}>
                  <Glyph size={15} strokeWidth={1.6} aria-hidden="true" />
                  <span className="lt-proc-name">
                    {/* An engine this build does not know is named by its own id, never by a locale key. */}
                    {isKnownRuntimeKind(rt.kind) ? t(`devDiagnostics.runtime.kind.${rt.kind}`) : rt.kind}
                    {rt.detail && <span className="lt-proc-pid"> · {rt.detail}</span>}
                  </span>
                  <span className="lt-proc-cost">
                    {rt.device ? `${rt.device} · ` : ''}{rt.approxBytes === null ? '—' : totalBytes(rt.approxBytes)}
                  </span>
                  {rt.busy && (
                    <span className="lt-proc-note" data-busy>
                      <span className="lt-busy" aria-hidden="true" />
                      {t('devDiagnostics.runtime.inUse')}
                    </span>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    </section>
  );
}
