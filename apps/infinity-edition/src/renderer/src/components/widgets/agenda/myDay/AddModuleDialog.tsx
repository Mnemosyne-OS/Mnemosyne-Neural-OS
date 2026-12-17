// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AddModuleDialog — « + Module » on the My Day screen (doc 282 §4.3): the
 * catalogue as tiles, then one line to set the chosen module (a feed's
 * address, a Hugging Face author, a sender, an app), then the module lands at
 * the bottom of the grid.
 *
 * A feed, an author or OpenRouter is first added to main's feed store, and the
 * module points at the source main created. An OPML file adds every feed it
 * lists; they show in « À la une », added if it is not there yet.
 *
 * Under « Feed », the known feeds (feedCatalog) are tiles to tick, so nobody
 * has to find an address (doc 282 §18). The ticked ones go through the same
 * OPML import, in one call, and show in « À la une » like an imported file.
 * A click on a tile also shows that feed's last articles (CatalogPreview, §19).
 *
 * @module widgets/agenda/myDay/AddModuleDialog
 */
import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { useCockpit } from '../../../canvas/cockpit/cockpitStore';
import { MODULE_TYPES, REPEATABLE, type ModuleConfig, type ModuleType, type MyDayModule } from '../../../../../../shared/myDay/myDayTypes';
import { reloadFeeds, type FeedsView } from './myDayClient';
import { appName } from './BoardModules';
import { CATALOG_CATEGORIES, FEED_CATALOG, catalogOpml, presentUrls, toAdd } from './feedCatalog';
import CatalogPreview from './CatalogPreview';

/** Main's cap on sources (feedStore MAX_SOURCES). */
const MAX_FEEDS = 40;

/** Cockpit modules that are not an app's: the host's own cards and the agents. */
const NOT_AN_APP = /^(host:|agent:)/;

/** The refusal of an add, said in words; an unknown code is shown as it is. */
export function addError(code: string, t: (k: string, p?: Record<string, string | number>) => string): string {
  switch (code) {
    case 'BAD_URL': return t('myDay.add.error.badUrl');
    case 'ONLY_HTTPS': return t('myDay.add.error.onlyHttps');
    case 'TOO_MANY_SOURCES': return t('myDay.add.error.tooMany');
    case 'BAD_AUTHOR': return t('myDay.add.error.badAuthor');
    default: return t('myDay.add.error.other', { code });
  }
}

export function newModuleId(type: ModuleType, now = Date.now()): string {
  return `${type}-${now.toString(36)}`;
}

