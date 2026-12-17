// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { Suspense, useEffect, useState, useRef } from 'react';
import { CartridgeAgentRelay } from '../widgets/CartridgeAgentRelay';
import { CartridgeFileNudge } from '../widgets/CartridgeFileNudge';
import { getCartridgeNotice } from '../../lib/cartridgeUpdateNotice';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { useI18n } from '../../i18n/useI18n';
import InfinityLoader from '../shell/InfinityLoader';
import PluginLoadingClock from '../widgets/PluginLoadingClock';
import { usePluginBridge, getTargetOrigin } from '../../hooks/usePluginBridge';
import { useAssistantNameRead } from '../../hooks/useAssistantName';
import { collectDesignTokens } from '../../theme/designTokens';
import { paintedThemeBase } from '../../theme/useTheme';
import { ErrorBoundary } from '../ui/ErrorBoundary';

/**
 * Lazy, like every other widget: this host is imported by App, which is the
 * boot bundle of EVERY window, and a static import here pulled the whole notes
 * app — KaTeX, DOMPurify, the WYSIWYG editor — into the main shell's first
 * paint (measured 2026-09-01: 3.1 MB of boot JS, 1.1 MB without it). The
 * standalone notes window is the one place this mounts, and it can wait a
 * chunk fetch behind the same loader as a cartridge.
 */
const NotesAppContent = lazyWithRetry(() => import('../widgets/NotesAppContent'), { name: 'NotesAppContent' });
import { cartridgeEntrypointUrl, servedEntrypointUrl } from '../../lib/cartridgeUrl';
import { ensureCartridgeStorage } from '../../lib/cartridgeOriginCopy';
import { acquireDevServer, releaseDevServer } from '../../lib/devServerLease';
import { startLaunchTimer, type LaunchTimer } from '../../lib/cartridgeLaunchTiming';

interface MnemoPluginWidget {
  id: string;
  name: string;
  route: string;
  defaultWidth?: number;
  defaultHeight?: number;
  icon?: string;
}

interface MnemoPluginManifest {
  name: string;
  displayName?: string;
  version: string;
  description?: string;
  permissions: string[];
  updateStrategy: 'git' | 'manual';
  entrypoints: {
    main?: string;
    renderer?: string;
  };
  widgets?: MnemoPluginWidget[];
}

interface InstalledPlugin {
  id: string;
  manifest: MnemoPluginManifest;
  absolutePath: string;
}

interface PluginStandaloneHostProps {
  pluginId: string;
  /** Set on an extra window the cartridge opened of itself; handed to its page. */
  instance?: string;
}

