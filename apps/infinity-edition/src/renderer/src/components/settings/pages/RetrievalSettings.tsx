// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshCw, Trash2, Search, ChevronRight, ChevronDown, FileText, Loader, AlertCircle, Scale } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import { spineDisplayName } from '../../../lib/spineColors';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import RetrievalComparator from './RetrievalComparator';

/**
 * 2026-10-23, the shape of the other settings pages: two tabs. Journal (the
 * last searches) and Compare (one query, two tunings).
 */
const RETRIEVAL_TABS = ['log', 'compare'] as const;
type RetrievalTab = (typeof RETRIEVAL_TABS)[number];
const RETRIEVAL_TAB_KEY = 'mnemo:retrieval_settings_tab';
const RETRIEVAL_TAB_ICON: Record<RetrievalTab, typeof FileText> = { log: FileText, compare: Scale };

// `RetrievalLogEntry` / `RetrievalLogSource` and the `retrieval` bridge are
// declared in types/global.d.ts (E24) — this page used to retype both locally.
const retrievalApi = window.mnemo.retrieval;

/** Color a similarity score: green = strong, amber = weak, red = poor / none. */
function scoreColor(score?: number): string {
  if (typeof score !== 'number') return 'var(--text-muted)';
  if (score >= 0.6) return 'var(--accent-success-text)';
  if (score >= 0.35) return 'var(--accent-orange)';
  return 'var(--accent-danger-text)';
}

function fmtTime(ts: number): string {
  try { return new Date(ts).toLocaleString(); } catch { return String(ts); }
}

/**
 * When a search ran, short enough for the folded row (2026-11-14, RET-1): the
 * time alone for today, the day and time before. The full date stays in the
 * opened row.
 */
