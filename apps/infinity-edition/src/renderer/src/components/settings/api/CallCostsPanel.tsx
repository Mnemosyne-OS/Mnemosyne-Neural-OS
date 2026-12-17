// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CallCostsPanel — what every model call spent, from the local journal.
 *
 * Two kinds of row, kept visually apart because they are not equally true:
 *
 *  - DÉBITÉ (Mnemosyne Cloud): metered by the gate's proxy against the wallet. The
 *    authoritative amount lives there; this page shows the call's shape, not a
 *    figure it invented.
 *  - ESTIMÉ (BYOK): the call went straight from this machine to the provider with
 *    the user's key. Nobody else saw it, so no price is knowable here — the user
 *    supplies the rate, the journal supplies the token counts.
 *
 * Putting both in one column would invite the reader to trust them equally. A cost
 * that cannot be said renders as "—", never as 0: a zero claims the call was free.
 *
 * @module components/settings/api/CallCostsPanel
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsLoader } from '../SettingsLoader';
import { fmtMs } from './callCostsFormat';

interface CallRow {
  ts: number;
  provider: string;
  model: string;
  route: 'byok' | 'sponsored' | 'local' | 'selfhosted';
  /** Wall-clock latency of the call. Optional: a row from an older journal may not carry one. */
  ms?: number;
  tokensIn?: number;
  tokensOut?: number;
  ok: boolean;
  error?: string;
  /** [DOC-129] 'verify' = a verified answer's second pass; 'hermes' = served to Hermes Agent by the brain proxy; 'nocturnal' = the night sorter naming its groups on a manual run; 'voice-early' = a spoken answer started during the silence (doc 31 §12.13), adopted by its turn or dropped. */
  purpose?: 'verify' | 'hermes' | 'nocturnal' | 'voice-early';
  costUsd: number | null;
  /** The provider reported one side of the tokens only: `costUsd` is a floor (D12). */
  costFloor?: boolean;
}

interface Summary {
  calls: number;
  tokensIn: number;
  tokensOut: number;
  /** Calls whose estimate is a floor — the known total is then a floor too (D12). */
  floorCalls?: number;
  knownCostUsd: number;
  unpricedCalls: number;
}

/** A journal cell. 11px at least (INT-17, 2026-11-14): 10.5px was read with a magnifier. */
const cell: React.CSSProperties = {
  padding: '4px 6px', fontSize: '11px', whiteSpace: 'nowrap',
  overflow: 'hidden', textOverflow: 'ellipsis',
};

/** Four decimals: a single cheap call is worth a fraction of a cent, and rounding it to $0.00 would read as free. */
function usd(v: number): string {
  return `$${v.toFixed(4)}`;
}

function tokens(n?: number): string {
  return n == null ? '—' : n.toLocaleString();
}

