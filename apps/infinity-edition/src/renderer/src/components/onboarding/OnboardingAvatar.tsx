// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OnboardingAvatar — the stage of the full-screen onboarding (doc 192 §2-§3,
 * §16): the particle brain filling the screen beside the steps.
 *
 * - The stage is the brain on every step (Tony, 30/10): no face is worn during
 *   the installation. The faces come at the very end, the finale.
 * - The arrival (doc 192 §3): the brain turns on its own axis like a gyro whose
 *   speed falls off, then keeps a gentle turn (brainSpin). Not at all under
 *   prefers-reduced-motion. The steps stay clickable meanwhile.
 * - Electric arcs leave its rim for the pointer moving over the stage (BrainArcs).
 * - The finale (the last step, `finale`): the families of faces appear on a ring
 *   around the brain, an arc striking each one; a click picks it into the
 *   avatar book (useAiFace). The face picked shows in the middle and the
 *   brain dims behind it (Tony, 30/10: « les avatars switch pas »): drawn
 *   flat like its tile (FaceThumb) at once, then its real 3D scene fades in
 *   over it. That scene is a SECOND one layered on the brain, never the
 *   brain's own rebuilt: every earlier attempt replaced the only scene, and
 *   that swap flashed white (doc 192 §15). It is born hidden, and journals
 *   its first frames (`probe`) so a flash left can be located.
 * - The memory step (`injecting`): a page cut into passages that fly into the brain.
 * - Bringing back an older install sits under the brain on the first screen only.
 *
 * @module components/onboarding/OnboardingAvatar
 */
