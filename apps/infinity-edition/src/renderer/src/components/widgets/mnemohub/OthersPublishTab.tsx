// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OthersPublishTab — the founder's « To publish » tab of MnemoHub (doc 62 §15).
 *
 * The approved submissions that come from ANOTHER developer's wallet, each
 * with its author, version, repository and declared permissions, and the same
 * « Publish now » the founder's own apps get in « My apps »: it calls
 * `catalog:publish`, the one in-app publish path (`publishSubmission` in main),
 * never a copy of it. Nothing publishes without the founder pressing it.
 *
 * @module mnemohub/OthersPublishTab
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { othersPublishRows, publishErrorKey, type OthersRecord, type OthersRow } from './othersPublishModel';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** The reviewer list signs a challenge, then reads the repos of the approved records. */
const LIST_DEADLINE_MS = 45_000;
/** Main bounds each publish step (≈ 2 min in the worst case); past that, the
 *  catalog MAY have been written, which `publishErrorKey` says. */
const PUBLISH_DEADLINE_MS = 150_000;

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; code: string }
  | { kind: 'data'; records: OthersRecord[]; catalogIds: ReadonlySet<string> | null };

async function readCatalogIds(): Promise<ReadonlySet<string> | null> {
  try {
    const res = await withDeadlineCode(window.mnemo.catalog.get({ fresh: true }), 'CATALOG_DEADLINE');
    return res.success && res.data ? new Set(res.data.apps.map((a) => a.id)) : null;
  } catch (err) {
    console.warn('[OthersPublishTab] catalog read failed:', err);
    return null;
  }
}

