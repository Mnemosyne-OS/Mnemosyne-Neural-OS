// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BridgeExplorer — every bridge the dream made, sorted, filtered, grouped,
 * each with a status the human sets (doc 193). A full view: Escape, the ✕,
 * or a click outside the panels closes it.
 *
 * The header's arithmetic is held by bridgeExplorerModel: shown + hidden =
 * total, and each status tile's count is over ALL bridges, not the filtered
 * ones, so the five tiles always sum to the total.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import BridgeDetail from './BridgeDetail';
import {
  applyView, facets, restoreView, formatDay, DEFAULT_VIEW, STATUSES, RESOLUTIONS, SORT_KEYS, GROUP_KEYS, UNKNOWN,
  type ExplorerView, type BridgeStatus, type Scope,
} from './bridgeExplorerModel';
import './bridgeExplorer.css';

type ListData = NonNullable<Awaited<ReturnType<typeof window.mnemo.dream.listBridges>>['data']>;
type Entry = ListData['bridges'][number];
type View = ReturnType<typeof applyView>;
type T = ReturnType<typeof useI18n>['t'];

const VIEW_KEY = 'mnemo.dreamBridges.view';
/** Rows drawn per batch: thousands of bridges must not mount at once. */
const PAGE = 200;

function loadView(): ExplorerView {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    return raw ? restoreView(JSON.parse(raw)) : DEFAULT_VIEW;
  } catch (err) {
    console.warn('[BridgeExplorer] stored view unreadable, using the default:', err);
    return DEFAULT_VIEW;
  }
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
  );
}

interface Props { onClose: () => void }