import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useI18n } from '../../i18n/useI18n';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { useAiFace } from '../../theme/useAiFace';
import { getBrainBackdropStatus, subscribeBrainBackdropStatus } from '../canvas/brain/brainBackdropStatus';
import { ARRIVAL_SPIN } from '../canvas/brain/brainSpin';
import BackupRestore, { ReinjectOverlay } from './BackupRestore';
import BrainArcs, { type ArcStrikes } from './BrainArcs';
import AvatarFaceTile from './AvatarFaceTile';
import { FaceThumbById } from '../widgets/avatarStudio/FaceThumb';
import { isPortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { usePortraitMap } from '../canvas/brain/usePortraitMap';
import { isRobotId } from '@mnemosyne_os/avatar/robotRecipes';
import { useCustomFaceFigure } from '../../theme/useCustomFaces';
import type { AiFaceConfig } from '../../theme/useAiFace';
import ChunkInjection from './ChunkInjection';
import type { BrandName } from './BrandMark';
import { ringLayout } from './avatarFamilies';

const BrainBackdrop = lazyWithRetry(() => import('../canvas/brain/BrainBackdrop'), { name: 'BrainBackdrop' });

/** Past this, the scene arrives even if the backdrop never says it runs (no WebGL, a slow GPU). */
const ARRIVAL_WAIT_MS = 3_000;
/** The finale: the first face appears after this, then one every STAGGER. */
const FINALE_BASE_MS = 350;
const FINALE_STAGGER_MS = 80;
/** One arc to each face as it appears: stable, or the arcs' effect restarts every render. */
const FINALE_STRIKES: ArcStrikes = { selector: '[data-onb-face]', baseMs: FINALE_BASE_MS, staggerMs: FINALE_STAGGER_MS };
/** The face picked, in the middle of the ring: the tile's proportions, inside the family names. */
const PREVIEW_W = 200;
const PREVIEW_H = 289;

/** The scene fades in once it runs; the gyro itself is the brain turning inside the scene. */
const STAGE_CSS = `
@keyframes mnemo-onb-in { from { opacity: 0; } to { opacity: 1; } }
.mnemo-onb-arrive { animation: mnemo-onb-in 0.8s ease-out both; }
@keyframes mnemo-onb-face-in {
  from { opacity: 0; transform: translate(-50%, -50%) scale(0.3); }
  to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}
.mnemo-onb-face { position: absolute; transform: translate(-50%, -50%); animation: mnemo-onb-face-in 0.45s cubic-bezier(0.16, 1, 0.3, 1) both; }
.mnemo-onb-preview { animation: mnemo-onb-in 0.5s ease-out both; }
@keyframes mnemo-onb-face3d { 0%, 55% { opacity: 0; } 100% { opacity: 1; } }
.mnemo-onb-face3d { animation: mnemo-onb-face3d 1.3s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  .mnemo-onb-arrive, .mnemo-onb-face, .mnemo-onb-preview { animation: none; }
}
`;

/**
 * The face picked as its own scene, over the brain: a portrait from its map,
 * a robot from its recipe. Keyed by the face, so each pick is a new scene that
 * starts formed (no gathering) and secondary (the brain keeps the shared
 * status). Nothing until its points are loaded: the flat preview holds.
 */
function FaceScene({ face }: { face: AiFaceConfig }) {
  const shape = isPortraitShape(face.face) ? face.face : null;
  const map = usePortraitMap(shape);
  const robot = useCustomFaceFigure(isRobotId(face.face) ? face.face : 'none');
  const life = { expressions: face.expressions, gaze: face.gaze, voice: face.voice, arcs: face.arcs };
  const trueColor = face.colors === 'photo';
  const probe = `onboarding-face ${face.face}`;
  if (isRobotId(face.face)) {
    if (!robot.figure) return null;
    return <BrainBackdrop offPlane formed secondary intensity={0} shape="woman" portrait={robot.figure} trueColor={trueColor} life={life} probe={probe} />;
  }
  if (!shape || map !== 'ready') return null;
  return <BrainBackdrop offPlane formed secondary intensity={0} shape={shape} trueColor={trueColor} life={life} probe={probe} />;
}

interface Props {
  /** The first screen: bringing back an older install, under the brain. */
  showRestore?: boolean;
  /** The last step: the faces appear around the brain to be picked. */
  finale?: boolean;
  /** The memory step: a page cut into passages that fly into the brain. */
  injecting?: boolean;
  /** The notes apps ticked on « Ton usage »: their notes are the first documents scanned. */
  notesSources?: readonly BrandName[];
}

export default function OnboardingAvatar({ showRestore = false, finale = false, injecting = false, notesSources = [] }: Props) {
  const { t } = useI18n();
  const [face, setFace] = useAiFace();

  // The spin starts when the particles are drawn: started at mount, it turned
  // an empty dark frame for the second the scene takes to build.
  const status = useSyncExternalStore(subscribeBrainBackdropStatus, getBrainBackdropStatus);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), ARRIVAL_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const arrived = status.state === 'running' || waited;
  // A backup being read back: the memory flows into the brain until main relaunches.
  const [restoring, setRestoring] = useState(false);
  const [reducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const ring = useMemo(() => ringLayout(), []);
  const nameOf = (id: string) => t(`profile.face.${id}` as Parameters<typeof t>[0]);
  const photo = face.colors === 'photo';
  const previewing = finale && face.face !== 'none';

  return (
    <section
      data-testid="onboarding-avatar"
      style={{
        position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}
    >
      <style>{STAGE_CSS}</style>
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <div
          className={arrived ? 'mnemo-onb-arrive' : undefined}
          style={{
            position: 'absolute', inset: 0, opacity: arrived ? undefined : 0,
            // Dimmed by a filter, not the opacity: the arrival animation holds the opacity once it ran.
            filter: previewing ? 'brightness(0.22)' : 'none', transition: 'filter 500ms ease-out',
            // The scene paints its own night ground: faded at the edges, its frame never shows as it turns.
            maskImage: 'radial-gradient(ellipse 62% 58% at 50% 48%, #000 58%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 62% 58% at 50% 48%, #000 58%, transparent 100%)',
          }}
        >
          {/* A scene that fails to load leaves its frame, never the onboarding.
              intensity 0: the effects' light (lit regions, flashes, comets) stays off here. */}
          <ErrorBoundary fallbackLabel="Onboarding brain" surface="onboarding:avatar-face">
            <Suspense fallback={null}>
              <BrainBackdrop offPlane shape="brain" intensity={0} spin={reducedMotion ? undefined : ARRIVAL_SPIN} />
            </Suspense>
          </ErrorBoundary>
        </div>

        {previewing && (
          <div
            key={`${face.face}-${photo}`}
            data-testid="onboarding-face-preview"
            className="mnemo-onb-preview"
            style={{ position: 'absolute', left: '50%', top: '48%', transform: 'translate(-50%, -50%)', zIndex: 6, pointerEvents: 'none' }}
          >
            <FaceThumbById face={face.face} photoColors={photo} w={PREVIEW_W} h={PREVIEW_H} />
          </div>
        )}
        {previewing && !reducedMotion && (
          <div
            key={`3d-${face.face}-${photo}`}
            data-testid="onboarding-face-scene"
            className="mnemo-onb-face3d"
            style={{
              position: 'absolute', left: '28%', right: '28%', top: '16%', bottom: '20%', zIndex: 6, pointerEvents: 'none',
              maskImage: 'radial-gradient(ellipse 50% 50% at 50% 50%, #000 62%, transparent 100%)',
              WebkitMaskImage: 'radial-gradient(ellipse 50% 50% at 50% 50%, #000 62%, transparent 100%)',
            }}
          >
            <ErrorBoundary fallbackLabel="Onboarding face" surface="onboarding:avatar-face-3d">
              <Suspense fallback={null}>
                <FaceScene face={face} />
              </Suspense>
            </ErrorBoundary>
          </div>
        )}

        {finale && (
          <div role="radiogroup" aria-label={t('onboarding.finale.ringLabel')} style={{ position: 'absolute', inset: 0, zIndex: 7 }}>
            {ring.labels.map(l => (
              <div
                key={l.family}
                className="mnemo-onb-face"
                style={{
                  left: `${l.x}%`, top: `${l.y}%`, pointerEvents: 'none', whiteSpace: 'nowrap',
                  fontSize: 10, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase',
                  color: 'var(--text-secondary)', textShadow: '0 0 8px var(--bg-void)', animationDelay: `${FINALE_BASE_MS}ms`,
                }}
              >
                {t(`onboarding.finale.family.${l.family}` as Parameters<typeof t>[0])}
              </div>
            ))}
            {ring.faces.map(f => (
              <AvatarFaceTile
                key={f.id}
                id={f.id}
                label={nameOf(f.id)}
                on={face.face === f.id}
                photo={photo}
                onPick={id => setFace({ face: (face.face === id ? 'none' : id) as typeof face.face })}
                className="mnemo-onb-face"
                style={{ left: `${f.x}%`, top: `${f.y}%`, animationDelay: `${FINALE_BASE_MS + f.order * FINALE_STAGGER_MS}ms` }}
              />
            ))}
          </div>
        )}
        {injecting && <ChunkInjection sources={notesSources} />}
        <BrainArcs strikes={finale ? FINALE_STRIKES : undefined} />
      </div>

      {restoring && <ReinjectOverlay label={t('onboarding.avatar.reinjecting')} />}
      {showRestore && (
        <div style={{ position: 'relative', zIndex: 7, display: 'flex', justifyContent: 'center', padding: '0 20px 18px' }}>
          <BackupRestore onRestoring={setRestoring} />
        </div>
      )}
    </section>
  );
}
