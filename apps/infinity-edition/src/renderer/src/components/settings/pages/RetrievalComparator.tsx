// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useEffect, useCallback } from 'react';
import CustomSelect from '../../ui/CustomSelect';
import { Play, Loader, Trophy } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { readAppNames } from '../../../lib/appNames';
import { vaultLabel, type VaultNameSource } from '../../widgets/vaultTypes';

// The bridge's own shape, declared once in types/global.d.ts (E24).
type QueryResult = RetrievalQueryResult;

interface TuneConfig {
  topK: number;
  queryMode: '' | 'HYBRID' | 'UNIFIED';
  rerankLambda: string;
  recencyBias: boolean;
}

// Both bridges are typed in MnemoAPI; the local casts this file carried
// pointed at a "global.d.ts note" nobody had written (E24).
const retrievalApi = window.mnemo.retrieval;
const vaultApi = window.mnemo.vault;

function scoreColor(score?: number): string {
  if (typeof score !== 'number') return 'var(--text-muted)';
  if (score >= 0.6) return 'var(--accent-success-text)';
  if (score >= 0.35) return 'var(--accent-orange)';
  return 'var(--accent-danger-text)';
}

const DEFAULT_CFG: TuneConfig = { topK: 5, queryMode: '', rerankLambda: '', recencyBias: false };

/**
 * RetrievalComparator — A/B tuning playground. Run one query with two parameter
 * sets (top-k / mode / rerank / recency) against the same scope and compare the
 * retrieved sources and scores side by side. Retrieval-only (no generation).
 *
 * Bare content since 2026-10-23: its card and its tab (Settings › Retrieval ›
 * Compare) carry the frame and the title, so it no longer folds.
 */
