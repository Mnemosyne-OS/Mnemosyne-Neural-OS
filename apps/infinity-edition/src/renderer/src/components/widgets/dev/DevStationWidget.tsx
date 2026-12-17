// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevStationWidget — the Dev desktop's station (doc 131 lot 0): who is
 * connected right now, and the app being built, shown live on the board.
 *
 * Two sections:
 *  - **Connections**: the apps registered on the SDK door with their LIVE
 *    connection count (`sdkApps.list`, polled every 5 s while the window is
 *    open) — Claude Code's MCP, os-actions, a Widget Party… — and the agent
 *    sessions that published a card, with the HOST's own measure of when they
 *    last spoke (never « working »: that cannot be shown, doc 93).
 *  - **App preview**: the cartridges in development (`plugins.getInstalled`,
 *    `dev: true`). « Launch » opens the cartridge's window on this board with
 *    its dev server, so every save shows up live (Vite HMR in the frame);
 *    « Reload » remounts the frame on demand.
 *
 * 🎭 « No app connected » and « could not read the list » are two sentences;
 * an app with zero connections is still LISTED (its token may still work).
 *
 * @module widgets/dev/DevStationWidget
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import WidgetShell, { type WidgetShellProps } from '../WidgetShell';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useI18n } from '../../../i18n/useI18n';
import { launchAppById } from '../launchApp';
import { requestCartridgeReload } from '../../../lib/cartridgeReload';
import { formatElapsed } from '../../../lib/formatElapsed';
import { getCockpitState, subscribeCockpit } from '../../canvas/cockpit/cockpitStore';
import { AGENT_SOURCE_PREFIX, STATE_DOUBT_MS } from '../../canvas/cockpit/cockpitModel';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

type Load<T> = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; data: T };
type SdkApp = { id: string; name: string; version: string; scopes: string[]; connections: number; firstParty: boolean };
/** `staticBuild`: its renderer is a built file, not a dev server — « Launch » shows the build, saves are not seen. */
type DevCartridge = { id: string; name: string; version?: string; staticBuild: boolean };

/** How often the connections are read again while the window is open. */
const POLL_MS = 5_000;
/** Rule 9: a bridge that never answers ends the loading state. */
const BRIDGE_DEADLINE_MS = 15_000;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const sectionTitle: React.CSSProperties = { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--text-muted)', margin: '12px 0 6px' };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: 12 };
const smallButton: React.CSSProperties = { fontSize: 11, padding: '3px 8px', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer' };

function Dot({ on }: { on: boolean }) {
  return <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, background: on ? 'var(--accent-success-text)' : 'var(--text-muted)', opacity: on ? 1 : 0.5 }} />;
}

function Connections() {
  const { t } = useI18n();
  const [apps, setApps] = useState<Load<SdkApp[]>>({ kind: 'loading' });
  const alive = useRef(true);
  const cockpit = useSyncExternalStore(subscribeCockpit, getCockpitState, getCockpitState);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    alive.current = true;
    // One read at a time: with a 15 s deadline on a 5 s poll, a slow bridge
    // stacked three reads that all answered into the same state.
    let reading = false;
    const read = () => {
      // The « last sign of life » clock is the host's, not the bridge's: it
      // moves on every tick, answered or not (it froze on a rejecting bridge).
      setNow(Date.now());
      if (reading) return;
      reading = true;
      withDeadlineCode(window.mnemo.sdkApps.list(), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
        reading = false;
        if (!alive.current) return;
        if (r.success && r.data) setApps({ kind: 'data', data: r.data as SdkApp[] });
        else setApps({ kind: 'error', error: r.error ?? 'NO_DATA' });
      }, (e: unknown) => { reading = false; if (alive.current) setApps({ kind: 'error', error: errText(e) }); });
    };
    read();
    const id = setInterval(read, POLL_MS);
    return () => { alive.current = false; clearInterval(id); };
  }, []);

  const units = { s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d') };
  const sessions = Object.entries(cockpit.sources)
    .filter(([id]) => id.startsWith(AGENT_SOURCE_PREFIX))
    .flatMap(([, src]) => src.cards.map((c) => ({ card: c, publishedAt: src.publishedAt })))
    .sort((a, b) => b.publishedAt - a.publishedAt);

  return (
    <>
      <div style={sectionTitle}>{t('devStation.apps')}</div>
      {apps.kind === 'loading' && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('devStation.loading')}</div>}
      {apps.kind === 'error' && (
        <div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>
          {t('devStation.appsUnreadable')} <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{apps.error}</code>
        </div>
      )}
      {apps.kind === 'data' && apps.data.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('devStation.noApps')}</div>}
      {apps.kind === 'data' && apps.data.map((a) => (
        <div key={a.id} style={row} data-testid="dev-station-app">
          <Dot on={a.connections > 0} />
          <span style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={a.id}>{a.name}</span>
          <span style={{ color: 'var(--text-muted)', fontSize: 11 }} title={a.scopes.join('\n')}>{t('devStation.scopes', { count: String(a.scopes.length) })}</span>
          <span style={{ color: a.connections > 0 ? 'var(--accent-success-text)' : 'var(--text-muted)', fontSize: 11 }}>
            {a.connections > 0 ? t('devStation.connections', { count: String(a.connections) }) : t('devStation.notConnected')}
          </span>
        </div>
      ))}

      <div style={sectionTitle}>{t('devStation.sessions')}</div>
      {sessions.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('devStation.noSessions')}</div>}
      {sessions.map(({ card, publishedAt }) => (
        <div key={card.id} style={row} data-testid="dev-station-session">
          {/* The cockpit card's own rule: quiet longer than this, the state is in doubt. */}
          <Dot on={now - publishedAt < STATE_DOUBT_MS} />
          <span style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card.title}</span>
          <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{t('devStation.lastSeen', { ago: formatElapsed(Math.max(0, now - publishedAt), units) })}</span>
        </div>
      ))}
    </>
  );
}