export function OthersPublishTab({ t, onInstallFromRepo }: {
  t: T;
  /** Opens the Hub's external-cartridge door prefilled with this repository. */
  onInstallFromRepo: (repoUrl: string) => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [running, setRunning] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { ok: true } | { ok: false; code: string }>>({});
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      const [res, catalogIds] = await Promise.all([
        withDeadlineCode(window.mnemo.submissions.reviewList(), 'LIST_DEADLINE', LIST_DEADLINE_MS),
        readCatalogIds(),
      ]);
      if (!aliveRef.current) return;
      if (!res.success || !res.data) { setLoad({ kind: 'error', code: res.error ?? 'UNKNOWN' }); return; }
      setLoad({ kind: 'data', records: res.data.submissions, catalogIds });
    } catch (err) {
      console.warn('[OthersPublishTab] review list failed:', err);
      if (aliveRef.current) setLoad({ kind: 'error', code: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const publish = async (row: OthersRow) => {
    const id = row.record.id;
    setRunning(id);
    try {
      const res = await withDeadlineCode(window.mnemo.submissions.publish(id), 'PUBLISH_DEADLINE', PUBLISH_DEADLINE_MS);
      if (!aliveRef.current) return;
      setResults((prev) => ({ ...prev, [id]: res.success ? { ok: true } : { ok: false, code: res.error ?? 'UNKNOWN' } }));
      // approved → published → listed: re-read both the gate and the catalog.
      if (res.success) await refresh();
    } catch (err) {
      console.warn('[OthersPublishTab] publish failed:', err);
      if (aliveRef.current) setResults((prev) => ({ ...prev, [id]: { ok: false, code: err instanceof Error ? err.message : String(err) } }));
    } finally {
      if (aliveRef.current) setRunning(null);
    }
  };

  const header = (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-primary)' }}>{t('hub.others.title')}</h3>
        <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>{t('hub.others.intro')}</p>
      </div>
      <button
        type="button"
        className="hub-action-btn"
        onClick={() => { void refresh(); }}
        disabled={load.kind === 'loading'}
        style={secondaryBtn}
      >{t('hub.others.refresh')}</button>
    </div>
  );

  let body: ReactNode;
  if (load.kind === 'loading') {
    body = <p role="status" style={muted}>{t('hub.others.loading')}</p>;
  } else if (load.kind === 'error') {
    body = (
      <div role="alert" style={{ ...muted, color: 'var(--hub-red)' }}>
        {t('hub.others.error')} <code>{load.code}</code>{' '}
        <button type="button" className="hub-action-btn" onClick={() => { void refresh(); }} style={secondaryBtn}>{t('hub.others.retry')}</button>
      </div>
    );
  } else {
    const rows = othersPublishRows(load.records, load.catalogIds);
    body = rows.length === 0
      ? <p style={muted}>{t('hub.others.empty')}</p>
      : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {rows.map((row) => (
            <OthersRowCard
              key={row.record.id}
              row={row}
              t={t}
              running={running === row.record.id}
              busy={running !== null}
              result={results[row.record.id]}
              onPublish={() => { void publish(row); }}
              onInstall={() => onInstallFromRepo(row.record.payload.repoUrl)}
            />
          ))}
        </ul>
      );
  }

  return <section style={{ padding: '4px 0 20px' }}>{header}{body}</section>;
}

function OthersRowCard({ row, t, running, busy, result, onPublish, onInstall }: {
  row: OthersRow;
  t: T;
  running: boolean;
  busy: boolean;
  result: { ok: true } | { ok: false; code: string } | undefined;
  onPublish: () => void;
  onInstall: () => void;
}) {
  const { record } = row;
  const p = record.payload;
  const stateKey = row.state === 'to_publish' ? 'hub.others.stateToPublish' : row.state === 'listed' ? 'hub.others.stateListed' : 'hub.others.statePublished';
  const stateColor = row.state === 'to_publish' ? 'var(--hub-amber)' : 'var(--hub-accent)';
  const openRepo = () => {
    try { window.mnemo?.openExternal?.(p.repoUrl); }
    catch (err) { console.error('[OthersPublishTab] openExternal failed:', err); }
  };
  return (
    <li style={{
      border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '12px 14px',
      background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {record.localIconUrl
          ? <img src={record.localIconUrl} alt="" width={32} height={32} style={{ borderRadius: '8px', flexShrink: 0 }} />
          : <span aria-hidden style={{ fontSize: '1.6rem', width: 32, textAlign: 'center', flexShrink: 0 }}>{p.icon}</span>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.92rem' }}>{p.name}</div>
          <div style={{ fontFamily: 'monospace', fontSize: '0.72rem', color: 'var(--text-muted)' }}>{p.appId}</div>
        </div>
        <span style={{
          fontSize: '0.72rem', fontWeight: 600, color: stateColor, padding: '3px 8px', borderRadius: '999px',
          border: `1px solid color-mix(in srgb, ${stateColor} 45%, transparent)`,
        }}>{t(stateKey)}</span>
      </div>

      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', gap: '4px 12px', margin: '10px 0 0', fontSize: '0.78rem' }}>
        <dt style={label}>{t('hub.others.author')}</dt>
        <dd style={value}>
          {record.developerAlias ? <>{record.developerAlias} · </> : null}
          <span style={{ fontFamily: 'monospace', fontSize: '0.72rem' }}>{p.wallet}</span>
        </dd>
        <dt style={label}>{t('hub.others.version')}</dt>
        <dd style={value}>{row.version ? `v${row.version}` : '—'}</dd>
        <dt style={label}>{t('hub.others.repo')}</dt>
        <dd style={value}>
          <button type="button" onClick={openRepo} style={linkBtn}>{p.repoUrl}</button>
        </dd>
        <dt style={label}>{t('hub.others.permissions')}</dt>
        <dd style={value}>
          {row.permissions === null ? '—' : (
            <>
              {row.permissions.list.length === 0
                ? t('hub.others.noPermission')
                : row.permissions.list.map((perm) => <code key={perm} style={chip}>{perm}</code>)}
              <span style={{ color: 'var(--text-muted)' }}> · {t(row.permissions.source === 'repo' ? 'hub.others.fromRepo' : 'hub.others.fromLocal')}</span>
            </>
          )}
        </dd>
      </dl>

      {row.versionDiffers && (
        <p style={{ ...muted, margin: '8px 0 0' }}>{t('hub.others.versionDiffers', { repo: row.versionDiffers.repo, local: row.versionDiffers.local })}</p>
      )}

      {row.state === 'to_publish' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '10px' }}>
          {row.canPublish ? (
            <button
              type="button"
              className="hub-action-btn"
              onClick={onPublish}
              disabled={busy}
              style={primaryBtn}
            >{running ? t('hub.others.publishing') : `🚀 ${t('hub.others.publish')}`}</button>
          ) : (
            <>
              <span style={muted}>{t('hub.others.notInstalled')}</span>
              <button type="button" className="hub-action-btn" onClick={onInstall} style={secondaryBtn}>{t('hub.others.install')}</button>
            </>
          )}
        </div>
      )}

      {result && (
        result.ok
          ? <p role="status" style={{ ...muted, color: 'var(--hub-accent)', margin: '8px 0 0' }}>🎉 {t('hub.others.done')}</p>
          : <p role="alert" style={{ ...muted, color: 'var(--hub-red)', margin: '8px 0 0' }}>{t(publishErrorKey(result.code))} <code>{result.code}</code></p>
      )}
    </li>
  );
}

const muted: CSSProperties = { margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 };
const label: CSSProperties = { color: 'var(--text-muted)' };
const value: CSSProperties = { margin: 0, color: 'var(--text-primary)', minWidth: 0, overflowWrap: 'anywhere' };
const chip: CSSProperties = {
  display: 'inline-block', marginRight: '6px', padding: '1px 6px', borderRadius: '6px', fontSize: '0.72rem',
  background: 'color-mix(in srgb, var(--hub-amber) 12%, transparent)', color: 'var(--text-primary)',
};
const linkBtn: CSSProperties = {
  background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--hub-accent)',
  fontSize: '0.78rem', textAlign: 'left', overflowWrap: 'anywhere',
};
const secondaryBtn: CSSProperties = {
  background: 'var(--active-bg)', border: '1px solid var(--active-border)', borderRadius: '8px',
  color: 'var(--text-primary)', fontSize: '0.76rem', padding: '6px 12px', cursor: 'pointer', outline: 'none', flexShrink: 0,
};
const primaryBtn: CSSProperties = {
  background: 'color-mix(in srgb, var(--hub-accent) 18%, transparent)',
  border: '1px solid color-mix(in srgb, var(--hub-accent) 55%, transparent)', borderRadius: '8px',
  color: 'var(--text-primary)', fontSize: '0.8rem', fontWeight: 600, padding: '7px 14px', cursor: 'pointer', outline: 'none',
};
