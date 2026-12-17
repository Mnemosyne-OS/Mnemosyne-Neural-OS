// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { RELOAD_CARTRIDGE_EVENT, markReloadHeard, reloadTarget } from '../../lib/cartridgeReload';
import { cartridgeTitle } from '../../lib/cartridgeNames';
import { getCartridgeNotice } from '../../lib/cartridgeUpdateNotice';
import React, { useEffect, useRef, useState } from 'react';
import WidgetShell from './WidgetShell';
import InfinityLoader from '../shell/InfinityLoader';
import PluginLoadingClock from './PluginLoadingClock';
import { useI18n } from '../../i18n/useI18n';
import type { WidgetRect } from '../../utils/snapUtils';
import { usePluginBridge, getTargetOrigin } from '../../hooks/usePluginBridge';
import { useAssistantNameRead } from '../../hooks/useAssistantName';
import { useCartridgeGestures } from '../../hooks/useCartridgeGestures';
import { CartridgeAgentRelay } from './CartridgeAgentRelay';
import { CartridgeFileNudge } from './CartridgeFileNudge';
import { CartridgeReopenWatch } from './CartridgeReopenWatch';
import { useCartridgeMouthWatch } from '../../hooks/useCartridgeMouthWatch';
import { useCartridgeWindowMode } from '../../hooks/useCartridgeWindowMode';
import { collectDesignTokens } from '../../theme/designTokens';
import { paintedThemeBase } from '../../theme/useTheme';
import { useCanvasZoom } from '../../hooks/useCanvasZoom';
import { useFarView } from '../../hooks/useFarView';
import { requestWidgetFocus } from '../canvas/canvasPan';
import HermesFar from './hermes/HermesFar';
import { MNEMO_HERMES_PLUGIN_ID } from './hermes/hermesFarModel';
import TranslatorFar from './translator/TranslatorFar';
import { TRANSLATOR_PLUGIN_ID } from './translator/translatorFarModel';
import { acquireDevServer, releaseDevServer } from '../../lib/devServerLease';
import { servedEntrypointUrl } from '../../lib/cartridgeUrl';
import { toCartridgeOriginUrl } from '../../../../shared/plugins/cartridgeOrigin';
import { ensureCartridgeStorage } from '../../lib/cartridgeOriginCopy';
import { startLaunchTimer, type LaunchTimer } from '../../lib/cartridgeLaunchTiming';
import { TutorialVideoButton, TutorialVideoOverlay } from './CartridgeTutorialVideo';
import { useTutorialVideo } from './useTutorialVideo';

interface PluginWidgetProps {
  id: string; // The ID of the WidgetShell instance
  pluginId: string; // e.g. "@mnemosyne-plugins/example-cartridge"
  pluginName: string;
  widgetName: string;
  /**
   * The window's glyph, declared by the cartridge in `widgets[].icon`. Left
   * undefined the shell falls back to its default diamond — which every
   * cartridge would then share, making them indistinguishable on a zoomed-out
   * canvas. Passing it is what gives a cartridge an identity at distance.
   */
  icon?: string;
  entrypointUrl: string; // e.g. "mnemo-plugin://example-cartridge/index.html?widget=chat"
  
  // Props from SpatialCanvas
  initialX: number;
  initialY: number;
  initW?: number;
  initH?: number;
  zIndex: number;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onClose: () => void;
  onFocus: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
  isActive?: boolean;
}

/**
 * PluginWidget (Cartridge Host)
 *
 * This component hosts third-party or autonomous editions (like the Prime Number Lab)
 * in total CSS isolation using an iframe.
 *
 * It acts as the "Border Control" (Security Gateway):
 * It listens to postMessage events from the iframe, verifies permissions with the OS,
 * and if authorized, forwards the request to the real `window.mnemo` API.
 */