/** The full view over every dream bridge, portalled over the board. */
export default function BridgeExplorer({ onClose }: Props) {
  const { t, lang } = useI18n();
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<ExplorerView>(loadView);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [statusError, setStatusError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Same guard as BridgeDetail: a list that lands after the view closed is dropped.
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async function readBridges() {
    setLoading(true); setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.dream.listBridges(), 'dream.listBridges');
      if (!alive.current) return;
      if (res?.success && res.data) setData(res.data);
      else setError(res?.error ?? 'unknown');
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    try { localStorage.setItem(VIEW_KEY, JSON.stringify({ ...view, query: '' })); }
    catch (err) { console.warn('[BridgeExplorer] view not stored:', err); }
  }, [view]);

  const entries = useMemo(() => data?.bridges ?? [], [data]);
  const result = useMemo(() => applyView(entries, view), [entries, view]);
  const facet = useMemo(() => facets(entries), [entries]);
  const byStatus = useMemo(() => {
    const c: Record<BridgeStatus, number> = { new: 0, seen: 0, kept: 0, pinned: 0, dismissed: 0 };
    for (const e of entries) c[e.status]++;
    return c;
  }, [entries]);
  const byResolution = useMemo(() => {
    const c = { resolved: 0, inferred: 0, unresolved: 0 };
    for (const e of entries) c[e.resolution]++;
    return c;
  }, [entries]);

  // A new filter starts from the top of the list again.
  useEffect(() => { setLimit(PAGE); }, [view]);

  const patchStatus = useCallback((keys: string[], status: BridgeStatus) => {
    setData((d) => d ? { ...d, bridges: d.bridges.map((b) => (keys.includes(b.key) ? { ...b, status } : b)) } : d);
  }, []);

  const setStatus = useCallback(async function saveStatus(keys: string[], status: BridgeStatus) {
    if (keys.length === 0) return;
    setStatusError(null);
    const before = new Map(entries.filter((e) => keys.includes(e.key)).map((e) => [e.key, e.status]));
    patchStatus(keys, status);
    try {
      const res = await withIpcTimeout(window.mnemo.dream.setBridgeStatus({ keys, status }), 'dream.setBridgeStatus');
      if (!res?.success) throw new Error(res?.error ?? 'unknown');
    } catch (err) {
      // The screen showed a decision that was not saved: put it back and say so.
      for (const [k, s] of before) patchStatus([k], s);
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  }, [entries, patchStatus]);

  const onSeen = useCallback(function markSeen(key: string) {
    setData((d) => d ? { ...d, bridges: d.bridges.map((b) => (b.key === key && b.status === 'new' ? { ...b, status: 'seen' } : b)) } : d);
  }, []);

  // Keyboard: Escape closes, ↑/↓ walk the drawn list, K/P/D/S set the status.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA');
      // Captured and stopped: the canvas shortcuts must not act under this view.
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      if (typing) return;
      const list = result.visible;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        if (list.length === 0) return;
        const i = openKey ? list.findIndex((x) => x.key === openKey) : -1;
        const next = e.key === 'ArrowDown' ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
        const target = list[next];
        if (target) setOpenKey(target.key);
        if (next >= limit) setLimit(next + PAGE);
        return;
      }
      const map: Record<string, BridgeStatus> = { k: 'kept', p: 'pinned', d: 'dismissed', s: 'seen' };
      const s = map[e.key.toLowerCase()];
      if (s && openKey && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); void setStatus([openKey], s); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, result.visible, openKey, limit, setStatus]);

  // Keep the open row in view when the keyboard moves it.
  useEffect(() => {
    if (!openKey) return;
    listRef.current?.querySelector(`[data-key="${CSS.escape(openKey)}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [openKey]);

  const shownKeys = result.visible.map((e) => e.key);
  const selectedShown = shownKeys.filter((k) => selected.has(k));
  const allShownSelected = shownKeys.length > 0 && selectedShown.length === shownKeys.length;

  const body = (
    <div className="bx-root" role="dialog" aria-modal="true" aria-label={t('bridges.title')} onClick={onClose}>
      <button type="button" className="bx-close" title={t('bridges.close')} aria-label={t('bridges.close')} onClick={(e) => { e.stopPropagation(); onClose(); }}>
        <CloseIcon />
      </button>

      <div className="bx-top" onClick={(e) => e.stopPropagation()}>
        <span className="bx-title">{t('bridges.title')}</span>
        {data && <BridgeTally data={data} result={result} t={t} />}
      </div>

      {data && (
        <BridgeTools byResolution={byResolution} byStatus={byStatus} data={data} facet={facet} setView={setView} t={t} view={view} />
      )}

      <div className="bx-body">
        <div className="bx-hud bx-list" ref={listRef} onClick={(e) => e.stopPropagation()}>
          <BridgeListBody allShownSelected={allShownSelected} data={data} error={error} lang={lang} limit={limit} load={load} loading={loading}
            openKey={openKey} result={result} selected={selected} selectedShown={selectedShown} setLimit={setLimit} setOpenKey={setOpenKey}
            setSelected={setSelected} setStatus={setStatus} shownKeys={shownKeys} statusError={statusError} t={t} view={view} />
        </div>

        <div className="bx-hud bx-detail" onClick={(e) => e.stopPropagation()}>
          {openKey
            ? <BridgeDetail bridgeKey={openKey} status={entries.find((x) => x.key === openKey)?.status ?? 'seen'}
                onStatus={(k, s) => void setStatus(k, s)} onSeen={onSeen} />
            : <div className="bx-empty">{t('bridges.pick')}</div>}
        </div>
      </div>
    </div>
  );

  return createPortal(body, document.body);
}

/** The header's arithmetic: shown, every hidden kind, the ledgers read and what could not be. */
function BridgeTally({ data, result, t }: { data: ListData; result: View; t: T }) {
  return (
    <span className="bx-tally bx-lab">
      <span><b className="bx-mono">{result.total}</b> {t('bridges.total')}</span>
      <span><b className="bx-mono">{result.shown}</b> {t('bridges.shown')}</span>
      <span>{t('bridges.hidden_dismissed', { n: result.hidden.dismissed })}</span>
      {data.counts.optedOut > 0 && <span>{t('bridges.hidden_opted_out', { n: result.hidden.optedOut })}</span>}
      <span>{t('bridges.hidden_near', { n: result.hidden.nearCopy })}</span>
      <span>{t('bridges.hidden_filtered', { n: result.hidden.filtered })}</span>
      <span title={data.ledgers.map((l) => `${l.name}: ${l.rows}`).join('\n')}>
        {t('bridges.rows', { n: data.counts.rows, l: data.ledgers.length })}
      </span>
      {data.ledgers.some((l) => l.truncated) && <span className="bx-error">{t('bridges.truncated')}</span>}
      {data.unreadable.length > 0 && <span className="bx-error">{t('bridges.unreadable', { names: data.unreadable.join(', ') })}</span>}
    </span>
  );
}

/** The status and resolution tiles, the facet selects, the search, the sort and the grouping. */
function BridgeTools({ byResolution, byStatus, data, facet, setView, t, view }: {
  byResolution: Record<'resolved' | 'inferred' | 'unresolved', number>;
  byStatus: Record<BridgeStatus, number>;
  data: ListData;
  facet: ReturnType<typeof facets>;
  setView: Dispatch<SetStateAction<ExplorerView>>;
  t: T;
  view: ExplorerView;
}) {
  const toggle = <U,>(xs: U[], x: U): U[] => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  return (
    <div className="bx-tools" onClick={(e) => e.stopPropagation()}>
      <div className="bx-tiles" role="group" aria-label={t('bridges.status_label')}>
        {STATUSES.map((s) => (
          <button key={s} type="button" className={`bx-tile ${view.statuses.includes(s) ? 'chosen' : ''}`}
            aria-pressed={view.statuses.includes(s)}
            onClick={() => setView((v) => ({ ...v, statuses: toggle(v.statuses, s) }))}>
            {t(`bridges.status.${s}`)} <span className="bx-mono">{byStatus[s]}</span>
          </button>
        ))}
      </div>
      <span className="bx-sep" />
      <div className="bx-tiles" role="group" aria-label={t('bridges.resolution_label')}>
        {RESOLUTIONS.map((r) => (
          <button key={r} type="button" className={`bx-tile ${view.resolutions.includes(r) ? 'chosen' : ''}`}
            aria-pressed={view.resolutions.includes(r)}
            onClick={() => setView((v) => ({ ...v, resolutions: toggle(v.resolutions, r) }))}>
            {t(`bridges.res.${r}`)} <span className="bx-mono">{byResolution[r]}</span>
          </button>
        ))}
        <button type="button" className={`bx-tile ${view.nearCopies ? 'chosen' : ''}`} aria-pressed={view.nearCopies}
          onClick={() => setView((v) => ({ ...v, nearCopies: !v.nearCopies }))}>
          {t('bridges.near_copies')} <span className="bx-mono">{data.counts.nearCopies}</span>
        </button>
        {data.counts.optedOut > 0 && (
          <button type="button" className={`bx-tile ${view.optedOut ? 'chosen' : ''}`} aria-pressed={view.optedOut}
            onClick={() => setView((v) => ({ ...v, optedOut: !v.optedOut }))}>
            {t('bridges.opted_out')} <span className="bx-mono">{data.counts.optedOut}</span>
          </button>
        )}
      </div>
      <span className="bx-sep" />
      <select aria-label={t('bridges.scope_label')} value={view.scope} onChange={(e) => setView((v) => ({ ...v, scope: e.target.value as Scope }))}>
        {(['all', 'cross', 'same'] as const).map((s) => <option key={s} value={s}>{t(`bridges.scope.${s}`)}</option>)}
      </select>
      <select aria-label={t('bridges.vault_label')} value={view.vault} onChange={(e) => setView((v) => ({ ...v, vault: e.target.value }))}>
        <option value="">{t('bridges.all_vaults')}</option>
        {facet.vaults.map((v) => <option key={v} value={v}>{v === UNKNOWN ? t('bridges.unknown_vault') : v}</option>)}
      </select>
      <select aria-label={t('bridges.spine_label')} value={view.spine} onChange={(e) => setView((v) => ({ ...v, spine: e.target.value }))}>
        <option value="">{t('bridges.all_spines')}</option>
        {facet.spines.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <input className="bx-search" type="search" placeholder={t('bridges.search')} aria-label={t('bridges.search')}
        value={view.query} onChange={(e) => setView((v) => ({ ...v, query: e.target.value }))} />
      <span className="bx-sep" />
      <span className="bx-lab">{t('bridges.sort_label')}</span>
      <select aria-label={t('bridges.sort_label')} value={view.sort} onChange={(e) => setView((v) => ({ ...v, sort: e.target.value as ExplorerView['sort'] }))}>
        {SORT_KEYS.map((s) => <option key={s} value={s}>{t(`bridges.sort.${s}`)}</option>)}
      </select>
      <span className="bx-lab">{t('bridges.group_label')}</span>
      <select aria-label={t('bridges.group_label')} value={view.group} onChange={(e) => setView((v) => ({ ...v, group: e.target.value as ExplorerView['group'] }))}>
        {GROUP_KEYS.map((g) => <option key={g} value={g}>{t(`bridges.group.${g}`)}</option>)}
      </select>
      <button type="button" onClick={() => setView({ ...DEFAULT_VIEW })}>{t('bridges.reset_view')}</button>
    </div>
  );
}

/** One bridge in the list: its two sides, its figures and its badges. */
function BridgeRow({ e, lang, openKey, selected, setOpenKey, setSelected, t }: {
  e: Entry;
  lang: string;
  openKey: string | null;
  selected: Set<string>;
  setOpenKey: Dispatch<SetStateAction<string | null>>;
  setSelected: Dispatch<SetStateAction<Set<string>>>;
  t: T;
}) {
  return (
    <div data-key={e.key} className={`bx-row ${openKey === e.key ? 'chosen' : ''}`}
      role="button" tabIndex={0} aria-pressed={openKey === e.key}
      onClick={() => setOpenKey(e.key)}
      onKeyDown={(ev) => { if (ev.key === 'Enter') setOpenKey(e.key); }}>
      <input type="checkbox" aria-label={t('bridges.select_one')} checked={selected.has(e.key)}
        onClick={(ev) => ev.stopPropagation()}
        onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(e.key)) n.delete(e.key); else n.add(e.key); return n; })} />
      <span className={`bx-dot ${e.status}`} title={t(`bridges.status.${e.status}`)} />
      <div className="bx-pair">
        {[e.a, e.b].map((side, i) => (
          <div className="bx-side" key={i}>
            <span className="bx-pill">{side.vaultLabel ?? t('bridges.unknown_vault')}</span>
            <span className={`bx-side-text ${side.label ? '' : 'none'}`}>
              {side.label || t(`bridges.side.${side.state}`)}
            </span>
          </div>
        ))}
      </div>
      <div className="bx-meta">
        <span className="bx-mono">{e.cosine.toFixed(2)} · ×{e.sightings}</span>
        <span className="bx-lab bx-mono">{formatDay(e.lastSeen, lang)}</span>
        <span className="bx-badges">
          {e.resolution === 'inferred' && <span className="bx-badge warn">{t('bridges.res.inferred')}</span>}
          {e.resolution === 'unresolved' && <span className="bx-badge bad">{t('bridges.res.unresolved')}</span>}
          {e.nearCopy && <span className="bx-badge">{t('bridges.badge_near')}</span>}
          {e.crossVault && <span className="bx-badge">{t('bridges.badge_cross')}</span>}
        </span>
      </div>
    </div>
  );
}

/** The selection line: select every shown bridge, and act on the selected ones. */
function BridgeBatch({ allShownSelected, selectedShown, setSelected, setStatus, shownKeys, statusError, t }: {
  allShownSelected: boolean;
  selectedShown: string[];
  setSelected: Dispatch<SetStateAction<Set<string>>>;
  setStatus: (keys: string[], status: BridgeStatus) => Promise<void>;
  shownKeys: string[];
  statusError: string | null;
  t: T;
}) {
  return (
    <div className="bx-batch">
      <input type="checkbox" aria-label={t('bridges.select_shown')} checked={allShownSelected}
        onChange={() => setSelected(allShownSelected ? new Set() : new Set(shownKeys))} />
      <span className="bx-lab">{t('bridges.selected', { n: selectedShown.length })}</span>
      {(['kept', 'pinned', 'seen', 'dismissed'] as const).map((s) => (
        <button key={s} type="button" disabled={selectedShown.length === 0}
          onClick={() => { void setStatus(selectedShown, s); setSelected(new Set()); }}>
          {t(`bridges.act.${s}`, { n: selectedShown.length })}
        </button>
      ))}
      {statusError && <span className="bx-error">{t('bridges.status_failed')} · {statusError}</span>}
    </div>
  );
}

/** The list panel: reading, refused, empty, all filtered, or the batch line and the groups drawn a page at a time. */
function BridgeListBody({ allShownSelected, data, error, lang, limit, load, loading, openKey, result, selected, selectedShown, setLimit, setOpenKey, setSelected, setStatus, shownKeys, statusError, t, view }: {
  allShownSelected: boolean;
  data: ListData | null;
  error: string | null;
  lang: string;
  limit: number;
  load: () => Promise<void>;
  loading: boolean;
  openKey: string | null;
  result: View;
  selected: Set<string>;
  selectedShown: string[];
  setLimit: Dispatch<SetStateAction<number>>;
  setOpenKey: Dispatch<SetStateAction<string | null>>;
  setSelected: Dispatch<SetStateAction<Set<string>>>;
  setStatus: (keys: string[], status: BridgeStatus) => Promise<void>;
  shownKeys: string[];
  statusError: string | null;
  t: T;
  view: ExplorerView;
}) {
  let drawn = 0;
  return (
    <>
      {loading && !data && <div className="bx-empty bx-lab">{t('bridges.loading')}</div>}
      {error && (
        <div className="bx-empty bx-error">
          {t('bridges.error')} · {error} <button type="button" onClick={() => void load()}>{t('bridges.retry')}</button>
        </div>
      )}
      {data && !error && result.total === 0 && <div className="bx-empty">{t('bridges.empty')}</div>}
      {data && !error && result.total > 0 && result.shown === 0 && <div className="bx-empty">{t('bridges.empty_filtered')}</div>}
      {data && !error && result.shown > 0 && (
        <>
          <BridgeBatch allShownSelected={allShownSelected} selectedShown={selectedShown} setSelected={setSelected} setStatus={setStatus}
            shownKeys={shownKeys} statusError={statusError} t={t} />
          {result.groups.map((g) => {
            if (drawn >= limit) return null;
            return (
              <div key={g.key}>
                {view.group !== 'none' && (
                  <div className="bx-group-head">
                    <span className="bx-lab">
                      {view.group === 'status' ? t(`bridges.status.${g.label}`)
                        : view.group === 'day' ? formatDay(g.label, lang)
                        : g.label.split(UNKNOWN).join(t('bridges.unknown_vault'))}
                    </span>
                    <span className="bx-lab bx-mono">{g.entries.length}</span>
                  </div>
                )}
                {g.entries.map((e) => {
                  if (drawn >= limit) return null;
                  drawn++;
                  return (
                    <BridgeRow key={e.key} e={e} lang={lang} openKey={openKey} selected={selected} setOpenKey={setOpenKey} setSelected={setSelected} t={t} />
                  );
                })}
              </div>
            );
          })}
          {result.shown > limit && (
            <div className="bx-empty">
              <button type="button" onClick={() => setLimit((l) => l + PAGE)}>
                {t('bridges.more', { n: Math.min(PAGE, result.shown - limit), left: result.shown - limit })}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