export default function AddModuleDialog({ modules, feeds, onAdd, onClose }: {
  modules: readonly MyDayModule[];
  feeds: FeedsView | null;
  onAdd: (m: MyDayModule) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const cockpit = useCockpit();
  const [type, setType] = useState<ModuleType | null>(null);
  const [value, setValue] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  /** The known feed whose last articles are shown: the last tile clicked. */
  const [previewOf, setPreviewOf] = useState<string | null>(null);

  const present = useMemo(() => new Set(modules.map((m) => m.type)), [modules]);
  const inStore = useMemo(() => presentUrls(feeds?.sources ?? []), [feeds]);
  const used = (feeds?.sources.length ?? 0) + ticked.size;
  const toggle = (url: string) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(url)) next.delete(url); else next.add(url);
    return next;
  });

  /** Adds the ticked known feeds through main's OPML import; « À la une » is added if absent. True when nothing was refused. */
  const addTicked = async (): Promise<boolean> => {
    const { add, over } = toAdd(ticked, inStore, MAX_FEEDS - (feeds?.sources.length ?? 0));
    const refusedLabels = over.map((f) => f.label);
    if (add.length > 0) {
      const res = await withIpcTimeout(window.mnemo.myDay.feedImportOpml(catalogOpml(add)), 'myDay.feedImportOpml');
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'NO_ANSWER');
      for (const r of res.data.refused) {
        // ALREADY_THERE is not a refusal: the source is in the store, which is what was asked.
        if (r.error !== 'ALREADY_THERE') refusedLabels.push(FEED_CATALOG.find((f) => f.url === r.url)?.label ?? r.url);
      }
      await reloadFeeds();
      if (!present.has('headlines')) {
        await onAdd({ id: newModuleId('headlines'), type: 'headlines', width: 'full', hidden: false, important: false, config: {} });
      }
    }
    setTicked(new Set());
    if (refusedLabels.length > 0) { setError(t('myDay.catalog.refused', { names: refusedLabels.join(', ') })); return false; }
    return true;
  };
  const apps = Object.keys(cockpit.sources).filter((id) => !NOT_AN_APP.test(id));

  const add = async (config: ModuleConfig) => {
    if (!type) return;
    await onAdd({ id: newModuleId(type), type, width: type === 'headlines' || type === 'briefing' ? 'full' : 'one', hidden: false, important: false, config });
    onClose();
  };

  const feedAdd = async (req: Parameters<typeof window.mnemo.myDay.feedAdd>[0]): Promise<string> => {
    const res = await withIpcTimeout(window.mnemo.myDay.feedAdd(req), 'myDay.feedAdd');
    if (res?.success && res.data) { await reloadFeeds(); return res.data.id; }
    // Already there: the module points at the source that exists.
    if (res?.error === 'ALREADY_THERE' && feeds) {
      let url = req.format === 'openrouter' ? 'https://openrouter.ai/api/v1/models' : (req.url ?? '').trim();
      // Main keeps the address as URL() writes it (a trailing slash on a bare host): compare the same way.
      try { url = new URL(url).toString(); } catch {
        // Not a URL: main refused it before ALREADY_THERE could be said, so nothing matches.
      }
      const hit = feeds.sources.find((s) => s.url === url || (req.hfAuthor && s.url.includes(`author=${encodeURIComponent(req.hfAuthor.trim())}&`)));
      if (hit) return hit.id;
    }
    throw new Error(res?.error ?? 'NO_ANSWER');
  };

  const confirm = async () => {
    if (!type) return;
    setBusy(true); setError(null);
    let created: string | null = null;
    const source = async (req: Parameters<typeof window.mnemo.myDay.feedAdd>[0]) => {
      const before = new Set((feeds?.sources ?? []).map((s) => s.id));
      const id = await feedAdd(req);
      if (!before.has(id)) created = id;
      return id;
    };
    try {
      if (type === 'feed' && ticked.size > 0) {
        const clean = await addTicked();
        // Nothing typed: the ticks were the whole ask. A refusal keeps the dialog open to be read.
        if (!value.trim() || !clean) { if (clean) onClose(); return; }
      }
      if (type === 'feed') await add({ sourceId: await source({ url: value.trim(), format: 'rss', label: label.trim() }) });
      else if (type === 'hf') await add({ sourceId: await source({ hfAuthor: value.trim() }), author: value.trim() });
      else if (type === 'models') await add({ sourceId: await source({ format: 'openrouter' }) });
      else if (type === 'newsletter') await add({ from: value.trim().toLowerCase() });
      else if (type === 'appCard') await add({ appSource: value });
      else await add({});
    } catch (err) {
      const code = err instanceof Error ? err.message : String(err);
      setError(addError(code, t));
      // The module was not saved: a source created for it would be read for nothing.
      if (created) {
        void withIpcTimeout(window.mnemo.myDay.feedRemove(created), 'myDay.feedRemove')
          .then(() => reloadFeeds())
          .catch((e: unknown) => console.warn('[MY-DAY] orphan source not removed:', e instanceof Error ? e.message : e));
      }
    } finally {
      setBusy(false);
    }
  };

  const importOpml = async (file: File) => {
    setBusy(true); setError(null); setNote(null);
    try {
      const text = await file.text();
      const res = await withIpcTimeout(window.mnemo.myDay.feedImportOpml(text), 'myDay.feedImportOpml');
      if (!res?.success || !res.data) { setError(t('myDay.add.error.other', { code: res?.error ?? 'NO_ANSWER' })); return; }
      await reloadFeeds();
      setNote(t('myDay.add.opmlDone', { added: res.data.added, refused: res.data.refused.length }));
      if (!present.has('headlines')) {
        await onAdd({ id: newModuleId('headlines'), type: 'headlines', width: 'full', hidden: false, important: false, config: {} });
      }
    } catch (err) {
      console.warn('[MY-DAY] OPML not imported:', err instanceof Error ? err.message : err);
      setError(t('myDay.add.error.other', { code: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const needsValue = (type === 'feed' && ticked.size === 0) || type === 'hf' || type === 'newsletter' || type === 'appCard';

  return (
    <div className="my-day-dialog" role="dialog" aria-modal="true" aria-label={t('myDay.add.title')} data-testid="my-day-add"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="my-day-dialog-box">
        <header className="my-day-card-head">
          <h2 className="my-day-source">{t('myDay.add.title')}</h2>
          <span className="my-day-head-actions">
            <button type="button" className="my-day-icon-btn" aria-label={t('myDay.close')} title={t('myDay.close')} onClick={onClose}>
              <X size={16} aria-hidden="true" />
            </button>
          </span>
        </header>
        <div className="my-day-tiles" role="radiogroup" aria-label={t('myDay.add.title')}>
          {MODULE_TYPES.map((m) => {
            const taken = present.has(m) && !REPEATABLE.includes(m);
            return (
              <button key={m} type="button" role="radio" aria-checked={type === m} disabled={taken}
                className={`my-day-tile${type === m ? ' chosen' : ''}`} data-testid={`my-day-tile-${m}`}
                title={taken ? t('myDay.add.already') : undefined}
                onClick={() => { setType(m); setValue(''); setError(null); }}>
                {t(`myDay.mod.${m}`)}
              </button>
            );
          })}
        </div>
        {type === 'feed' && feeds && (
          <FeedCatalog inStore={inStore} ticked={ticked} used={used} busy={busy} previewOf={previewOf}
            toggle={toggle} setPreviewOf={setPreviewOf} t={t} />
        )}
        {type === 'feed' && (
          <div className="my-day-form">
            <input className="my-day-input" placeholder={t('myDay.add.feedUrl')} value={value} onChange={(e) => setValue(e.target.value)} data-testid="my-day-add-value" />
            <input className="my-day-input" placeholder={t('myDay.add.feedLabel')} value={label} onChange={(e) => setLabel(e.target.value)} />
            <label className="my-day-link my-day-file">
              {t('myDay.add.opml')}
              <input type="file" accept=".opml,.xml,text/xml" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importOpml(f); }} />
            </label>
          </div>
        )}
        {type === 'hf' && (
          <div className="my-day-form">
            <input className="my-day-input" placeholder="LiquidAI" value={value} onChange={(e) => setValue(e.target.value)} data-testid="my-day-add-value" />
          </div>
        )}
        {type === 'newsletter' && (
          <div className="my-day-form">
            <input className="my-day-input" type="email" placeholder={t('myDay.add.from')} value={value} onChange={(e) => setValue(e.target.value)} data-testid="my-day-add-value" />
            <span className="my-day-more">{t('myDay.add.fromHint')}</span>
          </div>
        )}
        {type === 'appCard' && (
          <div className="my-day-form">
            {apps.length === 0
              ? <span className="my-day-note">{t('myDay.add.noApp')}</span>
              : (
                <div className="my-day-tiles">
                  {apps.map((a) => (
                    <button key={a} type="button" className={`my-day-tile${value === a ? ' chosen' : ''}`} onClick={() => setValue(a)}>{appName(a)}</button>
                  ))}
                </div>
              )}
          </div>
        )}
        {error && <p className="my-day-error" role="alert" data-testid="my-day-add-error">{error}</p>}
        {note && <p className="my-day-note" data-testid="my-day-add-note">{note}</p>}
        <div className="my-day-dialog-actions">
          <button type="button" className="my-day-btn" disabled={!type || busy || (needsValue && !value.trim())}
            data-testid="my-day-add-confirm" onClick={() => { void confirm(); }}>
            {t('myDay.add.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The catalog of ready feeds, by category: a tile ticks or unticks one (never
 * one already in the store, never one past the room left), and shows its last
 * articles under the groups.
 */
function FeedCatalog({ inStore, ticked, used, busy, previewOf, toggle, setPreviewOf, t }: {
  inStore: ReadonlySet<string>;
  ticked: ReadonlySet<string>;
  used: number;
  busy: boolean;
  previewOf: string | null;
  toggle: (url: string) => void;
  setPreviewOf: (url: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  return (
    <div className="my-day-catalog" data-testid="my-day-catalog">
      <div className="my-day-catalog-head">
        <span className="my-day-source">{t('myDay.catalog.title')}</span>
        <span className="my-day-count">{t('myDay.catalog.room', { used, max: MAX_FEEDS })}</span>
        {ticked.size > 0 && <span className="my-day-more" data-testid="my-day-catalog-target">{t('myDay.catalog.target', { count: ticked.size, name: t('myDay.mod.headlines') })}</span>}
      </div>
      {CATALOG_CATEGORIES.map((c) => (
        <div key={c} className="my-day-catalog-group">
          <span className="my-day-more">{t(`myDay.catalog.cat.${c}`)}</span>
          <div className="my-day-tiles">
            {FEED_CATALOG.filter((f) => f.category === c).map((f) => {
              const has = inStore.has(f.url);
              const on = has || ticked.has(f.url);
              const full = !on && used >= MAX_FEEDS;
              return (
                <button key={f.url} type="button" role="checkbox" aria-checked={on} disabled={has || full || busy}
                  className={`my-day-tile${on ? ' chosen' : ''}`} data-testid="my-day-catalog-feed" data-url={f.url}
                  title={has ? t('myDay.catalog.already') : full ? t('myDay.add.error.tooMany') : f.url}
                  onClick={() => { toggle(f.url); setPreviewOf(f.url); }}>
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {previewOf && <CatalogPreview url={previewOf} label={FEED_CATALOG.find((f) => f.url === previewOf)?.label ?? previewOf} />}
    </div>
  );
}