function Preview() {
  const { t } = useI18n();
  const [list, setList] = useState<Load<DevCartridge[]>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [launchError, setLaunchError] = useState<Record<string, string>>({});
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setList({ kind: 'loading' });
    withDeadlineCode(window.mnemo.plugins.getInstalled(), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!alive.current) return;
      if (!r.success) { setList({ kind: 'error', error: r.error ?? 'NO_DATA' }); return; }
      const dev = (r.plugins ?? []).filter((p) => p.dev === true).map((p) => ({
        id: p.id,
        name: typeof p.manifest?.['displayName'] === 'string' ? (p.manifest['displayName'] as string) : p.name ?? p.id,
        ...(p.version ? { version: p.version } : {}),
        // Same test as PluginManager.startDevServer: only a localhost URL is a dev server.
        staticBuild: !String((p.manifest?.['entrypoints'] as { renderer?: unknown } | undefined)?.renderer ?? '').startsWith('http://localhost:'),
      }));
      setList({ kind: 'data', data: dev });
    }, (e: unknown) => { if (alive.current) setList({ kind: 'error', error: errText(e) }); });
    return () => { alive.current = false; };
  }, [attempt]);

  const launch = useCallback((id: string) => {
    withDeadlineCode(launchAppById(id), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!alive.current) return;
      setLaunchError((m) => {
        const next = { ...m };
        if (r.success) delete next[id]; else next[id] = r.error ?? 'FAILED';
        return next;
      });
    }, (e: unknown) => { if (alive.current) setLaunchError((m) => ({ ...m, [id]: errText(e) })); });
  }, []);

  // « Reload » on a cartridge with no open window: said, never a silent click
  // (the agent door answers NOT_OPEN for the same case).
  const [notOpen, setNotOpen] = useState<string | null>(null);
  const reload = useCallback((id: string) => {
    setNotOpen(requestCartridgeReload(id) ? null : id);
  }, []);

  return (
    <>
      <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>{t('devStation.preview')}</span>
        <button type="button" style={smallButton} onClick={() => setAttempt((n) => n + 1)} aria-label={t('devStation.refreshList')} title={t('devStation.refreshList')}>↻</button>
      </div>
      {list.kind === 'loading' && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('devStation.loading')}</div>}
      {list.kind === 'error' && (
        <div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>
          {t('devStation.cartridgesUnreadable')} <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{list.error}</code>
        </div>
      )}
      {list.kind === 'data' && list.data.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('devStation.noCartridges')}</div>}
      {list.kind === 'data' && list.data.map((c) => (
        <div key={c.id} style={{ ...row, flexWrap: 'wrap' }} data-testid="dev-station-cartridge">
          <span style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0 }}>{c.name}{c.version ? <span style={{ color: 'var(--text-muted)' }}> · {c.version}</span> : null}</span>
          {c.staticBuild && (
            <span style={{ fontSize: 10, color: 'var(--text-muted)', border: '1px solid var(--border-subtle)', borderRadius: 4, padding: '0 4px' }}
              title={t('devStation.staticBuildHint')}>{t('devStation.staticBuild')}</span>
          )}
          <button type="button" style={smallButton} onClick={() => launch(c.id)}>{t('devStation.launch')}</button>
          <button type="button" style={smallButton} onClick={() => reload(c.id)}>{t('devStation.reload')}</button>
          {notOpen === c.id && (
            <span role="status" style={{ width: '100%', fontSize: 11, color: 'var(--text-muted)' }}>{t('devStation.reloadNotOpen')}</span>
          )}
          {launchError[c.id] && (
            <span role="alert" style={{ width: '100%', fontSize: 11, color: 'var(--accent-danger)' }}>
              {t('devStation.launchFailed')} <code style={{ fontFamily: 'var(--font-mono)' }}>{launchError[c.id]}</code>
            </span>
          )}
        </div>
      ))}
    </>
  );
}

export default function DevStationWidget(props: Omit<WidgetShellProps, 'title' | 'icon' | 'children'>) {
  const { t } = useI18n();
  return (
    <WidgetShell {...props} icon="🛠" title={t('devStation.title')} initW={420} initH={560} minW={320} minH={300} canMaximize canResize opaque>
      <ErrorBoundary fallbackLabel={t('devStation.title')}>
        <div style={{ padding: '4px 12px 12px', overflow: 'auto', height: '100%' }}>
          <Connections />
          <Preview />
        </div>
      </ErrorBoundary>
    </WidgetShell>
  );
}
