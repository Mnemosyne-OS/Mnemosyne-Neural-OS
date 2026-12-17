// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AcronymLensPanel — the acronym glossary of the person's memory, and the
 * place where a wrong definition is rejected.
 *
 * The glossary is kept up to date in main (`spine/acronymIndex`): nothing to
 * press, the panel reads it when it opens. The chat receives these definitions
 * when a question or a memory names the acronym, so a wrong one (field
 * 2026-10-18: `IPC = Iterative Phase Clustering`, a research paper's meaning, in a
 * code base that means inter-process) is rejected here and never served again.
 *
 * Five states, never merged: loading, error, vaults still being read (with the
 * count), nothing found, entries. A glossary not read is never shown as an
 * empty one.
 *
 * @module components/settings/pages/spine/AcronymLensPanel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { TOPIC_STUDIO_CSS } from './topicStudioCss';

/** While vaults are still being read, the panel asks again after this long. */
const PROGRESS_POLL_MS = 3_000;

type PanelState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; screen: SpineAcronymScreen };

export function AcronymLensPanel({ t }: { t: (k: string, p?: Record<string, string | number>) => string }) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  /** The definition whose reject/restore is in flight (`ACR\u0000expansion`). */
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  /** Bumped on every load so a slow answer never paints over a newer one. */
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const res = await withIpcTimeout(window.mnemo.spineStudio.acronyms(), 'spineStudio.acronyms');
      if (mine !== generation.current) return;
      if (res.success && res.data) setState({ kind: 'ready', screen: res.data });
      else setState({ kind: 'error', message: res.error?.trim() || t('common.errNoReason') });
    } catch (err) {
      if (mine !== generation.current) return;
      setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }, [t]);

  useEffect(() => {
    void load();
    // Unmounted: whatever is still in flight answers a panel that is gone.
    return () => { generation.current += 1; };
  }, [load]);

  // Vaults still being read: ask again until they are all read.
  const reading = state.kind === 'ready' && state.screen.progress.complete < state.screen.progress.vaults;
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => { void load(); }, PROGRESS_POLL_MS);
    return () => clearTimeout(timer);
  }, [reading, state, load]);

  const setRejected = async (acronym: string, expansion: string, rejected: boolean) => {
    const key = `${acronym}\u0000${expansion}`;
    setBusy(key);
    setActionError(null);
    try {
      const res = await withIpcTimeout(
        window.mnemo.spineStudio.setAcronymRejected(acronym, expansion, rejected),
        'spineStudio.setAcronymRejected',
      );
      if (!res.success) setActionError(res.error?.trim() || t('common.errNoReason'));
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="ts-root" data-testid="acronym-lens">
      <style>{TOPIC_STUDIO_CSS}</style>
      <p className="ts-muted" style={{ margin: '0 0 12px' }}>{t('spineStudio.acronymsSubtitle')}</p>

      {state.kind === 'loading' && <div className="ts-muted" data-testid="acronyms-loading">{t('spineStudio.acronymsLoading')}</div>}

      {state.kind === 'error' && (
        <div className="ts-row" style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
          <span data-testid="acronyms-error" className="ts-error" style={{ marginTop: 0 }}>{state.message}</span>
          <button type="button" className="ts-glass ts-mini" onClick={() => { setState({ kind: 'loading' }); void load(); }}>
            {t('spineStudio.retry')}
          </button>
        </div>
      )}

      {state.kind === 'ready' && (
        <>
          {reading && (
            <div className="ts-muted" data-testid="acronyms-progress" style={{ marginBottom: '10px' }}>
              {t('spineStudio.acronymsProgress', { done: state.screen.progress.complete, total: state.screen.progress.vaults })}
            </div>
          )}

          {state.screen.entries.length === 0 && !reading && (
            <div className="ts-muted" data-testid="acronyms-empty">{t('spineStudio.acronymsEmpty')}</div>
          )}

          {actionError && <div className="ts-error" data-testid="acronyms-action-error">{actionError}</div>}

          {state.screen.entries.length > 0 && (
            <div className="ts-grid">
              {state.screen.entries.map(e => {
                const key = `${e.acronym}\u0000${e.expansion}`;
                return (
                  <div key={e.acronym} className="ts-card ts-glass" data-testid={`acronym-${e.acronym}`}>
                    <div className="ts-card-head">
                      <span className="ts-card-title" style={{ fontFamily: 'var(--font-mono, monospace)' }}>{e.acronym}</span>
                      <span className="ts-why" title={e.vaults.join(', ')}>{e.occurrences} {t('spineStudio.sourcesLabel')}</span>
                      <button
                        type="button"
                        className="ts-glass ts-mini"
                        style={{ marginLeft: 0 }}
                        onClick={() => { void setRejected(e.acronym, e.expansion, true); }}
                        disabled={busy !== null}
                        aria-label={t('spineStudio.acronymsReject', { acronym: e.acronym })}
                        title={t('spineStudio.acronymsReject', { acronym: e.acronym })}
                        data-testid={`acronym-reject-${e.acronym}`}
                      >
                        {busy === key ? '…' : '✕'}
                      </button>
                    </div>
                    <p className="ts-excerpt" style={{ fontSize: '12.5px' }}>{e.expansion}</p>
                    {e.variants.length > 0 && (
                      <span className="ts-why">{t('spineStudio.acronymsAlso')} {e.variants.join(' · ')}</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {state.screen.rejected.length > 0 && (
            <div style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="ts-link"
                aria-expanded={showRejected}
                onClick={() => setShowRejected(s => !s)}
                data-testid="acronyms-rejected-toggle"
              >
                {t('spineStudio.acronymsRejected', { count: state.screen.rejected.length })}
              </button>
              {showRejected && (
                <div className="ts-row" style={{ justifyContent: 'flex-start', marginTop: '8px' }}>
                  {state.screen.rejected.map(r => {
                    const key = `${r.acronym}\u0000${r.expansion}`;
                    return (
                      <span key={key} className="ts-glass" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <span><b style={{ fontFamily: 'var(--font-mono, monospace)' }}>{r.acronym}</b> = {r.expansion}</span>
                        <button
                          type="button"
                          className="ts-link"
                          onClick={() => { void setRejected(r.acronym, r.expansion, false); }}
                          disabled={busy !== null}
                          data-testid={`acronym-restore-${r.acronym}`}
                        >
                          {busy === key ? '…' : t('spineStudio.acronymsRestore')}
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