export function CallCostsPanel(): JSX.Element {
  const { t } = useI18n();
  const [rows, setRows] = useState<CallRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /**
   * The gate's own trail for sponsored calls. Kept in its own state and its own
   * section — merging it into the local journal would mean joining two independent
   * logs on a timestamp, i.e. inventing a correspondence neither of them records.
   */
  const [gate, setGate] = useState<{ entries: Array<{ at: string; model: string; inputTokens: number; outputTokens: number; costUsdMicro: number }>; usedUsdMicro: number; capped: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.mnemo?.model?.getCallLog?.(500);
      if (!res?.success || !res.data) {
        setError(res?.error ?? t('api.costs.unavailable'));
        setLoading(false);
        return;
      }
      setRows(res.data.entries);
      setSummary(res.data.summary);
      setError('');

      // Best-effort and separate: no wallet, no credit account or simply offline
      // are all normal here, and none of them should blank the local journal.
      try {
        const g = await window.mnemo?.credits?.usage?.();
        if (g?.success && g.data) setGate(g.data);
        else setGate(null);
      } catch (e) {
        console.error('[CallCostsPanel] credits.usage failed:', e);
        setGate(null);
      }
    } catch (e) {
      console.error('[CallCostsPanel] getCallLog failed:', e);
      setError(e instanceof Error ? e.message : String(e));
    }
    setLoading(false);
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  /**
   * IPC handlers here return `{ success, error }` and never throw, so the catch
   * below sees NOTHING of a refusal — the old body awaited the call, ignored the
   * verdict and reloaded, which redraws the same rows. A user pressing Clear on a
   * journal that cannot be written watched the list stay exactly as it was, with
   * no word, and pressed again.
   */
  async function clear() {
    try {
      // A bridge that does not expose the channel is a refusal too: optional
      // chaining would have made it a no-op followed by a reassuring reload.
      const call = window.mnemo?.model?.clearCallLog;
      if (typeof call !== 'function') { setError(t('api.costs.clear_failed')); return; }
      const res = await call();
      if (res && !res.success) {
        setError(res.error ?? t('api.costs.clear_failed'));
        return;
      }
      await load();
    } catch (e) {
      console.error('[CallCostsPanel] clearCallLog failed:', e);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    // Bare content: its card in Settings › Intelligence › Costs carries the frame.
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* Totals. The count of calls that could NOT be priced sits next to the total,
          because a sum that silently drops them misrepresents its own coverage. */}
      <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'baseline' }}>
        {/* 🎭 An UNREAD journal is not an empty one. Until the read lands (and
            after one that failed) `summary` is null, and `?? 0` printed
            "0 calls · $0.0000 known" — the header of this file says a cost that
            cannot be said renders as a dash, never as a zero, because a zero
            claims the calls were free. The dash is the same one the token
            columns have always used. */}
        <span style={{ fontSize: '11px', color: 'var(--text-primary)' }}>
          {summary ? summary.calls : '—'} {t('api.costs.calls')}
        </span>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          ↑ {tokens(summary?.tokensIn)} · ↓ {tokens(summary?.tokensOut)}
        </span>
        <span style={{ fontSize: '11px', color: 'var(--text-primary)' }}>
          {summary ? `${(summary.floorCalls ?? 0) > 0 ? '≥ ' : ''}${usd(summary.knownCostUsd)}` : '—'} {t('api.costs.known')}
        </span>
        {(summary?.unpricedCalls ?? 0) > 0 && (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {summary?.unpricedCalls} {t('api.costs.unpriced')}
          </span>
        )}
        <button
          onClick={() => { void clear(); }}
          style={{
            marginLeft: 'auto', fontSize: '12px', padding: '3px 9px', borderRadius: '6px',
            background: 'transparent', border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)', cursor: 'pointer',
          }}
        >
          {t('api.costs.clear')}
        </button>
      </div>

      <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
        {t('api.costs.byok_note')}
      </p>

      {error && (
        <p style={{ fontSize: '11px', color: 'var(--accent-danger-text)', margin: 0 }}>{error}</p>
      )}

      {/* DÉBITÉ — the gate's accounting. Its own section, its own totals: these are
          the only authoritative figures for sponsored calls, and standing them next
          to our estimates in one column would invite equal trust in both. */}
      {gate && gate.entries.length > 0 && (
        <div style={{
          padding: '8px 10px', borderRadius: '8px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          display: 'flex', flexDirection: 'column', gap: '5px',
        }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'baseline', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
              {t('api.costs.debited_title')}
            </span>
            <span style={{ fontSize: '11px', color: 'var(--text-primary)' }}>
              {usd(gate.usedUsdMicro / 1_000_000)} {t('api.costs.used_total')}
            </span>
          </div>
          <div style={{ maxHeight: '150px', overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
              <tbody>
                {gate.entries.map((e, i) => (
                  <tr key={`${e.at}-${i}`} style={{ borderTop: i === 0 ? 'none' : '1px solid var(--border-subtle)' }}>
                    <td style={{ ...cell, width: '20%', color: 'var(--text-muted)' }}>
                      {new Date(e.at).toLocaleTimeString()}
                    </td>
                    <td style={{ ...cell, width: '38%', color: 'var(--text-secondary)' }} title={e.model}>{e.model}</td>
                    <td style={{ ...cell, width: '14%', textAlign: 'right', color: 'var(--text-secondary)' }}>{tokens(e.inputTokens)}</td>
                    <td style={{ ...cell, width: '14%', textAlign: 'right', color: 'var(--text-secondary)' }}>{tokens(e.outputTokens)}</td>
                    <td style={{ ...cell, width: '14%', textAlign: 'right', color: 'var(--text-primary)' }}>
                      {usd(e.costUsdMicro / 1_000_000)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {gate.capped && (
            // The rows can total less than the balance movement, and that is by
            // design. Unsaid, the difference would look like an accounting error.
            <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>{t('api.costs.capped_note')}</p>
          )}
        </div>
      )}

      {loading ? (
        <SettingsLoader compact label={t('api.costs.loading')} />
      ) : rows.length === 0 ? (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>{t('api.costs.empty')}</p>
      ) : (
        <div style={{ maxHeight: '260px', overflowY: 'auto', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <thead>
              <tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}>
                <th style={{ ...cell, width: '14%' }}>{t('api.costs.when')}</th>
                <th style={{ ...cell, width: '26%' }}>{t('api.costs.model')}</th>
                <th style={{ ...cell, width: '12%' }}>{t('api.costs.route')}</th>
                <th style={{ ...cell, width: '12%', textAlign: 'right' }}>↑</th>
                <th style={{ ...cell, width: '12%', textAlign: 'right' }}>↓</th>
                <th style={{ ...cell, width: '11%', textAlign: 'right' }}>{t('api.costs.latency')}</th>
                <th style={{ ...cell, width: '13%', textAlign: 'right' }}>{t('api.costs.cost')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.ts}-${i}`} style={{ borderTop: '1px solid var(--border-subtle)' }}>
                  <td style={{ ...cell, color: 'var(--text-muted)' }}>
                    {new Date(r.ts).toLocaleTimeString()}
                  </td>
                  <td style={{ ...cell, color: r.ok ? 'var(--text-secondary)' : 'var(--accent-danger-text)' }}
                      title={r.error ? `${r.model} — ${r.error}` : r.model}>
                    {/* [DOC-129] A verified answer's second pass is its own line, named. */}
                    {r.purpose === 'verify' && <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{t('api.costs.purposeVerify')}</span>}
                    {r.purpose === 'hermes' && <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{t('api.costs.purposeHermes')}</span>}
                    {r.purpose === 'nocturnal' && <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{t('api.costs.purposeNocturnal')}</span>}
                    {r.purpose === 'voice-early' && <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{t('api.costs.purposeVoiceEarly')}</span>}
                    {r.model}
                  </td>
                  <td style={{ ...cell, color: 'var(--text-muted)' }}>
                    {/* A call to the user's own server is neither debited nor
                        estimable: nobody is billed per call and their hardware
                        cost is not ours to guess. It says where it went. */}
                    {r.route === 'sponsored' ? t('api.costs.debited')
                      : r.route === 'selfhosted' ? t('api.costs.selfhosted')
                      : t('api.costs.estimated')}
                  </td>
                  <td style={{ ...cell, textAlign: 'right', color: 'var(--text-secondary)' }}>{tokens(r.tokensIn)}</td>
                  <td style={{ ...cell, textAlign: 'right', color: 'var(--text-secondary)' }}>{tokens(r.tokensOut)}</td>
                  {/* Measured by the journal on every call and, until A5, shown nowhere. */}
                  <td data-testid="call-latency" style={{ ...cell, textAlign: 'right', color: 'var(--text-secondary)' }}>{fmtMs(r.ms)}</td>
                  <td style={{ ...cell, textAlign: 'right', color: r.costUsd == null ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                    {/* Never Number(costUsd): null must stay a dash. A floor
                        (one side of the tokens unreported) says so with ≥. */}
                    {r.costUsd == null ? '—' : `${r.costFloor ? '≥ ' : ''}${usd(r.costUsd)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
