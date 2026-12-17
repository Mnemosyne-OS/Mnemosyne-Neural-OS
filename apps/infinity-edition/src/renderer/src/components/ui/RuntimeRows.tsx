// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RuntimeRows — what Mnemosyne is holding in memory, one line each, with the
 * lever that frees it.
 *
 * Extracted from the diagnostics widget the day a second place needed it: the
 * memory gate in front of the orb. The list itself carries rules that must not
 * exist twice —
 *
 *  - an absent size renders "—", never 0. A zero here reads as a measurement,
 *    and `approxBytes` is null precisely when we could not stat the weights;
 *  - a BUSY runtime is never offered. Every unload already refuses mid-work,
 *    and a button that silently does nothing is worse than a disabled one;
 *  - a runtime that is not loaded is simply absent — the list never claims
 *    "nothing is loaded" unless the read succeeded.
 *
 * Styles come from the caller so the diagnostics panel keeps its exact look and
 * the dialog can wear its own; the rules stay here.
 *
 * @module components/ui/RuntimeRows
 */
import { runtimeSizeLabel } from './runtimeSizeLabels';

/** One resident runtime, as `runtime:list` reports it. */
export type LoadedRuntime = NonNullable<
  Awaited<ReturnType<typeof window.mnemo.runtime.list>>['data']
>['runtimes'][number];

export interface RuntimeRowsProps {
  runtimes: LoadedRuntime[];
  /** The id currently being dropped — its button is held disabled. */
  unloadingId: string | null;
  onUnload: (id: string) => void;
  rowStyle: React.CSSProperties;
  btnStyle: React.CSSProperties;
  emptyStyle?: React.CSSProperties;
  t: (key: string) => string;
}

/** Renders the resident runtimes with an unload button each; a busy or
 *  dropping runtime keeps its button disabled. */
export default function RuntimeRows({
  runtimes, unloadingId, onUnload, rowStyle, btnStyle, emptyStyle, t,
}: RuntimeRowsProps) {
  if (runtimes.length === 0) {
    return (
      <div style={emptyStyle ?? { fontSize: '11.5px', color: 'var(--text-muted)' }}>
        {t('devDiagnostics.runtime.empty')}
      </div>
    );
  }
  return (
    <>
      {runtimes.map(rt => {
        const held = rt.busy || unloadingId === rt.id;
        return (
          <div key={rt.id} style={rowStyle}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', fontWeight: 600 }}>
                {t(`devDiagnostics.runtime.kind.${rt.kind}`)}
                {rt.detail && (
                  <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}> · {rt.detail}</span>
                )}
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                {runtimeSizeLabel(rt.approxBytes)}
                {rt.device && ` · ${rt.device}`}
                {rt.busy && ` · ${t('devDiagnostics.runtime.inUse')}`}
              </div>
            </div>
            <button
              onClick={() => onUnload(rt.id)}
              disabled={held}
              style={{ ...btnStyle, opacity: held ? 0.45 : 1, cursor: held ? 'not-allowed' : 'pointer' }}
              title={rt.busy ? t('devDiagnostics.runtime.inUse') : undefined}
            >
              {t('devDiagnostics.runtime.unload')}
            </button>
          </div>
        );
      })}
    </>
  );
}
