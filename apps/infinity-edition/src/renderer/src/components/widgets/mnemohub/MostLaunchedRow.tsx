// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The store's « most launched » row: the few installed apps this person opens
 * most, one press away, above everything the store would like to show them.
 *
 * The counts are kept by `recordLaunch` (launchApp.ts) at every human launch
 * point — the dock, the hub, a vault tile — not only in the hub, or the row
 * would rank the apps people open from the store rather than the ones they use.
 * Nothing counted yet = no row: an empty shelf with a title says nothing.
 *
 * Icons only, side by side. The pointer over one (or the keyboard on it)
 * unfolds it into a strip with the name, the line and the category; a press
 * launches. The row clips what its width cannot hold, so a tile is never cut
 * in two at rest.
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { LAUNCH_COUNTS_EVENT, topLaunchedIds } from '../launchApp';
import { localizedDescription, shownCategory, type AppItem } from './appCatalog';

/** The most the row ever reads; the width decides how many show. */
const ROW_MAX = 24;
/** One tile, and the space between two. */
const TILE = 52;
const GAP = 10;

interface MostLaunchedRowProps {
  /** The apps the store can show (the row keeps the INSTALLED ones). */
  apps: AppItem[];
  runningIds: Set<string>;
  /** The app's primary launch — the same as its card's pill. */
  onLaunch: (app: AppItem) => void;
}

export function MostLaunchedRow({ apps, runningIds, onLaunch }: MostLaunchedRowProps) {
  const { t, lang } = useI18n();
  // Over-read, then filter: an uninstalled app keeps its count and must not
  // leave a hole in the row.
  const [ids, setIds] = useState<string[]>(() => topLaunchedIds(ROW_MAX * 2));
  useEffect(() => {
    const refresh = () => setIds(topLaunchedIds(ROW_MAX * 2));
    window.addEventListener(LAUNCH_COUNTS_EVENT, refresh);
    return () => window.removeEventListener(LAUNCH_COUNTS_EVENT, refresh);
  }, []);

  const byId = new Map(apps.filter(a => a.status === 'installed').map(a => [a.id, a]));
  const row = ids.map(id => byId.get(id)).filter((a): a is AppItem => !!a).slice(0, ROW_MAX);
  if (row.length === 0) return null;

  return (
    <section aria-label={t('hub.mostLaunched')} style={{ marginBottom: '20px' }}>
      <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: '8px' }}>
        {t('hub.mostLaunched')}
      </div>
      <div style={{
        display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: `${GAP}px`,
        height: `${TILE}px`, overflow: 'hidden',
      }}>
        {row.map(app => {
          const running = runningIds.has(app.id);
          const label = running
            ? t('hub.alreadyRunning')
            : app.type === 'standalone' ? t('hub.launchApp') : t('hub.runOnCanvas');
          const name = `${app.displayName} — ${label}`;
          const line = localizedDescription(app, lang);
          const category = t(`hub.cat.${shownCategory(app).toLowerCase()}`);
          return (
            <button
              key={app.id}
              className="hub-launch-tile"
              onClick={() => onLaunch(app)}
              aria-label={name}
            >
              <span className="hub-launch-icon" aria-hidden="true">
                {app.iconUrl
                  ? <img src={app.iconUrl} width={30} height={30} alt="" style={{ objectFit: 'contain', display: 'block' }} />
                  : app.icon}
                {running && <span className="hub-launch-running" />}
              </span>
              <span className="hub-launch-info" aria-hidden="true" data-testid="hub-launch-info">
                <span className="hub-launch-name">{app.displayName}</span>
                <span className="hub-launch-meta">
                  <span className="hub-launch-cat">{category}</span>
                  {line && <> · {line}</>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
