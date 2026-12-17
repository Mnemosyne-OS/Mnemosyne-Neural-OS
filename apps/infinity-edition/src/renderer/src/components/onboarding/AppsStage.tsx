// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppsStage — the MnemoHub apps the usages ticked bring forward, on the stage of
 * « Ton usage » (Tony, 29/10): a business usage shows MnemoLaw and the CRM, a
 * developer Vulns, Loom and Ariadne… Ticked by default; the choice is kept
 * (`mnemo:onboarding_apps`) for the download that follows the onboarding.
 * Nothing is installed here.
 *
 * The cards come from the signed catalog (`catalog.get`); an app it does not
 * list is not shown. Loading, error and empty are each said.
 *
 * @module components/onboarding/AppsStage
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { appsForUsages, isCatalogApp } from './usageApps';
import { isMemoryPack, localizedDescription, toStoreCategory, type DescriptionI18n } from '../widgets/mnemohub/appCatalog';

/** The catalog's raw category read the way the Hub reads it. */
const isPack = (a: { category: string }) => isMemoryPack({ category: toStoreCategory(a.category) });

const PICK_KEY = 'mnemo:onboarding_apps';

type CatalogApp = { id: string; name: string; displayName: string; description: string; descriptionI18n?: DescriptionI18n; category: string; iconUrl?: string; icon?: string; tier: 'free' | 'premium' };
type Catalog = { state: 'loading' } | { state: 'error' } | { state: 'ready'; apps: CatalogApp[] };

function readPicked(): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
  } catch (err) {
    console.warn('[AppsStage] picked apps unreadable:', err);
    return null;
  }
}
function writePicked(ids: string[]): void {
  try { localStorage.setItem(PICK_KEY, JSON.stringify(ids)); } catch (err) {
    console.warn('[AppsStage] could not keep the picked apps:', err);
  }
}

export default function AppsStage({ usages }: { usages: readonly string[] }) {
  const { t, lang } = useI18n();
  const [catalog, setCatalog] = useState<Catalog>({ state: 'loading' });
  const [picked, setPicked] = useState<string[]>(() => readPicked() ?? []);
  const [touched, setTouched] = useState(() => readPicked() !== null);

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.catalog.get(), 'catalog.get')
      .then(res => { if (alive) setCatalog(res.success && res.data ? { state: 'ready', apps: res.data.apps } : { state: 'error' }); })
      .catch((err: unknown) => { console.error('[AppsStage] catalog unreadable:', err); if (alive) setCatalog({ state: 'error' }); });
    return () => { alive = false; };
  }, []);

  const shown: CatalogApp[] = catalog.state === 'ready'
    ? appsForUsages(usages).map(slug => catalog.apps.find(a => isCatalogApp(a, slug))).filter((a): a is CatalogApp => !!a)
    : [];

  // Until the person touches a card, every app shown is ticked: the usages chose them.
  const isOn = (id: string) => (touched ? picked.includes(id) : true);
  useEffect(() => { if (!touched && shown.length > 0) writePicked(shown.map(a => a.id)); }, [touched, shown.map(a => a.id).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => {
    const base = touched ? picked : shown.map(a => a.id);
    const next = base.includes(id) ? base.filter(x => x !== id) : [...base, id];
    setTouched(true);
    setPicked(next);
    writePicked(next);
  };

  // One section at a time: unticking every app leaves the packs as they are.
  const setAll = (ids: string[], on: boolean) => {
    const base = touched ? picked : shown.map(a => a.id);
    const next = on ? [...new Set([...base, ...ids])] : base.filter(x => !ids.includes(x));
    setTouched(true);
    setPicked(next);
    writePicked(next);
  };

  return (
    <section data-testid="onboarding-apps-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--accent)' }}>{t('onboarding.apps.eyebrow')}</div>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 650, color: 'var(--text-primary)' }}>{t('onboarding.apps.title')}</h2>
      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('onboarding.apps.body')}</p>
      {catalog.state === 'loading' && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('onboarding.apps.loading')}</p>}
      {catalog.state === 'error' && <p role="alert" style={{ fontSize: 12, color: 'var(--accent-danger-hover)' }}>{t('onboarding.apps.error')}</p>}
      {catalog.state === 'ready' && shown.length === 0 && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('onboarding.apps.none')}</p>}
      {/* Apps, then Memory Packs (doc 135): the Hub's own split (isMemoryPack). */}
      {([
        ['apps', shown.filter(a => !isPack(a))],
        ['packs', shown.filter(a => isPack(a))],
      ] as const).map(([kind, list]) => {
        if (list.length === 0) return null;
        const anyOn = list.some(a => isOn(a.id));
        return (
        <div key={kind} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
              {t(kind === 'apps' ? 'onboarding.apps.appsTitle' : 'onboarding.apps.packsTitle')}
              {kind === 'packs' && <span style={{ fontWeight: 500, color: 'var(--text-muted)' }}> · {t('onboarding.apps.packsSub')}</span>}
            </div>
            <button
              type="button"
              data-testid={`onboarding-apps-all-${kind}`}
              onClick={() => setAll(list.map(a => a.id), !anyOn)}
              style={{ padding: '3px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontFamily: 'inherit', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              {t(anyOn ? 'onboarding.apps.unpickAll' : 'onboarding.apps.pickAll')}
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
        {list.map(a => {
          const on = isOn(a.id);
          return (
            <label key={a.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, cursor: 'pointer', background: on ? 'var(--accent-soft)' : 'var(--bg-surface)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}` }}>
              <input type="checkbox" checked={on} onChange={() => toggle(a.id)} style={{ marginTop: 3, accentColor: 'var(--accent)' }} />
              {a.iconUrl
                ? <img src={a.iconUrl} alt="" width={36} height={36} style={{ borderRadius: 8, flexShrink: 0 }} />
                // No picture: the catalog's emoji, as the Hub's card shows it.
                : <span aria-hidden style={{ width: 36, height: 36, borderRadius: 8, flexShrink: 0, background: 'var(--bg-void)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>{a.icon}</span>}
              <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)' }}>
                  {a.displayName || a.name}{a.tier === 'premium' ? ' 🔒' : ''}
                </span>
                {/* In the language picked on screen one; three lines, the Hub has the rest. */}
                <span title={localizedDescription(a, lang)} style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{localizedDescription(a, lang)}</span>
              </span>
            </label>
          );
        })}
          </div>
        </div>
        );
      })}
    </section>
  );
}
