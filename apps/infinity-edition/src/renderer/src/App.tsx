// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { lazyWithRetry } from './lib/lazyWithRetry';
import SpatialCanvas from './components/canvas/SpatialCanvas';
import TitleBar from './components/shell/TitleBar';
import BootSplash from './components/shell/BootSplash';
import { writeCanvasUnlocked } from './theme/useCanvasUnlock';
import { useNavSide, cornerRailInsets } from './theme/useNavSide';
/**
 * Two branches the main shell never takes after its first run, kept out of
 * its boot bundle: the onboarding (one run per install) and the standalone
 * cartridge host (its own window, with the plugin bridge behind it). Both
 * mount under the splash, so the fallback has nothing to show.
 */
const Onboarding = lazyWithRetry(() => import('./components/onboarding/Onboarding'), { name: 'Onboarding' });
const PluginStandaloneHost = lazyWithRetry(() => import('./components/canvas/PluginStandaloneHost'), { name: 'PluginStandaloneHost' });
// Asks main 6 s after boot and is empty on almost every machine, so it
// stays out of the boot graph (bootImportsDrift).
const FreeMemoryToast = lazyWithRetry(() => import('./components/shell/FreeMemoryToast'), { name: 'FreeMemoryToast' });
const EngineUpdateCard = lazyWithRetry(() => import('./components/shell/EngineUpdateCard'), { name: 'EngineUpdateCard' });
// Doc 204 §11: lazy, it waits 12 s after boot before doing anything; nothing of it belongs in the first paint.
const RepoMixNoticeHost = lazyWithRetry(() => import('./components/vault/repoTriage/RepoMixNoticeHost'), { name: 'RepoMixNoticeHost' });
// Doc 204 §12: the background sort card; asks main once, renders nothing on almost every machine.
const RepoReclassifyProgressHost = lazyWithRetry(() => import('./components/vault/repoTriage/RepoReclassifyProgressHost'), { name: 'RepoReclassifyProgressHost' });
// The card encoder's offer (doc 160 §10.4): it shares its words with the
// settings section, which lives behind the settings boundary.
const EmbedGpuOfferCard = lazyWithRetry(() => import('./components/shell/EmbedGpuOfferCard'), { name: 'EmbedGpuOfferCard' });
const PropertyOfferCard = lazyWithRetry(() => import('./components/shell/PropertyOfferCard'), { name: 'PropertyOfferCard' });
// Shown only while a human has turned the camera on (doc 106 §13), so it
// stays out of the boot graph: most installs never load it.
const GestureHud = lazyWithRetry(() => import('./components/canvas/gesture/GestureHud'), { name: 'GestureHud' });
// The Création screen (doc 270 §5): opened on request only, never at boot.
const CreationStudio = lazyWithRetry(() => import('./components/creation/CreationStudio'), { name: 'CreationStudio' });
// The camera loop and everything it imports (the engine, its detectors, the
// pad and the scroll) stay out of the boot graph too: the host renders
// nothing, and nothing runs until a human allows the camera.
const GestureEngineHost = lazyWithRetry(() => import('./components/canvas/gesture/GestureEngineHost'), { name: 'GestureEngineHost' });
const WakeHost = lazyWithRetry(() => import('./components/shell/wake/WakeHost'), { name: 'WakeHost' });
const PhraseMatteRoomHost = lazyWithRetry(() => import('./components/shell/PhraseMatteRoomHost'), { name: 'PhraseMatteRoomHost' });
const GestureCursor = lazyWithRetry(() => import('./components/canvas/gesture/GestureCursor'), { name: 'GestureCursor' });
const GesturePad = lazyWithRetry(() => import('./components/canvas/gesture/GesturePad'), { name: 'GesturePad' });
const GestureQuickButton = lazyWithRetry(() => import('./components/canvas/gesture/GestureQuickButton'), { name: 'GestureQuickButton' });
const GestureHandOverlay = lazyWithRetry(() => import('./components/canvas/gesture/GestureHandOverlay'), { name: 'GestureHandOverlay' });
import IngestWavePrompt from './components/shell/IngestWavePrompt';
import ShellCardStack from './components/shell/ShellCardStack';
import WorkCard from './components/shell/WorkCard';
import TheiaGpuPrompt from './components/shell/TheiaGpuPrompt';
import UpdateDownloadCard from './components/shell/UpdateDownloadCard';
import TodoArrivalCard from './components/shell/TodoArrivalCard';
import SecurityAdvisoryCard from './components/shell/SecurityAdvisoryCard';
import FounderReplyCard from './components/shell/FounderReplyCard';
import AnnouncementCard from './components/shell/AnnouncementCard';
import GestureLearnCard from './components/shell/GestureLearnCard';
import DocWatchErrorBanner from './components/shell/DocWatchErrorBanner';
import QuitConsolidationPrompt from './components/shell/QuitConsolidationPrompt';
import BugReportProvider from './components/feedback/BugReportProvider';
import FeedbackNudge from './components/feedback/FeedbackNudge';
import GiftHost from './components/gifts/GiftHost';
import WhatsNewHost from './components/whatsNew/WhatsNewHost';
import { CartridgeAgentOpener } from './components/widgets/CartridgeAgentOpener';
import LicenseOfferHost from './components/licenseOffer/LicenseOfferHost';
import { queueFarViewIntro } from './components/canvas/farViewIntroStore';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { useWidgetStyle } from './theme/useWidgetStyle';
import { seedFirstRunIconPack } from './theme/iconPacks';
// From the leaf module, not from useTextToSpeech: that import was the one
// static edge keeping the whole TTS engine layer in the boot bundle.
import { TTS_FALLBACK_EVENT, mirrorStoredVoicePrefs, runRetiredEngineMigration, ttsFallbackCard } from './components/widgets/chat/ttsPreferences';
import { useI18n } from './i18n/useI18n';
import { isFloatingOrbWindow, isPrimaryShellWindow } from './lib/shellWindow';
import { openSettingsAt } from './lib/settingsDeepLink';
import { startAttentionBridge } from './lib/vaultAttention';
import { markFirstBoard } from './lib/firstBoardClock';
import { ONBOARDING_TOUR_EVENT } from './lib/onboardingTour';
// Type only: lib/creationOpen stays out of the boot graph (bootImportsDrift).
import type { CreationOpenDetail } from './lib/creationOpen';