export default function PluginStandaloneHost({ pluginId, instance }: PluginStandaloneHostProps) {
  const { t, lang } = useI18n();
  const [plugin, setPlugin] = useState<InstalledPlugin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  /**
   * Iframe loads COUNTED, not a boolean (same fix as PluginWidget). A
   * cartridge document reloads behind a host that never unmounts — HMR, a
   * `location.reload()` from the cartridge itself — and each reload wipes the
   * design tokens we pushed into `<html>`. `setIsLoaded(true)` on an already
   * true value is a no-op, so the re-send below never happened and the
   * cartridge fell back to its own hardcoded colours for good.
   */
  const [loadCount, setLoadCount] = useState(0);
  const [devServerReady, setDevServerReady] = useState(false);
  // Set when main runs this store install's own server (`server:run` granted).
  const [servedUrl, setServedUrl] = useState<string | null>(null);
  /** This window's [CARTRIDGE-LAUNCH] line (lib/cartridgeLaunchTiming). */
  const launchRef = useRef<LaunchTimer | null>(null);

  useEffect(() => {
    let active = true;
    let acquired = false;
    const launch = startLaunchTimer(pluginId, 'window', 'open', () => iframeRef.current?.contentWindow);
    launchRef.current = launch;
    async function loadPlugin() {
      if (pluginId === 'infinity-notes' || pluginId === '@mnemosyne-plugins/infinity-notes') {
        // The built-in notes app has no frame to time: no launch line.
        launch.dispose();
        launchRef.current = null;
        setPlugin({
          id: pluginId,
          manifest: {
            name: 'infinity-notes',
            displayName: 'Sovereign Notes',
            version: '1.0.0',
            permissions: [],
            updateStrategy: 'manual',
            entrypoints: {}
          },
          absolutePath: ''
        });
        setDevServerReady(true);
        return;
      }

      try {
        console.info(`[PluginStandaloneHost] Discovering plugin ${pluginId}...`);
        const res = await window.mnemo.plugins.getInstalled();
        if (!active) return;
        
        if (res.success && res.plugins) {
          const found = (res.plugins as unknown as InstalledPlugin[]).find(p => p.id === pluginId);
          if (found) {
            setPlugin(found);
            
            // Start dev server for the standalone plugin window if needed
            console.info(`[PluginStandaloneHost] Starting dev server for ${pluginId} if needed...`);
            acquired = true;
            const devRes = await acquireDevServer(pluginId);
            if (active) {
              if (devRes.success) {
                launch.server(!!devRes.url);
                console.info(`[PluginStandaloneHost] Dev server ready for ${pluginId}`);
                setServedUrl(devRes.url ?? null);
                setDevServerReady(true);
              } else {
                launch.fail(devRes.error || 'server did not start');
                setError(devRes.error || 'Failed to start dev server');
              }
            }
          } else {
            launch.fail('not installed');
            setError(`Plugin ${pluginId} not found`);
          }
        } else {
          launch.fail('plugin list unavailable');
          setError('Failed to fetch plugins');
        }
      } catch (err) {
        if (active) {
          launch.fail(err instanceof Error ? err.message : String(err));
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    }
    loadPlugin();

    return () => {
      active = false;
      launch.dispose();
      if (launchRef.current === launch) launchRef.current = null;
      const isBuiltinStandalone = pluginId === 'infinity-notes' || pluginId === '@mnemosyne-plugins/infinity-notes';
      // An extra window shares the cartridge's dev server with its main window:
      // closing it must not stop the server the others still use.
      // Deferred: a StrictMode remount takes the lease back before the stop.
      // Only a run that took a lease returns one (the start waits on discovery).
      if (acquired) releaseDevServer(pluginId, { stop: !isBuiltinStandalone && !instance, tag: 'PluginStandaloneHost' });
    };
  }, [pluginId, instance]);

  usePluginBridge(pluginId, iframeRef, devServerReady && isLoaded);

  // The title bar names no cartridge (since 2026-11-10): a name that
  // lingered after its cartridge closed was worse than none.
  //
  // document.title drives the NATIVE window title (Electron follows page titles),
  // which is what Alt+Tab and the taskbar show — every window read "Mnemosyne
  // Infinity" from index.html, so open cartridges were indistinguishable there.
  // The app name goes FIRST because those lists truncate on the right.
  useEffect(() => {
    const title = plugin?.manifest.displayName || plugin?.manifest.name;
    if (!title) return;
    const previous = document.title;
    document.title = `${title} — Mnemosyne OS`;
    return () => { document.title = previous; };
  }, [plugin]);

  /**
   * Live-sync theme, lang AND design tokens into the cartridge iframe.
   *
   * This claimed to be "the same MNEMO_CONFIG_UPDATE contract PluginWidget
   * uses, so a cartridge behaves identically whether it is hosted as a canvas
   * widget or in a standalone window" — and it was not. It shipped `theme` and
   * `lang` and no `tokens`, so a cartridge opened in its own window NEVER
   * received the shell's live variables. Its `var(--accent, …)` fallbacks were
   * all it ever had: a purple Pheme floating in front of a teal OS, whatever
   * the user picked in Appearance.
   *
   * A comment asserting parity is not parity. `cartridgeSdkDrift` now checks
   * both hosts for the same payload.
   */
  useEffect(() => {
    if (!devServerReady || !isLoaded || !iframeRef.current?.contentWindow) return;
    const targetWindow = iframeRef.current.contentWindow;

    const sendUpdate = () => {
      const currentTheme = paintedThemeBase();
      targetWindow.postMessage({
        type: 'MNEMO_CONFIG_UPDATE',
        theme: currentTheme,
        lang,
        tokens: collectDesignTokens()
      }, getTargetOrigin(iframeRef.current));
    };

    sendUpdate();

    // 'style' as well as 'data-theme': Settings → Appearance writes the custom
    // accent and the panel colours as inline custom properties on <html>, and
    // watching only the theme attribute missed every one of them.
    const observer = new MutationObserver(sendUpdate);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style']
    });

    return () => {
      observer.disconnect();
    };
  }, [devServerReady, isLoaded, loadCount, lang]);

  const assistantName = useAssistantNameRead();
  // The name the person gave their assistant (onboarding's last step, StepAvatar), so a cartridge
  // that offers « talk to <her> » calls her by it (orb.summon). Its own
  // message, like the version below: the token effect is pinned by cartridgeSdkDrift.
  useEffect(() => {
    const frame = iframeRef.current?.contentWindow;
    if (!devServerReady || !isLoaded || !frame || !assistantName) return;
    frame.postMessage({ type: 'MNEMO_CONFIG_UPDATE', assistantName }, getTargetOrigin(iframeRef.current));
  }, [devServerReady, isLoaded, loadCount, assistantName]);

  // Version and update ride their OWN message (doc 142 §4.1), like the zoom:
  // the token effect above is pinned by cartridgeSdkDrift. Asked once per
  // load; the answer itself is cached a day in cartridgeUpdateNotice.
  useEffect(() => {
    if (!devServerReady || !isLoaded || !iframeRef.current?.contentWindow) return;
    let alive = true;
    void getCartridgeNotice(pluginId).then((notice) => {
      const frame = iframeRef.current?.contentWindow;
      if (!alive || !frame || (!notice.version && !notice.update)) return;
      frame.postMessage({ type: 'MNEMO_CONFIG_UPDATE', ...notice }, getTargetOrigin(iframeRef.current));
    });
    return () => { alive = false; };
  }, [devServerReady, isLoaded, loadCount, pluginId]);

  useEffect(() => {
    if (!window.mnemo?.agent?.onScoutLog) return;
    const unsub = window.mnemo.agent.onScoutLog((msg) => {
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage(
          { type: 'MNEMO_PLUGIN_EVENT', event: 'scout_log', data: msg },
          getTargetOrigin(iframeRef.current)
        );
      }
    });
    return () => unsub();
  }, []);

  /**
   * The one-time copy of this cartridge's old shared storage into its own
   * origin (doc 287), before its document loads. Same rule as PluginWidget:
   * a widget and this window opening the same cartridge share one copy.
   */
  const [storageReady, setStorageReady] = useState(false);
  useEffect(() => {
    if (!plugin || !devServerReady) return;
    let alive = true;
    const url = servedEntrypointUrl(cartridgeEntrypointUrl(plugin.id, plugin.manifest), servedUrl);
    void ensureCartridgeStorage(plugin.id, url).then((timing) => {
      launchRef.current?.storage(timing, url);
      if (alive) setStorageReady(true);
    });
    return () => { alive = false; };
  }, [plugin, devServerReady, servedUrl]);

  if (error) {
    return (
      <div style={{ padding: 40, color: 'var(--accent-danger)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', textAlign: 'center' }}>
        <span style={{ fontSize: '1.2rem', fontWeight: 'bold', marginBottom: 8 }}>⚠️ {t('plugins.standaloneError')}</span>
        <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{error}</span>
      </div>
    );
  }

  if (!plugin || !devServerReady || !storageReady) {
    return (
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--bg-void)',
        color: 'var(--text-muted)'
      }}>
        <div style={{ marginBottom: 8 }}><InfinityLoader size={110} /></div>
        <span style={{ fontSize: '0.9rem', fontStyle: 'italic', letterSpacing: '0.05em' }}>
          {!devServerReady && plugin
            ? t('plugins.bootingDevServer').replace('{name}', plugin.manifest.displayName || plugin.manifest.name)
            : t('plugins.loadingInterface')}
        </span>
        <PluginLoadingClock />
      </div>
    );
  }

  if (pluginId === 'infinity-notes' || pluginId === '@mnemosyne-plugins/infinity-notes') {
    return (
      <ErrorBoundary fallbackLabel="Sovereign Notes">
        <Suspense fallback={
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-void)' }}>
            <InfinityLoader size={110} />
          </div>
        }>
          <NotesAppContent isStandalone={true} />
        </Suspense>
      </ErrorBoundary>
    );
  }



  const { manifest } = plugin;

  // Theme lives on <html data-theme> (useTheme.tsx) and lang comes from useI18n.
  // The old code read localStorage 'i18nextLng' — a key the host never writes
  // (useI18n persists 'mnemo_lang') — so every standalone window booted in English.
  // The ground, not the theme's name: the cartridge SDK speaks dark | light.
  const currentTheme = paintedThemeBase();

  const queryParams = `?theme=${currentTheme}&lang=${lang}${instance ? `&instance=${encodeURIComponent(instance)}` : ''}`;
  
  const entrypointUrl = servedEntrypointUrl(cartridgeEntrypointUrl(plugin.id, manifest, queryParams), servedUrl);

  return (
    <div style={{ flex: 1, position: 'relative', background: 'var(--bg-void)' }}>
      {!isLoaded && (
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--bg-void)',
          color: 'var(--text-muted)'
        }}>
          <div style={{ marginBottom: 8 }}><InfinityLoader size={110} /></div>
          <span style={{ fontSize: '0.9rem', fontStyle: 'italic', letterSpacing: '0.05em' }}>
            {t('plugins.loading')} {manifest.displayName || manifest.name}...
          </span>
          <PluginLoadingClock />
        </div>
      )}
      {/* Agent calls into this cartridge (sdk.onAgentActions, doc 149). */}
      <CartridgeAgentRelay pluginId={pluginId} iframeRef={iframeRef} active={devServerReady && isLoaded} loadCount={loadCount} />
      <CartridgeFileNudge pluginId={pluginId} iframeRef={iframeRef} active={devServerReady && isLoaded} />
      <iframe
        ref={iframeRef}
        src={entrypointUrl}
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
          // Laid out from the start, transparent until it loaded: never
          // `display: none`, whose process Chromium demotes to the IDLE class
          // (PluginWidget, lib/cartridgeOriginCopy COPY_FRAME_STYLE).
          display: 'block',
          opacity: isLoaded ? 1 : 0,
          background: 'transparent'
        }}
        title={manifest.displayName || manifest.name}
        // Found by lib/orbAudioState: the orb tells cartridges when to lower their sound.
        data-mnemo-cartridge=""
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"
        // Fullscreen of an element in the cartridge (a site preview, a film): only
        // from a click, Escape leaves, Chromium says it on screen.
        allow="fullscreen"
        onLoad={() => { setIsLoaded(true); setLoadCount(n => n + 1); launchRef.current?.frameLoaded(); }}
      />
    </div>
  );
}



