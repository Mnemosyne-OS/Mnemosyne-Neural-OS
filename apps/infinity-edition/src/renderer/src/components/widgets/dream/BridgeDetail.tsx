// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BridgeDetail — one dream bridge: both memories side by side, the numbers,
 * the human's status, and "explain" (doc 193 §2.5). Three states each for the
 * detail read and for the explanation.
 */
import { useEffect, useState, useCallback } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { STATUSES, formatDay, type BridgeStatus } from './bridgeExplorerModel';

type Detail = NonNullable<Awaited<ReturnType<typeof window.mnemo.dream.getBridge>>['data']>;

/** The explanation waits on a model: 90 s in main, a little more here. */
const EXPLAIN_TIMEOUT_MS = 100_000;

interface Props {
  bridgeKey: string;
  /** The list is the source of truth for the status (keyboard edits land there). */
  status: BridgeStatus;
  onStatus: (keys: string[], status: BridgeStatus) => void;
  /** Main took the pair out of "new" on open: mirror it in the list. */
  onSeen: (key: string) => void;
}

function SidePanel({ side, text, title }: { side: DreamBridgeSideView; text: string | null; title: string }) {
  const { t } = useI18n();
  return (
    <div className="bx-hud bx-mem">
      <div className="bx-mem-head">
        <span className="bx-lab">{title}</span>
        <span className="bx-pill">{side.vaultLabel ?? '?'}</span>
        <span className="bx-lab">{side.spine || '—'}</span>
        <span className="bx-lab bx-mono">#{side.id}</span>
        {side.state !== 'resolved' && (
          <span className={`bx-badge ${side.state === 'inferred' ? 'warn' : 'bad'}`}>{t(`bridges.side.${side.state}`)}</span>
        )}
      </div>
      {text ? (
        <div className="bx-mem-text">{text}</div>
      ) : (
        <div className="bx-hint">
          {side.state === 'ambiguous'
            ? t('bridges.side_ambiguous', { n: side.candidates })
            : t('bridges.side_missing')}
        </div>
      )}
    </div>
  );
}