/**
 * lib/creationOpen.CREATION_OPEN_EVENT, spelt here so that file stays out of
 * the boot graph; creationLiveModel.test.ts holds the two spellings together.
 */
const CREATION_OPEN_EVENT = 'mnemo:creation-open';

/**
 * Minimum time the boot splash stays up so the animation is actually seen,
 * even when the profile check resolves in a few hundred ms.
 *
 * 🚨 It was 1200 ms, and that was a full second the app spent WAITING on a
 * machine that was already done. Measured 2026-09-04 over 210 launches: the
 * renderer reaches its first sign of life in 0.4 s at the 25th percentile and
 * 0.1 s at best, while `profile.has()` is a single IPC reading one JSON file.
 * On a quiet machine everything below this line was finished long before the
 * timer was.
 *
 * ⚖️ Lowered rather than removed: the floor exists so the splash cannot FLASH —
 * appear and vanish inside one frame on a fast start, or worse, half-appear.
 * 400 ms still shows the animation and still covers the cross-fade; it just
 * stops holding a finished app hostage to a timer.
 *
 * 🪤 This is the only place in the whole boot where a fixed delay is charged to
 * every single launch. Everything else that looked like a boot cost on the same
 * measurement pass turned out to be either work deliberately deferred until
 * AFTER the window is up, or plain silence while the main process waits for the
 * renderer.
 */
const MIN_SPLASH_MS = 400;

/**
 * App — Main entry point
 * Decides between Onboarding (first run) and the spatial Canvas (already configured)
 */