function fmtShort(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/**
 * RetrievalSettings — the RAG retrieval journal (observability).
 *
 * Reads the bounded, local retrieval log and lets the user see, per query: the
 * scope, tuning params (top-k / mode / rerank / recency), timings and the
 * retrieved sources with their scores. Low top-scores (red) flag poor retrieval
 * — a cue to raise top-k, switch query mode, or relax the rerank.
 */
export default function RetrievalSettings() {
  const { t } = useI18n();
  const [tab, setTab] = useState<RetrievalTab>(() => readSettingsTab(RETRIEVAL_TAB_KEY, RETRIEVAL_TABS));
  /** The comparator reads the vault list: mounted once its tab is visited, then kept. */
  const [compareVisited, setCompareVisited] = useState(tab === 'compare');
  const pickTab = (next: RetrievalTab) => {
    setTab(next);
    if (next === 'compare') setCompareVisited(true);
    writeSettingsTab(RETRIEVAL_TAB_KEY, next);
  };

  const [entries, setEntries] = useState<RetrievalLogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await retrievalApi.getLog(200);
      if (!mountedRef.current) return;
      if (res.success && res.data) setEntries(res.data.entries);
      else { setError(res.error || t('retrieval.loadError')); setEntries([]); }
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
      setEntries([]);
    }
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    load();
    return () => { mountedRef.current = false; };
  }, [load]);

  const handleClear = async () => {
    if (!window.confirm(t('retrieval.clearConfirm'))) return;
    setBusy(true);
    try {
      // `retrieval:clearLog` reports a refusal as `{ success: false }` and never
      // throws, so ignoring the answer meant a journal that would not clear
      // simply reappeared, identical, with nothing said.
      const res = await retrievalApi.clearLog();
      setExpanded(new Set());
      // AFTER the reload: `load()` opens by clearing `error`, so setting it
      // first would erase the very sentence this line exists to show.
      await load();
      if (!res?.success && mountedRef.current) setError(res?.error || t('retrieval.loadError'));
    } catch (err) {
      if (mountedRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const toggle = (idx: number) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  /**
   * 2026-11-14 (audit RET-1): a source named its file in 9 px and led nowhere,
   * while the chat's sources open theirs. Same door as the chat
   * (`dialog:openInOS`); a refusal is said above the journal.
   */
  const [openError, setOpenError] = useState<string | null>(null);
  const openSource = async (filePath: string) => {
    setOpenError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.dialog.openInOS(filePath), 'dialog.openInOS');
      if (mountedRef.current && res?.success === false) {
        setOpenError(t('retrieval.openFailed', { error: res.error || t('common.errNoReason') }));
      }
    } catch (err) {
      if (mountedRef.current) setOpenError(t('retrieval.openFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };

  const headerBtn: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
    fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-subtle)',
    background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <SettingsPageHeader
        title={t('retrieval.title')}
        subtitle={t('retrieval.subtitle')}
        icon={<Search size={18} style={{ color: 'var(--synapse-cyan)' }} />}
      />

      <SettingsTabs
        tabs={RETRIEVAL_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="retrieval"
        label={t('retrieval.tab.label')}
        tabLabel={id => t(`retrieval.tab.${id}`)}
        icons={RETRIEVAL_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="retrieval" id="log" active={tab === 'log'}>
      <SettingsCard wide title={t('retrieval.card.log')}>
      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button onClick={load} disabled={busy} style={headerBtn}
          onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-surface)'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
          <RefreshCw size={12} /> {t('retrieval.refresh')}
        </button>
        <button onClick={handleClear} disabled={busy || !entries || entries.length === 0}
          style={{ ...headerBtn, color: 'var(--accent-danger-text)', borderColor: 'var(--accent-danger-border)' }}
          onMouseEnter={e => e.currentTarget.style.background = 'var(--accent-danger-bg)'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
          <Trash2 size={12} /> {t('retrieval.clear')}
        </button>
        {entries && (
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: 'auto' }}>
            {t('retrieval.count').replace('{count}', String(entries.length))}
          </span>
        )}
      </div>

      {openError && (
        <div role="alert" style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{openError}</div>
      )}

      {/* States: loading / error / data */}
      {entries === null ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '12px', padding: '24px' }}>
          <Loader size={14} className="spin-animation" /> {t('retrieval.loading')}
        </div>
      ) : error ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-danger-text)', fontSize: '12px', padding: '16px', border: '1px solid var(--accent-danger-border)', borderRadius: '8px' }}>
          <AlertCircle size={14} /> {error}
        </div>
      ) : entries.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: '12px', padding: '24px', textAlign: 'center', border: '1px dashed var(--border-subtle)', borderRadius: '8px' }}>
          {t('retrieval.empty')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {entries.map((e, idx) => {
            const isOpen = expanded.has(idx);
            return (
              <div key={`${e.ts}-${idx}`} style={{ border: '1px solid var(--border-subtle)', borderRadius: '8px', background: 'var(--bg-surface)', overflow: 'hidden' }}>
                {/* Row header */}
                <button onClick={() => toggle(idx)} style={{
                  display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                  padding: '10px 12px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
                }}>
                  {isOpen ? <ChevronDown size={14} style={{ flexShrink: 0, color: 'var(--text-muted)' }} /> : <ChevronRight size={14} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />}
                  {/* Top score chip */}
                  <span title={t('retrieval.topScore')} style={{
                    flexShrink: 0, minWidth: '46px', textAlign: 'center',
                    fontFamily: 'monospace', fontSize: '11px', fontWeight: 700,
                    color: scoreColor(e.topScore),
                    border: `1px solid ${scoreColor(e.topScore)}`, borderRadius: '4px', padding: '2px 4px',
                  }}>
                    {typeof e.topScore === 'number' ? e.topScore.toFixed(2) : '—'}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: '12px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {e.query || '∅'}
                  </span>
                  {/* RET-1: when it ran, so a question is found by its time, not only its words. */}
                  <span data-testid="retrieval-row-time" style={{ flexShrink: 0, fontSize: '12px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {fmtShort(e.ts)}
                  </span>
                  <span style={{ flexShrink: 0, fontSize: '12px', color: 'var(--text-muted)' }}>
                    {e.scope.federated ? t('retrieval.federated') : (e.scope.vaultName || e.scope.vaultId || '—')}
                  </span>
                  <span style={{ flexShrink: 0, fontSize: '12px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {e.count}×
                  </span>
                </button>

                {/* Expanded body */}
                {isOpen && (
                  <div style={{ padding: '4px 12px 12px 36px', display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid var(--border-subtle)' }}>
                    {/* Meta line. RET-1: every label through t() (the same terms the
                        wiki cites, translatable now), at 12 px. */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '12px', color: 'var(--text-muted)', paddingTop: '8px' }}>
                      <span>{fmtTime(e.ts)}</span>
                      <span>{t('retrieval.metaTopK', { n: e.params.topK })}</span>
                      {e.params.queryMode && <span>{t('retrieval.metaMode', { mode: e.params.queryMode })}</span>}
                      {typeof e.params.rerankLambda === 'number' && <span>{t('retrieval.metaLambda', { lambda: e.params.rerankLambda })}</span>}
                      {e.params.recencyBias && <span>{t('retrieval.recency')}</span>}
                      <span>{t('retrieval.metaEmbed', { ms: e.embedMs })}</span>
                      <span>{t('retrieval.metaSearch', { ms: e.queryMs })}</span>
                      {/* The cross-encoder pass (doc 84 §15). ABSENT when none ran —
                          which is a different fact from "it changed nothing", and the
                          reason this renders nothing at all rather than "rerank=0".
                          `moved: 0` IS shown: a re-ranker that agreed with the fusion
                          is worth seeing, and it is the only way to tell a pass that
                          cost seconds for nothing from one that never happened. */}
                      {e.crossRerank && (
                        <span style={{ color: e.crossRerank.status === 'refused' ? 'var(--accent-orange)' : undefined }}
                          title={e.crossRerank.error ?? undefined}>
                          {/* A spoken turn skips the pass on purpose (doc 84 §15.12):
                              1-9 s of silence before the first word costs more than
                              the ranking buys. It shows no duration, because there is
                              none to show — "rerank=0ms (0 moved)" would read as a
                              pass that ran and did nothing, which is a different fact. */}
                          {e.crossRerank.status === 'skipped-spoken'
                            ? <>{t('retrieval.metaRerankWord')} {t('retrieval.rerankSkippedSpoken')}</>
                            : <>
                                {t('retrieval.metaRerank', { ms: e.crossRerank.ms })}{' '}
                                {e.crossRerank.status === 'refused'
                                  ? t('retrieval.rerankRefused')
                                  : t('retrieval.rerankMoved').replace('{n}', String(e.crossRerank.moved))}
                              </>}
                        </span>
                      )}
                    </div>

                    {/* Sources */}
                    {e.sources.length === 0 ? (
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('retrieval.noSources')}</span>
                    ) : (
                      [...e.sources].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).map((s, sidx) => (
                        <div key={sidx} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '12px' }}>
                          <span style={{ flexShrink: 0, minWidth: '40px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: scoreColor(s.score) }}>
                            {typeof s.score === 'number' ? s.score.toFixed(2) : '—'}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', color: 'var(--text-muted)', marginBottom: '2px' }}>
                              <span style={{ color: 'var(--synapse-cyan)' }}>{s.vault}</span>
                              {/* RET-1: the spine by its name (« Thought »), not its id. */}
                              {s.spineType && <span>{spineDisplayName(s.spineType, t)}</span>}
                              {s.filePath && (
                                <button
                                  type="button"
                                  title={s.filePath}
                                  onClick={() => { const p = s.filePath; if (p) void openSource(p); }}
                                  style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px', maxWidth: '320px',
                                    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                                    color: 'var(--text-secondary)', fontSize: '12px', textDecoration: 'underline',
                                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                  }}
                                >
                                  <FileText size={12} /> {s.filePath.split(/[\\/]/).pop()}
                                </button>
                              )}
                            </div>
                            <div style={{
                              color: 'var(--text-secondary)', lineHeight: 1.4, wordBreak: 'break-word',
                              display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                            }}>{s.preview}</div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="retrieval" id="compare" active={tab === 'compare'}>
      <SettingsCard wide title={t('retrieval.comparator')}>
        {compareVisited && <RetrievalComparator />}
      </SettingsCard>
      </SettingsTabPanel>
    </div>
  );
}
