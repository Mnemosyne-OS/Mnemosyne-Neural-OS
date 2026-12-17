// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreditPriceTable — what a message costs on Mnemosyne OS credits, read from
 * the gate's public price list (GET /api/credits/prices, cached in main).
 *
 * Shown in Settings › AI & Models › Credits and, compact, on the buy screen:
 * credits are spent per call, so the person reads the price per million
 * tokens of each provider BEFORE buying. The figures are the gate's billed
 * prices, never computed here. Unreachable gate = "prices unavailable", never
 * an old figure shown as current.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { countryKey, formatPriceUsd, type CreditPriceList } from './creditPriceFormat';

type State =
  | { phase: 'loading' }
  | { phase: 'error' }
  | { phase: 'data'; list: CreditPriceList };

const cell: React.CSSProperties = { padding: '6px 8px', textAlign: 'left', verticalAlign: 'top' };
const num: React.CSSProperties = { ...cell, textAlign: 'right', fontFamily: 'var(--font-mono, monospace)', whiteSpace: 'nowrap' };

export function CreditPriceTable({ compact = false }: { compact?: boolean }) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async (fresh = false) => {
    setState({ phase: 'loading' });
    try {
      const res = await window.mnemo.credits.prices({ fresh });
      if (!mounted.current) return;
      setState(res.success && res.data ? { phase: 'data', list: res.data } : { phase: 'error' });
    } catch (err) {
      console.error('[CreditPriceTable] prices failed:', err);
      if (mounted.current) setState({ phase: 'error' });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const country = (raw: string) => {
    const key = countryKey(raw);
    const said = key ? t(key) : raw;
    return said === key ? raw : said;
  };

  if (state.phase === 'loading') {
    return <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>{t('api.creditsTab.loading')}</p>;
  }
  if (state.phase === 'error') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>{t('api.creditsTab.unavailable')}</p>
        <button
          type="button"
          onClick={() => { void load(true); }}
          style={{
            background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '6px',
            color: 'var(--text-secondary)', fontSize: '12px', padding: '3px 9px', cursor: 'pointer',
          }}
        >{t('api.creditsTab.retry')}</button>
      </div>
    );
  }

  const { list } = state;
  const rows = list.providers.flatMap((p) => p.models.map((m, i) => ({ p, m, first: i === 0 })));
  const visible = compact ? rows.filter((r) => r.p.open) : rows;
  const asOf = new Date(list.asOf).toLocaleString(lang);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '6px' : '10px' }}>
      {!compact && (
        <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
          {t('api.creditsTab.pricesLead')}
        </p>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: compact ? '11px' : '12px', color: 'var(--text-primary)' }}>
        <thead>
          <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)' }}>
            <th style={cell}>{t('api.creditsTab.colProvider')}</th>
            {!compact && <th style={cell}>{t('api.creditsTab.colModel')}</th>}
            <th style={{ ...num, fontFamily: 'inherit' }}>{t('api.creditsTab.colIn')}</th>
            <th style={{ ...num, fontFamily: 'inherit' }}>{t('api.creditsTab.colOut')}</th>
            {!compact && <th style={cell}>{t('api.creditsTab.colStatus')}</th>}
          </tr>
        </thead>
        <tbody>
          {visible.map(({ p, m, first }) => (
            <tr key={`${p.door}:${m.model}`} style={{ borderBottom: '1px solid var(--border-subtle)', opacity: p.open ? 1 : 0.6 }}>
              <td style={cell}>
                {first || compact ? (
                  <>
                    <span style={{ fontWeight: 600 }}>{p.company}</span>
                    <span style={{ color: 'var(--text-muted)' }}> · {country(p.country)}</span>
                    {/* Compact drops the model column: a provider with two
                        models would show two identical rows with two prices. */}
                    {compact && p.models.length > 1 && (
                      <span style={{ display: 'block', fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)' }}>{m.model}</span>
                    )}
                  </>
                ) : null}
              </td>
              {!compact && <td style={{ ...cell, fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)' }}>{m.model}</td>}
              <td style={num}>{formatPriceUsd(m.inputPerMTokUsd)}</td>
              <td style={num}>{formatPriceUsd(m.outputPerMTokUsd)}</td>
              {!compact && (
                <td style={{ ...cell, color: p.open ? 'var(--accent-success-text, var(--text-primary))' : 'var(--text-muted)' }}>
                  {first ? (p.open ? t('api.creditsTab.statusOpen') : t('api.creditsTab.statusClosed')) : null}
                  {first && p.textOnly ? <span style={{ color: 'var(--text-muted)' }}> · {t('api.creditsTab.textOnly')}</span> : null}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {!compact && list.images.length > 0 && (
        <>
          <p style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', margin: '6px 0 0' }}>
            {t('api.creditsTab.imagesTitle')}
          </p>
          {!list.imagesAvailable && (
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>{t('api.creditsTab.imagesUnavailable')}</p>
          )}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', color: 'var(--text-primary)', opacity: list.imagesAvailable ? 1 : 0.6 }}>
            <tbody>
              {list.images.map((img) => (
                <tr key={img.model} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td style={{ ...cell, fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)' }}>{img.model}</td>
                  <td style={num}>{formatPriceUsd(img.perImageUsd)} {t('api.creditsTab.perImage')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
        {compact ? t('api.creditsTab.compactNote') : t('api.creditsTab.asOf', { date: asOf })}
      </p>
    </div>
  );
}