export default function RetrievalComparator() {
  const { t } = useI18n();

  const [query, setQuery] = useState('');
  const [vaultId, setVaultId] = useState('');
  const [vaults, setVaults] = useState<Array<{ id: string; name: string }>>([]);
  const [cfgA, setCfgA] = useState<TuneConfig>({ ...DEFAULT_CFG });
  const [cfgB, setCfgB] = useState<TuneConfig>({ ...DEFAULT_CFG, topK: 10 });
  const [resA, setResA] = useState<QueryResult | null>(null);
  const [resB, setResB] = useState<QueryResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadVaults = useCallback(async () => {
    try {
      const res = await vaultApi.scanTree();
      if (!res.success || !res.nodes) {
        console.warn('[RetrievalComparator] vault tree unavailable — the scope picker stays federated-only');
        return;
      }
      // An app's vault is listed by the app's name, not its folder slug.
      const appNames = await readAppNames('RetrievalComparator');
      const flat: Array<{ id: string; name: string }> = [];
      const walk = (list: Array<{ manifest: VaultNameSource & { id: string }; children?: unknown[] }>) => {
        for (const n of list) {
          flat.push({ id: n.manifest.id, name: vaultLabel(n.manifest, appNames) });
          if (n.children) walk(n.children as typeof list);
        }
      };
      walk(res.nodes as Array<{ manifest: VaultNameSource & { id: string }; children?: unknown[] }>);
      setVaults(flat);
    } catch (err) {
      // The comparator still works federated, so this is not fatal — but a
      // silent swallow made an unreachable vault list indistinguishable from a
      // machine with no vaults.
      console.warn('[RetrievalComparator] vault tree scan failed — the scope picker stays federated-only:', err);
    }
  }, []);

  // Mounted only once its tab is visited (RetrievalSettings): the vault list loads then.
  useEffect(() => { if (vaults.length === 0) loadVaults(); }, [vaults.length, loadVaults]);

  const buildReq = (cfg: TuneConfig) => ({
    query: query.trim(),
    vaultId: vaultId || undefined,
    topK: cfg.topK,
    queryMode: cfg.queryMode || undefined,
    rerank: cfg.rerankLambda !== '' ? { lambda: Number(cfg.rerankLambda) } : undefined,
    recencyBias: cfg.recencyBias,
  });

  const run = async () => {
    if (!query.trim()) { setError(t('retrieval.queryRequired')); return; }
    setError(null);
    setBusy(true);
    try {
      const [ra, rb] = await Promise.all([retrievalApi.query(buildReq(cfgA)), retrievalApi.query(buildReq(cfgB))]);
      setResA(ra.success && ra.data ? ra.data : null);
      setResB(rb.success && rb.data ? rb.data : null);
      // 2026-11-14 (audit RET-2): a refusal with no reason was said in English
      // whatever the language (« A failed »); it is a sentence of the locales now.
      if (!ra.success) setError(ra.error || t('retrieval.cmpFailed', { side: 'A' }));
      else if (!rb.success) setError(rb.error || t('retrieval.cmpFailed', { side: 'B' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const fieldStyle: React.CSSProperties = {
    background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', borderRadius: '6px',
    color: 'var(--text-primary)', fontSize: '12px', padding: '4px 6px', outline: 'none',
  };

  // RET-2: the tuning labels and modes through t() (the terms the wiki cites,
  // translatable now), at 12 px instead of hard-coded words at 10 px.
  const labelStyle: React.CSSProperties = { fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '2px' };
  const renderConfig = (label: string, cfg: TuneConfig, set: (c: TuneConfig) => void) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>{label}</span>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={labelStyle}>
          {t('retrieval.cmpTopK')}
          <input type="number" min={1} max={50} value={cfg.topK} onChange={e => set({ ...cfg, topK: Math.max(1, Number(e.target.value) || 1) })} style={{ ...fieldStyle, width: '56px' }} />
        </label>
        <label style={labelStyle}>
          {t('retrieval.cmpMode')}
          <CustomSelect
            width="104px"
            value={cfg.queryMode}
            onChange={v => set({ ...cfg, queryMode: v as TuneConfig['queryMode'] })}
            options={[
              { value: '',        label: t('retrieval.modeDefault') },
              { value: 'HYBRID',  label: t('retrieval.modeHybrid') },
              { value: 'UNIFIED', label: t('retrieval.modeUnified') },
            ]}
          />
        </label>
        <label style={labelStyle}>
          {t('retrieval.cmpLambda')}
          <input type="number" min={0} max={1} step={0.1} placeholder="—" value={cfg.rerankLambda} onChange={e => set({ ...cfg, rerankLambda: e.target.value })} style={{ ...fieldStyle, width: '56px' }} />
        </label>
        <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '12px' }}>
          <input type="checkbox" checked={cfg.recencyBias} onChange={e => set({ ...cfg, recencyBias: e.target.checked })} />
          {t('retrieval.recency')}
        </label>
      </div>
    </div>
  );

  const renderResult = (res: QueryResult | null, isWinner: boolean) => {
    if (!res) return <div style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '12px' }}>—</div>;
    const sorted = [...res.sources].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', fontFamily: 'monospace', color: 'var(--text-muted)' }}>
          <span style={{ fontWeight: 700, color: scoreColor(res.topScore) }}>
            {typeof res.topScore === 'number' ? res.topScore.toFixed(3) : '—'}
          </span>
          {isWinner && <Trophy size={11} style={{ color: 'var(--accent-success-text)' }} />}
          <span style={{ marginLeft: 'auto' }}>{res.count}× · {res.embedMs + res.queryMs}ms</span>
        </div>
        {sorted.length === 0 ? (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('retrieval.noSources')}</span>
        ) : sorted.map((s, i) => (
          <div key={i} style={{ display: 'flex', gap: '6px', fontSize: '10px', borderTop: '1px solid var(--border-subtle)', paddingTop: '4px', minWidth: 0 }}>
            <span style={{ flexShrink: 0, minWidth: '34px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: scoreColor(s.score) }}>
              {typeof s.score === 'number' ? s.score.toFixed(2) : '—'}
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ color: 'var(--synapse-cyan)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.vault}</div>
              <div style={{
                color: 'var(--text-secondary)', lineHeight: 1.35, wordBreak: 'break-word',
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              }}>{s.preview}</div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const winA = !!resA?.topScore && (!resB?.topScore || resA.topScore >= resB.topScore);
  const winB = !!resB?.topScore && (!resA?.topScore || resB.topScore > resA.topScore);

  return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>{t('retrieval.comparatorHint')}</p>
          {/* Query + scope */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !busy) run(); }}
              placeholder={t('retrieval.queryPlaceholder')}
              style={{ ...fieldStyle, flex: 1, minWidth: '220px', fontSize: '12px', padding: '7px 10px' }}
            />
            <CustomSelect
              width="180px"
              value={vaultId}
              onChange={setVaultId}
              options={[
                { value: '', label: t('retrieval.federated') },
                ...vaults.map(v => ({ value: v.id, label: v.name })),
              ]}
            />
            <button onClick={run} disabled={busy} style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 14px', fontSize: '12px', fontWeight: 600,
              borderRadius: '6px', border: 'none', background: 'var(--synapse-cyan)', color: 'var(--bg-void)', cursor: 'pointer',
            }}>
              {busy ? <Loader size={13} className="spin-animation" /> : <Play size={13} />} {busy ? t('retrieval.running') : t('retrieval.run')}
            </button>
          </div>

          {error && <span role="alert" style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{error}</span>}

          {/* A / B configs + results */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', minWidth: 0 }}>
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px', border: `1px solid ${winA ? 'var(--accent-success-text)' : 'var(--border-subtle)'}`, borderRadius: '6px' }}>
              {renderConfig('A', cfgA, setCfgA)}
              {renderResult(resA, winA && !!resB)}
            </div>
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px', border: `1px solid ${winB ? 'var(--accent-success-text)' : 'var(--border-subtle)'}`, borderRadius: '6px' }}>
              {renderConfig('B', cfgB, setCfgB)}
              {renderResult(resB, winB)}
            </div>
          </div>
        </div>
  );
}