export default function App() {
  const [loading, setLoading] = useState(true);
  const [minElapsed, setMinElapsed] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const [hasProfile, setHasProfile] = useState(false);
  // « Refaire l'onboarding » (lib/onboardingTour): the wizard over the board, deleting nothing.
  const [tour, setTour] = useState(false);
  // The Création screen (lib/creationOpen): over the board, with the request it was opened with.
  const [creation, setCreation] = useState<{ request: string | null; key: number } | null>(null);

  // Apply saved widget-window appearance overrides + keep them in sync.
  useWidgetStyle();

  useEffect(() => {
    window.mnemo.profile.has().then((has: boolean) => {
      // No profile = a genuinely new install (the same check that routes to
      // onboarding). Seed the coloured icon set now, before anything paints, so
      // the first launch is not monochrome. Existing installs never reach this
      // branch and keep whatever they have — see seedFirstRunIconPack.
      if (!has) seedFirstRunIconPack();
      setHasProfile(has);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setMinElapsed(true), MIN_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  // The attention (which vaults answer) can now be set from OUTSIDE this
  // window — the capture browser's Ask panel runs from main. Armed here rather
  // than in the surfaces that read it, because a pad mounted after the change
  // would otherwise show yesterday's attention until a reload.
  useEffect(() => startAttentionBridge(), []);

  const pluginIdParam = useMemo(
    () => new URLSearchParams(window.location.search).get('pluginId'),
    [],
  );
  // An extra window a cartridge opened of itself (plugins.detach).
  const instanceParam = useMemo(
    () => new URLSearchParams(window.location.search).get('instance') ?? undefined,
    [],
  );

  /**
   * The app-wide singletons belong to ONE window.
   *
   * The same page is loaded by the main shell, by a copy on a second display
   * (`?display=N`) and by a standalone cartridge, so anything mounted
   * unconditionally here exists once per window: two watchers polling the gate
   * for one answer, two celebrations for one gift, two nudges of which closing
   * one leaves the other. See lib/shellWindow.
   */
  const primaryWindow = useMemo(() => isPrimaryShellWindow(), []);
  // [DOC-207 §12.2] The Harness settings bridge (mirror to main, an agent's
  // change applied here): the board's window from its first paint, and the
  // pinned orb's. Not in the orb component, which mounts on the first gesture
  // (verifier pass, 07/11: before it, main read « not yet » and set timed out).
  // Loaded after the first paint: the boot import graph has a ceiling (bootImportsDrift).
  useEffect(() => {
    if (!(primaryWindow || isFloatingOrbWindow())) return undefined;
    let stop: (() => void) | null = null;
    let gone = false;
    import('./lib/harnessPrefsMirror')
      .then((m) => { if (!gone) stop = m.startHarnessPrefsBridge(); })
      .catch((err: unknown) => console.warn('[harness] the settings bridge could not start:', err));
    return () => { gone = true; stop?.(); };
  }, [primaryWindow]);

  useEffect(() => {
    if (!primaryWindow) return;
    const open = () => setTour(true);
    window.addEventListener(ONBOARDING_TOUR_EVENT, open);
    return () => window.removeEventListener(ONBOARDING_TOUR_EVENT, open);
  }, [primaryWindow]);

  useEffect(() => {
    // Every board window, not only the primary one: each mounts the palette and the ask line that
    // raise this event, and main sends the live events to all of them.
    // A new request remounts the screen (key), so it starts with that request.
    const open = (e: Event) => {
      const request = (e as CustomEvent<CreationOpenDetail>).detail?.request ?? null;
      setCreation((prev) => ({ request, key: (prev?.key ?? 0) + 1 }));
    };
    window.addEventListener(CREATION_OPEN_EVENT, open);
    return () => window.removeEventListener(CREATION_OPEN_EVENT, open);
  }, []);

  const handleOnboardingComplete = () => {
    // A fresh install has just been walked through the app: the running
    // version's notes are recorded as seen WITHOUT being shown, so the first
    // "what's new" a newcomer meets is the one after their first update. The
    // write is fire-and-forget — the profile flip must not wait on it.
    window.mnemo?.whatsNew?.update({ markSeen: true })
      .then(r => { if (!r.success) console.warn('[whats-new] could not mark the first version seen:', r.error); })
      .catch(err => console.warn('[whats-new] could not mark the first version seen:', err));
    // [DOC-31 §14.14] A newcomer's board has no edges, and is shown the far view
    // once (Tony, 2026-10-16: « au premier démarrage débloque le canvas »).
    writeCanvasUnlocked(true);
    // Queued BEFORE the profile flips, synchronously: the free licence offer
    // mounts with the profile and must already see the introduction pending,
    // or the two come up on top of each other (licenseOfferModel). The store
    // is in the boot graph anyway, through LicenseOfferHost.
    queueFarViewIntro();
    // The moment the first-launch cards count from, so they come one at a time.
    markFirstBoard();
    setHasProfile(true);
  };

  // Stable, because it is handed to SpatialCanvas and travels from there into
  // the memoised widget layer: a fresh closure here would re-render every open
  // window on any App render (see CanvasWidgets).
  const handleReset = useCallback(() => {
    setHasProfile(false);
  }, []);

  // Profile resolved AND the splash has shown long enough → cross-fade to content.
  const ready = !loading && minElapsed;

  // Safety net: unmount the splash shortly after `ready` even if the CSS
  // transitionend never fires (e.g. prefers-reduced-motion → no transition).
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setSplashGone(true), 650);
    return () => clearTimeout(timer);
  }, [ready]);

  // Once the splash is gone AND the renderer goes idle, tell the main process
  // the UX finished loading: heavy background boot (DocWatch vault mounts,
  // cache warm, embedding) waits on this signal so it never competes with
  // widget/app loading (it used to start on a blind 1s timer → boot freeze).
  // The idle timeout still fires under sustained rAF load; main also has its
  // own fallback, so a missed signal only delays background services.
  useEffect(() => {
    if (!splashGone) return;
    const signal = () => {
      window.mnemo.system.uiReady?.().catch((err: unknown) =>
        console.warn('[BOOT] uiReady signal failed:', err)
      );
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => signal(), { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(signal, 1500);
    return () => clearTimeout(timer);
  }, [splashGone]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {/* Content mounts under the splash as soon as the profile is known, then
          fades in while the splash fades out — a smooth crossfade, no hard swap. */}
      {!loading && (
        <div
          className={`app-content-enter${ready ? ' is-ready' : ''}`}
          style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}
        >
          {/* The work readout may dock in the header, but only in the shell:
              a cartridge window has no card stack either. */}
          <TitleBar workReadout={!pluginIdParam} palette={!pluginIdParam} />
          {/* "Report a problem" for every window in here. Mounted around BOTH
              branches: a cartridge running in its own window is where a defect
              is least likely to be reproducible without one. */}
          <BugReportProvider>
          {pluginIdParam ? (
            <ErrorBoundary fallbackLabel="Plugin" surface="plugin-window">
              <Suspense fallback={null}>
                <PluginStandaloneHost pluginId={pluginIdParam} instance={instanceParam} />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <>
              {hasProfile ? (
                <>
                  <ErrorBoundary fallbackLabel="Spatial Canvas" surface="canvas">
                    <SpatialCanvas onReset={handleReset} />
                  </ErrorBoundary>
                  {/* Over the board, never instead of it: an unmounted canvas would
                      drop the layout changes its autosave has not written yet.
                      Under the title bar, never over it: its native drag region
                      ignores what is painted above it, so a band laid there
                      moved the window instead of taking the click. */}
                  {tour && (
                    <div data-testid="onboarding-tour" style={{ position: 'fixed', inset: '36px 0 0 0', zIndex: 13000, display: 'flex', background: 'var(--bg-void)' }}>
                      <ErrorBoundary fallbackLabel="Onboarding tour" surface="onboarding-tour">
                        <Suspense fallback={null}>
                          <Onboarding tour onComplete={() => setTour(false)} />
                        </Suspense>
                      </ErrorBoundary>
                    </div>
                  )}
                  {/* Over the board like the tour: closing it never stops a creation, which runs in main. */}
                  {creation && (
                    <div data-testid="creation-layer" style={{ position: 'fixed', inset: '36px 0 0 0', zIndex: 12900, display: 'flex', background: 'var(--bg-void)' }}>
                      <ErrorBoundary fallbackLabel="Creation" surface="creation">
                        <Suspense fallback={null}>
                          <CreationStudio key={creation.key} initialRequest={creation.request} onClose={() => setCreation(null)} />
                        </Suspense>
                      </ErrorBoundary>
                    </div>
                  )}
                </>
              ) : (
                <ErrorBoundary fallbackLabel="Onboarding" surface="onboarding">
                  <Suspense fallback={null}>
                    <Onboarding onComplete={handleOnboardingComplete} />
                  </Suspense>
                </ErrorBoundary>
              )}
            </>
          )}
          </BugReportProvider>
          {/* One column for the corner toasts. Both used to sit at bottom 24 /
              right 24 on their own, so a network drop that fell back to another
              model AND to the system voice drew one card on top of the other. */}
          <CornerToastColumn>
            <FallbackToast />
            {/* Neural TTS failed → fell back to the system voice: say WHY, never silent. */}
            <TtsFallbackToast />
            {/* What the « Free memory » action did: fired from a key, no panel to say it.
                Lazy: it loads right after the first paint and stays out of the boot graph. */}
            <Suspense fallback={null}>
              <FreeMemoryToast />
            </Suspense>
          </CornerToastColumn>
          {/* One stack, centred under the header. These three used to be three
              absolutely-positioned cards in the same bottom-right corner, two
              of them sharing a z-index, in the one place nobody looks while
              working ("à chaque fois je la loupe"). */}
          <ShellCardStack>
            {/* Governance gate for large DocWatch catch-up waves — non-modal. */}
            <IngestWavePrompt />
            {/* What the machine is doing once the question is answered, and for
                every job that never asked one (an auto-started wave, the image
                index pass, OCR, a model download). */}
            <WorkCard />
            {/* « Pressé ? » — a big Theia pass on CPU with a CUDA GPU idle (doc 86). */}
            <TheiaGpuPrompt />
            {/* « Ta carte NVIDIA peut encoder ta mémoire » — no vector yet, or a
                big wave about to go to the CPU (doc 160 §10.4). Asks, never downloads. */}
            <ErrorBoundary fallbackLabel="Card encoder offer" surface="embed-gpu-offer">
              <Suspense fallback={null}><EmbedGpuOfferCard /></Suspense>
            </ErrorBoundary>
            {/* "These notes have a Status: sort them by it?" — after a folder's
                scan, the properties that could sort it (doc 213 §5). Asks, never files. */}
            <ErrorBoundary fallbackLabel="Property offer" surface="property-offer">
              <Suspense fallback={null}><PropertyOfferCard /></Suspense>
            </ErrorBoundary>
            {/* An accepted update, while it downloads — the dialog closes on it. */}
            <UpdateDownloadCard />
            {/* An agent filed tasks into the backlog. Until this card the only
                trace was a console line, so a write that happened while the
                To-do was closed looked exactly like no write at all. */}
            <TodoArrivalCard />
            {/* The ONE thing MnemoHub is allowed to say without being opened:
                an installed cartridge is below the signed catalog's
                `criticalSince`. Everything else waits behind the store's pill,
                because being nagged to update what you never use is worse than
                silence — and this card is what stops that silence from also
                swallowing a security fix. */}
            <SecurityAdvisoryCard />
            {/* A local engine installed on another recipe than this app asks
                for (engineRecipe.ts). Settings has the same line, but people
                rarely open Settings. Installs nothing. */}
            <ErrorBoundary fallbackLabel="Engine updates" surface="engine-update-card">
              <Suspense fallback={null}>
                <EngineUpdateCard />
              </Suspense>
            </ErrorBoundary>
            {/* The founder answered something this person wrote (doc 101 §14).
                Main listens; this only reads what main pushed. */}
            {/* Both wait for the profile: onboarding is the first thing a new
                install reads, and an announcement drawn over it hides the step
                it is asking the person to take. */}
            {primaryWindow && hasProfile && <FounderReplyCard />}
            {/* The founder's announcements, verified in main (doc 101 §15). */}
            {primaryWindow && hasProfile && <AnnouncementCard />}
          </ShellCardStack>
          {/* The gestures wanted at onboarding, to be learnt: a modal 20 min after the first board, or at the first pause. */}
          {primaryWindow && hasProfile && <GestureLearnCard />}
          {/* The vault WATCHER died (inotify ENOSPC & co): DocWatch is dead and
              looks configured — an error nobody is shown reads as an empty
              folder (doc 91 §6.4). */}
          <DocWatchErrorBanner />
          {/* [QUIT-CONSOLIDATION] "Consolidate before closing?" — holds the close.
              Shell only: a cartridge launched in its own window is not the OS
              closing, so it must never raise the session's consolidation prompt
              (main also gates the IPC — see quitConsolidationController). */}
          {!pluginIdParam && <QuitConsolidationPrompt />}
          {/* The one time the app asks what you think of it. It decides for
              itself whether this is the moment (feedbackNudgeModel), and never
              on the plugin-window path or before the profile exists. */}
          {primaryWindow && hasProfile && <FeedbackNudge />}
          {/* A licence airdropped or credits granted from the Console reach the
              recipient through nothing at all: their app has to look. This is
              what looks, and it lives here rather than in the wallet because
              the wallet is the one window most people never open. */}
          {primaryWindow && hasProfile && <GiftHost />}
          {/* The notes of the running version, once per version after an
              update. Waits for the splash: a modal raised under it is a modal
              nobody saw, recorded as seen all the same. */}
          {primaryWindow && hasProfile && splashGone && <WhatsNewHost />}
          {/* Doc 204 §11: a vault that ingested a git repo whole is offered its
              sort once per session, never over another modal. */}
          {primaryWindow && hasProfile && splashGone && <Suspense fallback={null}><RepoMixNoticeHost /></Suspense>}
          {/* Doc 204 §12: a sort's deletions run in the background; this card shows them and pauses them. */}
          {primaryWindow && hasProfile && splashGone && <Suspense fallback={null}><RepoReclassifyProgressHost /></Suspense>}
          {/* « Free the graphics card? » before a cut-out by object name (doc 189 §3).
              Renders nothing until main asks. */}
          {primaryWindow && hasProfile && (
            <ErrorBoundary fallbackLabel="Phrase matte" surface="phrase-matte-room">
              <Suspense fallback={null}>
                <PhraseMatteRoomHost />
              </Suspense>
            </ErrorBoundary>
          )}
          {/* An agent call into a closed cartridge opens it here, as the dock would (doc 149). */}
          {primaryWindow && <CartridgeAgentOpener />}
          {/* The early-tester licence offer: once, after the notes of an
              update are closed (licenseOfferModel). */}
          {primaryWindow && hasProfile && splashGone && <LicenseOfferHost />}
          {/* The gesture channel's camera loop (doc 106). Reads its own
              switch from disk; renders nothing until a human turns it on. */}
          {primaryWindow && hasProfile && (
            <ErrorBoundary fallbackLabel="Gestures" surface="gesture-engine">
              <Suspense fallback={null}>
                <GestureEngineHost />
              </Suspense>
            </ErrorBoundary>
          )}
          {/* The wake word's listener (doc 165). Reads its own switch from main;
              holds no microphone until a human turns it on in Settings › Voice. */}
          {primaryWindow && hasProfile && (
            <ErrorBoundary fallbackLabel="Wake word" surface="wake-word">
              <Suspense fallback={null}>
                <WakeHost />
              </Suspense>
            </ErrorBoundary>
          )}
          {/* The cheat-sheet, the pointer and the pad — read-only views of the
              engine, apart from it so a crash here never takes the camera
              loop with it (doc 106 §11-13, §29). */}
          {primaryWindow && hasProfile && (
            <ErrorBoundary fallbackLabel="Gestures" surface="gesture-views">
              <Suspense fallback={null}>
                <GestureHud />
                <GestureCursor />
                <GesturePad />
                <GestureQuickButton />
                <GestureHandOverlay />
              </Suspense>
            </ErrorBoundary>
          )}
        </div>
      )}

      {/* Boot splash overlay — fades out once ready, then unmounts on transition end. */}
      {!splashGone && (
        <div
          className={`boot-splash-overlay${ready ? ' fade-out' : ''}`}
          onTransitionEnd={(e) => {
            if (ready && e.propertyName === 'opacity' && e.target === e.currentTarget) {
              setSplashGone(true);
            }
          }}
        >
          <BootSplash />
        </div>
      )}
    </div>
  );
}

/**
 * The bottom-right corner where the shell's transient toasts stack. Placement
 * lives here so each toast is an ordinary block, the same split as
 * ShellCardStack: a toast that knows its own corner is a toast that lands on
 * its neighbour. Steps over the rail when it is docked bottom or right.
 */
function CornerToastColumn({ children }: { children: ReactNode }) {
  const { side } = useNavSide();
  const inset = cornerRailInsets(side);
  return (
    <div style={{
      position: 'absolute', bottom: inset.bottom, right: inset.right, zIndex: 99999,
      display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10,
      // The column spans its widest toast and lets clicks through; a toast
      // that carries a control turns its own pointer events back on.
      pointerEvents: 'none',
    }}>
      {children}
    </div>
  );
}

function FallbackToast() {
  const { t } = useI18n();
  const [toast, setToast] = useState<{ provider: string; fallbackTo: string; reason: string } | null>(null);

  useEffect(() => {
    if (!window.mnemo?.network?.onEvent) return;

    const unsub = window.mnemo.network.onEvent((event: { type?: string; provider?: string; fallbackTo?: string; reason?: string }) => {
      if (event?.type === 'IRINA_FALLBACK') {
        setToast({
          provider: event.provider || 'Primary',
          fallbackTo: event.fallbackTo || 'Fallback',
          reason: event.reason || 'Network error',
        });
        
        // Auto-dismiss after 5 seconds
        setTimeout(() => setToast(null), 5000);
      }
    });

    return () => {
      unsub();
    };
  }, []);

  if (!toast) return null;

  return (
    <div style={{
      background: 'rgba(20, 10, 10, 0.95)',
      border: '1px solid rgba(255, 80, 80, 0.3)',
      boxShadow: '0 8px 32px rgba(255, 50, 50, 0.15), 0 0 0 1px rgba(255, 80, 80, 0.1)',
      borderRadius: '8px',
      padding: '16px',
      minWidth: '280px',
      pointerEvents: 'none',
      animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
    }}>
      <style>{`
        @keyframes slideInRight {
          from { opacity: 0; transform: translateX(20px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
        <span style={{ fontSize: '14px', color: 'rgba(255, 100, 100, 0.9)' }}>⚠</span>
        <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)', letterSpacing: '0.03em' }}>
          {t('irina.fallback.title')}
        </span>
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
        {toast.provider} ➝ <strong style={{ color: 'rgba(255, 200, 100, 0.9)' }}>{toast.fallbackTo}</strong>
      </div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px', fontStyle: 'italic' }}>
        {toast.reason}
      </div>
    </div>
  );
}

/** The boot migration off a retired engine retries an unknown status this often, this many times. */
const RETIRED_MIGRATION_RETRY_MS = 20_000;
const RETIRED_MIGRATION_TRIES = 4;

/**
 * Neural TTS fell back to the system voice — surface WHY instead of the old
 * silent fallback (the read-aloud "stuck on the system voice, no error" report).
 * Listens for the renderer TTS_FALLBACK_EVENT and maps the raw reason to a
 * friendly, translated line. Auto-dismisses; a newer fallback replaces it.
 */
function TtsFallbackToast() {
  const { t } = useI18n();
  const [toast, setToast] = useState<{ engine: string; reason: string } | null>(null);

  useEffect(() => {
    const onFallback = (e: Event) => {
      const detail = (e as CustomEvent<{ engine?: string; reason?: string }>).detail;
      setToast({ engine: detail?.engine || 'neural', reason: detail?.reason || 'error' });
    };
    window.addEventListener(TTS_FALLBACK_EVENT, onFallback);
    // The chosen voice, mirrored once at boot so an install that never
    // reopened Settings › Voice still tells main what it picked (doc 123).
    // Only from a store that holds a choice: an empty one would erase it.
    mirrorStoredVoicePrefs();
    // A choice of a retired engine (XTTS, doc 31 §13.6) moves to an installed
    // cloning engine. After the listener: with none installed, it toasts here.
    // An unknown status (main not up yet) is retried, never read as "none".
    let retry: ReturnType<typeof setTimeout> | null = null;
    let tries = 0;
    const migrate = () => {
      runRetiredEngineMigration()
        .then((r) => { if (r === 'waiting' && ++tries < RETIRED_MIGRATION_TRIES) retry = setTimeout(migrate, RETIRED_MIGRATION_RETRY_MS); })
        .catch((err: unknown) => console.warn('[tts] retired engine migration failed:', err));
    };
    migrate();
    return () => {
      window.removeEventListener(TTS_FALLBACK_EVENT, onFallback);
      if (retry) clearTimeout(retry);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(id);
  }, [toast]);

  if (!toast) return null;

  // Map the known main-process reason to a human line; unknown errors show raw.
  // ENGINE_NOT_INSTALLED carries the engine after a colon: a chosen voice can
  // outlive its install (a refused setup removes the engine, not the choice),
  // and "the system voice is speaking" needs to say WHICH engine is missing.
  const notInstalled = toast.reason.startsWith('ENGINE_NOT_INSTALLED:')
    ? toast.reason.slice('ENGINE_NOT_INSTALLED:'.length)
    : null;
  // A retired engine (doc 31 §13.6): Piper reads, not the system voice, and
  // the line says where the cloning engines are.
  const retired = toast.reason.startsWith('ENGINE_RETIRED:');
  // A voice being downloaded again (a file the engine cannot read, replaced
  // on its own): nothing is broken and nothing is asked of the person, so the
  // card says what is happening and how far it is, not « unavailable ».
  const card = ttsFallbackCard(toast.reason);
  // The plain look (no italics, body size) of a line that is a sentence for
  // the person, where a raw engine error is set small and in italics.
  const calm = retired || card?.calm === true;
  const reasonText = toast.reason === 'LICENSE_REQUIRED'
    ? t('tts.fallback.licenseRequired')
    : card?.reasonKey
      ? t(card.reasonKey).replace('{pct}', String(card.pct ?? 0))
    : retired
      ? t('tts.fallback.retired')
      : notInstalled
        ? (t('tts.fallback.notInstalled') || 'The chosen voice is not installed.').replace('{engine}', notInstalled)
        : toast.reason;

  return (
    <div style={{
      background: 'var(--bg-panel)', border: '1px solid rgba(255, 180, 80, 0.28)',
      boxShadow: '0 8px 32px rgba(0, 0, 0, 0.35)', borderRadius: '8px',
      padding: '14px 16px', minWidth: '280px', maxWidth: '340px',
      animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
    }}>
      <style>{`@keyframes slideInRight { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: translateX(0); } }`}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
        <span style={{ fontSize: '14px', color: 'rgba(255, 190, 90, 0.95)' }}>🔈</span>
        <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)', letterSpacing: '0.03em' }}>
          {t(card?.titleKey ?? 'tts.fallback.title')}
        </span>
      </div>
      {!retired && (card?.showToSystem ?? true) && (
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
          {t('tts.fallback.toSystem')}
        </div>
      )}
      <div data-testid="tts-fallback-reason" style={{ fontSize: calm ? '11px' : '10px', color: calm ? 'var(--text-secondary)' : 'var(--text-muted)', marginTop: calm ? 0 : '4px', fontStyle: calm ? 'normal' : 'italic', wordBreak: 'break-word' }}>
        {reasonText}
      </div>
      {/* A missing engine names where it installs: the person read « not
          installed » and found no install anywhere (field report, 02/11). */}
      {notInstalled && (
        <button
          type="button"
          data-testid="tts-fallback-install"
          onClick={() => { openSettingsAt({ page: 'voice', tab: 'speak' }); setToast(null); }}
          style={{
            pointerEvents: 'auto', marginTop: '10px', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer',
            fontSize: '11px', fontWeight: 600, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
          }}
        >
          {t('tts.fallback.install')}
        </button>
      )}
    </div>
  );
}