export const PluginWidget: React.FC<PluginWidgetProps> = ({
  id,
  pluginId,
  pluginName,
  widgetName,
  icon,
  entrypointUrl,
  initialX,
  initialY,
  initW = 800,
  initH = 600,
  zIndex,
  canvasRef,
  others,
  onClose,
  onFocus,
  onDragEnd,
  onResizeEnd,
  onGuide,
  isActive,
}) => {
  const { lang, t } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  /**
   * Counts iframe loads, not "has it loaded" — and that distinction is the
   * whole point.
   *
   * A cartridge document can load MANY times behind a widget that never
   * unmounts: a Vite HMR full reload while developing, a cartridge calling
   * `location.reload()` (the doc 73 mirror restore does exactly that), any
   * in-app navigation. Every one of those hands us a BRAND NEW document with
   * an empty `<html>` — the design tokens we pushed into the previous one are
   * gone with it.
   *
   * `setIsLoaded(true)` could not see that: it was already true, React bailed
   * out on the identical value, the effect below never re-ran, and nothing
   * re-sent the tokens. The cartridge came back styled with its own hardcoded
   * fallbacks and stayed that way until the user happened to change the OS
   * theme — which is precisely what "the host skin stopped following
   * Mnemosyne" looked like.
   */
  const [loadCount, setLoadCount] = useState(0);
  const [devServerReady, setDevServerReady] = useState(false);
  // Bumped when the cartridge's code or its server grant changed (see the
  // onChanged effect below): the frame remounts AND main is asked again what
  // to serve, so an Allow or a Withdraw in the store reaches an open tile.
  // Also bumped by a « Reload » and by a window that came back during its
  // close (CartridgeReopenWatch, doc 39 §9).
  const [codeRevision, setCodeRevision] = useState(0);
  // Set when main runs this store install's own server (`server:run` granted).
  const [servedUrl, setServedUrl] = useState<string | null>(null);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  // « How it works » (manifest `tutorialVideo`): the ▶ in the title bar, the player over the app.
  const tutorialVideo = useTutorialVideo(pluginId, lang, codeRevision);
  const [tutorialOpen, setTutorialOpen] = useState(false);

  // The ground, not the theme's name: the cartridge SDK speaks dark | light.
  const theme = paintedThemeBase();

  /**
   * MnemoHermes gets a host-drawn distance view: gateway state + start/stop.
   * It is laid OVER the frame, never in place of it — unmounting the iframe
   * would throw away the cartridge's chat every time the board pulls away.
   * Other cartridges keep the shell's glyph.
   */
  // The Translator too (doc 214 §8): a quick translation from across the board.
  const hostFarView = pluginId === MNEMO_HERMES_PLUGIN_ID || pluginId === TRANSLATOR_PLUGIN_ID;
  const far = useFarView(id);

  // Quantised to steps of 0.05 so a wheel gesture costs a handful of
  // postMessages instead of one per painted frame, per open cartridge.
  const canvasZoom = useCanvasZoom();
  const zoomStep = Math.round(canvasZoom * 20) / 20;
  // Read by the token broadcast so a cartridge's FIRST message already
  // carries the zoom, instead of rendering full-size for one frame.
  const zoomStepRef = useRef(zoomStep);

  // A window saved before one origin per cartridge (doc 287) still names
  // `mnemo-plugin://app/<id>/…`, which the protocol no longer serves.
  const baseUrl = servedEntrypointUrl(toCartridgeOriginUrl(entrypointUrl, pluginId), servedUrl);

  /**
   * The one-time copy of this cartridge's old shared storage into its own
   * origin (doc 287) runs BEFORE its document loads: a cartridge that read its
   * settings first would find them missing and write fresh ones. Keyed by the
   * URL, so a frame moved to another origin waits for that one.
   */
  const [storageReadyFor, setStorageReadyFor] = useState<string | null>(null);
  /** This opening's [CARTRIDGE-LAUNCH] line (lib/cartridgeLaunchTiming), one per server effect run. */
  const launchRef = useRef<LaunchTimer | null>(null);
  useEffect(() => {
    if (!devServerReady) return;
    let alive = true;
    void ensureCartridgeStorage(pluginId, baseUrl).then((timing) => {
      launchRef.current?.storage(timing, baseUrl);
      if (alive) setStorageReadyFor(baseUrl);
    });
    return () => { alive = false; };
  }, [pluginId, baseUrl, devServerReady]);
  const frameReady = devServerReady && storageReadyFor === baseUrl;

  // Construct entrypoint with active theme and lang query params
  const finalUrl = (() => {
    try {
      const url = new URL(baseUrl);
      url.searchParams.set('theme', theme);
      url.searchParams.set('lang', lang);
      return url.toString();
    } catch {
      const separator = baseUrl.includes('?') ? '&' : '?';
      return `${baseUrl}${separator}theme=${theme}&lang=${lang}`;
    }
  })();

  // Synchronize theme and lang changes to the iframe contentWindow in real-time
  useEffect(() => {
    if (!devServerReady || !isLoaded || !iframeRef.current?.contentWindow) return;

    const targetWindow = iframeRef.current.contentWindow;

    // Send config update. `tokens` carries the shell's live design variables
    // (computed — custom accent and Appearance overrides resolved) so a
    // cartridge styled with var(--accent)/var(--bg-panel) follows the user's
    // look; the SDK's onHostConfig() applies them cartridge-side.
    const sendUpdate = () => {
      const currentTheme = paintedThemeBase();
      targetWindow.postMessage({
        type: 'MNEMO_CONFIG_UPDATE',
        theme: currentTheme,
        lang,
        zoom: zoomStepRef.current,
        tokens: collectDesignTokens()
      }, getTargetOrigin(iframeRef.current));
    };

    sendUpdate();

    // 'style' too: Settings → Appearance applies its overrides (custom accent,
    // panel colors) as inline custom properties on <html>.
    const observer = new MutationObserver(sendUpdate);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style']
    });

    return () => {
      observer.disconnect();
    };
    // `loadCount` and not `isLoaded`: a reloaded cartridge needs the tokens
    // pushed again, and only a counter changes on the second load.
  }, [devServerReady, isLoaded, loadCount, lang]);

  // Zoom rides its OWN message, deliberately. Folding it into the effect above
  // would recompute every design token on each zoom step, and that effect's
  // dependency list is pinned by cartridgeSdkDrift — a guard about token
  // re-sends, which this has nothing to do with.
  useEffect(() => {
    zoomStepRef.current = zoomStep;
    if (!devServerReady || !isLoaded || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(
      { type: 'MNEMO_CONFIG_UPDATE', zoom: zoomStep },
      getTargetOrigin(iframeRef.current),
    );
  }, [devServerReady, isLoaded, loadCount, zoomStep]);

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
    let active = true;
    setDevServerReady(false);
    setServedUrl(null);
    // A Reload asks the storage again: until it answers the frame waits, as on
    // the first open (doc 287 §4), and the line dates that step.
    setStorageReadyFor(null);
    const launch = startLaunchTimer(pluginId, 'widget', codeRevision > 0 ? 'reload' : 'open', () => iframeRef.current?.contentWindow);
    launchRef.current = launch;
    const initDevServer = async () => {
      try {
        console.info(`[PluginWidget] Starting dev server for ${pluginId} if needed...`);
        const res = await acquireDevServer(pluginId);
        if (active) {
          if (res.success) {
            launch.server(!!res.url);
            setServedUrl(res.url ?? null);
            setDevServerReady(true);
          } else {
            launch.fail(res.error || 'server did not start');
            setLoadingError(res.error || 'Failed to start dev server');
          }
        }
      } catch (err) {
        if (active) {
          launch.fail(err instanceof Error ? err.message : String(err));
          setLoadingError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    initDevServer();

    return () => {
      active = false;
      launch.dispose();
      if (launchRef.current === launch) launchRef.current = null;
      // Deferred and lease-counted: a StrictMode remount (or a second widget
      // of the same cartridge) must not kill the server it still uses.
      releaseDevServer(pluginId, { tag: 'PluginWidget' });
    };
  }, [pluginId, codeRevision]);

  usePluginBridge(pluginId, iframeRef, devServerReady && isLoaded);
  // Hand gestures, for a cartridge that asks (sdk.onGestures, doc 106 §32).
  useCartridgeGestures(id, pluginId, iframeRef, devServerReady && isLoaded, loadCount);
  // Hand-to-mouth contacts, for a cartridge that asks (sdk.onMouthWatch, doc 139 §5).
  useCartridgeMouthWatch(id, pluginId, iframeRef, devServerReady && isLoaded, loadCount);
  // Its own window fullscreen or back, asked from its distance view (hooks/useCartridgeWindowMode).
  useCartridgeWindowMode(id, pluginId, iframeRef);

  /**
   * The cartridge's code changed under this widget (MnemoHub update or
   * uninstall, main/windows/appWindows `cartridgeChanged`). Updated: the frame
   * is remounted onto the new files. Uninstalled: the widget closes — left
   * open it would keep calling a bridge that no longer knows its id.
   */
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    return window.mnemo.plugins.onChanged(({ pluginId: changed, kind }) => {
      if (changed !== pluginId) return;
      if (kind === 'uninstalled') {
        onCloseRef.current();
        return;
      }
      setIsLoaded(false);
      setCodeRevision(n => n + 1);
    });
  }, [pluginId]);

  // The Dev desktop's « Reload » (doc 131): the same remount, on demand.
  useEffect(() => {
    const onReload = (e: Event) => {
      if (reloadTarget(e) !== pluginId) return;
      markReloadHeard(e);
      setIsLoaded(false);
      setCodeRevision(n => n + 1);
    };
    window.addEventListener(RELOAD_CARTRIDGE_EVENT, onReload);
    return () => window.removeEventListener(RELOAD_CARTRIDGE_EVENT, onReload);
  }, [pluginId]);

  return (
    <WidgetShell
      id={id}
      title={cartridgeTitle(pluginName, widgetName)}
      // `icon` undefined leaves the shell's default: a cartridge that declared
      // no glyph gets the generic one, and the shell knows not to paint that
      // one big at a distance.
      icon={icon}
      initialX={initialX}
      initialY={initialY}
      initW={initW}
      initH={initH}
      zIndex={zIndex}
      canvasRef={canvasRef}
      others={others}
      onClose={onClose}
      onFocus={onFocus}
      onDragEnd={onDragEnd}
      onResizeEnd={onResizeEnd}
      onGuide={onGuide}
      isActive={isActive}
      hasFarView={hostFarView}
      headerActions={tutorialVideo ? <TutorialVideoButton open={tutorialOpen} onOpen={() => setTutorialOpen(o => !o)} /> : undefined}
    >
      <div style={{ width: '100%', height: '100%', backgroundColor: 'var(--bg-panel)', display: 'flex', flexDirection: 'column', position: 'relative' }}>
        {loadingError && (
          // ⛔ `#ef4444` was a hardcoded colour (rule 12), and `--text-dim`
          // does not exist in any theme — an undefined variable with no
          // fallback drops the declaration, so this text was never dimmed at
          // all. Both replaced by the tokens that do exist.
          <div style={{ padding: 24, color: 'var(--accent-danger-text)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', textAlign: 'center' }}>
            <span style={{ fontSize: '1.2rem', fontWeight: 'bold', marginBottom: 8 }}>⚠️ {t('widget.pluginError')}</span>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{loadingError}</span>
          </div>
        )}

        {!loadingError && (!devServerReady || !isLoaded) && (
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
            backgroundColor: 'var(--bg-panel)',
            zIndex: 10,
            color: 'var(--text-muted)'
          }}>
            <div style={{ marginBottom: 8 }}><InfinityLoader size={110} /></div>
            <span style={{ fontSize: '0.9rem', fontStyle: 'italic', letterSpacing: '0.05em' }}>
              {!devServerReady
                ? t('widget.pluginBooting').replace('{name}', pluginName)
                : t('widget.pluginLoading')}
            </span>
            <PluginLoadingClock />
          </div>
        )}

        {/* allow-downloads: without that token Chromium silently blocks every
            download a cartridge triggers — "save this image" did nothing and
            reported nothing. The user still confirms in the browser's own
            download UI; a frame cannot write to disk unattended. */}
        {/* Closed then opened again before its exit ended (doc 39 §9): the
            same remount as an update, so the frame loads the files on disk
            instead of keeping the build it loaded first. One line in the main
            log, so a field report can tell this reload from a stale frame. */}
        {tutorialVideo && tutorialOpen && (
          <TutorialVideoOverlay video={tutorialVideo} onClose={() => setTutorialOpen(false)} />
        )}
        <CartridgeReopenWatch
          onReopened={() => {
            window.mnemo.logs?.note?.(`[cartridge] ${pluginId} reopened during its close: its frame loads again`);
            setIsLoaded(false);
            setCodeRevision(n => n + 1);
          }}
        />
        {/* Agent calls into this cartridge (sdk.onAgentActions, doc 149): a child, so this window's hooks never change. */}
        <CartridgeAgentRelay pluginId={pluginId} iframeRef={iframeRef} active={devServerReady && isLoaded} loadCount={loadCount} />
        <CartridgeFileNudge pluginId={pluginId} iframeRef={iframeRef} active={devServerReady && isLoaded} />
        {frameReady && (
          <iframe
            key={codeRevision}
            ref={iframeRef}
            src={finalUrl}
            style={{
              width: '100%',
              height: '100%',
              border: 'none',
              // Laid out from the start, transparent until it loaded: a frame
              // in `display: none` runs in a process Chromium demotes to the
              // Windows IDLE class, and on a busy machine its load crawls
              // (measured 2026-12-03, lib/cartridgeOriginCopy COPY_FRAME_STYLE:
              // 60-109 s hidden against 2-3 s laid out, all cores busy).
              display: 'block',
              background: 'transparent',
              // Under a host far view the frame keeps running but is not
              // painted, so that view can be glass like the rest of the window
              // without the cartridge reading through it. Opacity, not
              // visibility: a hidden frame gets its rendering throttled.
              opacity: !isLoaded || (hostFarView && far && (pluginId === MNEMO_HERMES_PLUGIN_ID || pluginId === TRANSLATOR_PLUGIN_ID)) ? 0 : 1,
            }}
            title={pluginName}
            // Found by lib/orbAudioState: the orb tells cartridges when to lower their sound.
            data-mnemo-cartridge=""
            sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"
            // Fullscreen of an element in the cartridge (a site preview, a film): only
            // from a click, Escape leaves, Chromium says it on screen.
            allow="fullscreen"
            // Fires on EVERY document this frame loads, not just the first.
            onLoad={() => { setIsLoaded(true); setLoadCount(n => n + 1); launchRef.current?.frameLoaded(); }}
          />
        )}

        {/* No ground of its own: the frame under it is at opacity 0 (above),
            so the far view is drawn on the window's glass. An opaque
            --widget-panel-solid here made the far view a black block. */}
        {hostFarView && far && pluginId === MNEMO_HERMES_PLUGIN_ID && (
          <div data-testid="hermes-far-layer" style={{ position: 'absolute', inset: 0, zIndex: 20 }}>
            <HermesFar lang={lang} t={t} onOpen={() => requestWidgetFocus(id)} />
          </div>
        )}
        {hostFarView && far && pluginId === TRANSLATOR_PLUGIN_ID && (
          <div data-testid="translator-far-layer" style={{ position: 'absolute', inset: 0, zIndex: 20 }}>
            <TranslatorFar lang={lang} t={t} onOpen={() => requestWidgetFocus(id)} />
          </div>
        )}
      </div>
    </WidgetShell>
  );
};