/** One bridge in full: both memories, its numbers, its status, its explanation. */
export default function BridgeDetail({ bridgeKey, status, onStatus, onSeen }: Props) {
  const { t, lang } = useI18n();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [explaining, setExplaining] = useState(false);
  const [explainMsg, setExplainMsg] = useState<string | null>(null);

  useEffect(function readBridge() {
    let alive = true;
    setLoading(true); setError(null); setExplainMsg(null);
    withIpcTimeout(window.mnemo.dream.getBridge({ key: bridgeKey }), 'dream.getBridge')
      .then((res) => {
        if (!alive) return;
        if (res?.success && res.data) {
          setDetail(res.data);
          if (res.data.bridge.status === 'seen') onSeen(bridgeKey);
        } else {
          setDetail(null);
          setError(res?.error ?? 'unknown');
        }
      })
      .catch((err: unknown) => { if (alive) { setDetail(null); setError(err instanceof Error ? err.message : String(err)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [bridgeKey, onSeen]);

  const explain = useCallback(async function explainImpl(regenerate: boolean) {
    setExplaining(true); setExplainMsg(null);
    try {
      const res = await withIpcTimeout(
        window.mnemo.dream.explainBridge({ key: bridgeKey, regenerate, lang }),
        'dream.explainBridge', EXPLAIN_TIMEOUT_MS,
      );
      if (!res?.success) {
        setExplainMsg(res?.error === 'unresolved' ? t('bridges.explain_unresolved') : t('bridges.explain_failed'));
        return;
      }
      if (res.data?.skipped) {
        setExplainMsg(res.data.skipped === 'cap' ? t('bridges.explain_cap', { cap: res.data.cap ?? 0 }) : t('bridges.explain_off'));
        return;
      }
      const explanation = res.data?.explanation;
      if (explanation) {
        setDetail((d) => d ? {
          ...d, explanation,
          explain: { ...d.explain, used: res.data?.used ?? d.explain.used },
        } : d);
      }
    } catch (err) {
      console.warn('[BridgeDetail] explain failed:', err);
      setExplainMsg(t('bridges.explain_failed'));
    } finally {
      setExplaining(false);
    }
  }, [bridgeKey, lang, t]);

  if (loading) return <div className="bx-empty bx-lab">{t('bridges.loading')}</div>;
  if (error || !detail) return <div className="bx-empty bx-error">{t('bridges.error')} · {error}</div>;

  const b = detail.bridge;
  const ex = detail.explanation;
  const route = detail.explain;
  const canExplain = b.resolution !== 'unresolved' && route.enabled;
  const cost = route.mode === 'cloud'
    ? t('bridges.explain_cost_cloud', { used: route.used, cap: route.cap })
    : t('bridges.explain_cost_local', { used: route.used, cap: route.cap });

  const setStatus = (s: BridgeStatus) => onStatus([b.key], s);

  return (
    <>
      <div className="bx-sides">
        <SidePanel side={b.a} text={detail.a.text} title={t('bridges.mem_a')} />
        <SidePanel side={b.b} text={detail.b.text} title={t('bridges.mem_b')} />
      </div>

      <div className="bx-facts">
        <div><span className="bx-lab">{t('bridges.fact_cosine')}</span><span className="bx-mono">{b.cosine.toFixed(3)}</span></div>
        <div><span className="bx-lab">{t('bridges.fact_dbs')}</span><span className="bx-mono">{b.maxDbs.toFixed(4)}</span></div>
        <div><span className="bx-lab">{t('bridges.fact_seen')}</span><span className="bx-mono">×{b.sightings}</span></div>
        <div><span className="bx-lab">{t('bridges.fact_first')}</span><span className="bx-mono">{formatDay(b.firstSeen, lang)}</span></div>
        <div><span className="bx-lab">{t('bridges.fact_last')}</span><span className="bx-mono">{formatDay(b.lastSeen, lang)}</span></div>
        <div><span className="bx-lab">{t('bridges.fact_ledger')}</span><span>{b.ledgers.join(' · ')}</span></div>
      </div>

      <div className="bx-actions" role="group" aria-label={t('bridges.status_label')}>
        {/* "New" means never opened (doc 193 §2.3): it is not a status a click sets. */}
        {STATUSES.filter((s) => s !== 'new').map((s) => (
          <button key={s} type="button" className={status === s ? 'chosen' : ''} aria-pressed={status === s} onClick={() => setStatus(s)}>
            {t(`bridges.status.${s}`)}
          </button>
        ))}
      </div>

      <div className="bx-hud bx-explain">
        <div className="bx-explain-head">
          <span className="bx-lab">{t('bridges.explain_title')}</span>
          {ex && <span className="bx-badge">{t(`bridges.kind.${ex.kind}`)}</span>}
          {ex?.inferred && <span className="bx-badge warn">{t('bridges.side.inferred')}</span>}
          <span className="bx-grow" />
          <span className="bx-hint bx-mono">{route.enabled ? cost : t('bridges.explain_off')}</span>
          <button type="button" className="primary" disabled={!canExplain || explaining} onClick={() => void explain(!!ex)}>
            {explaining ? t('bridges.explain_running') : ex ? t('bridges.regenerate') : t('bridges.explain_btn')}
          </button>
        </div>
        {b.resolution === 'unresolved' && <div className="bx-hint">{t('bridges.explain_unresolved')}</div>}
        {explainMsg && <div className="bx-error">{explainMsg}</div>}
        {ex && (
          <>
            <div className="bx-explain-text">{ex.text}</div>
            <div className="bx-hint bx-mono">{ex.modelLabel} · {formatDay(ex.at, lang)}</div>
          </>
        )}
      </div>
    </>
  );
}
