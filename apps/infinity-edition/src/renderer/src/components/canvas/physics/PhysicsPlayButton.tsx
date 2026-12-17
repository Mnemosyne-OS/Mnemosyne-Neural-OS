// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhysicsPlayButton — « play with the background », next to the gesture
 * button (EXPERIMENTAL; asked by Tony 2026-10-03).
 *
 * Shown only while the physics layer is chosen. A click and a pinch held on
 * it (it carries `data-nav-item`, which the gesture engine's dock hit-test
 * reads) take the same path: togglePhysicsPlaying. Its z-index is above the
 * play surface, so it is also the way OUT, by hand or by mouse.
 *
 * 🚨 Never a dead control: when there is no scene on screen (the light mode
 * strips the layer, or it has not loaded yet) it says why under the button,
 * for the click and for the gesture alike.
 *
 * @module components/canvas/physics/PhysicsPlayButton
 */
import { useEffect, useRef, useState } from 'react';
import { Atom } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useBackground } from '../../../theme/useBackground';
import { usePerfMode } from '../../../theme/usePerfMode';
import {
  isPhysicsPlaying, subscribePhysicsPlay, togglePhysicsPlaying,
  PHYSICS_PLAY_NAV_ITEM, PHYSICS_PLAY_REFUSED_EVENT,
} from './physicsPlay';

/** How long the refusal line stays under the button. */
const REFUSED_MS = 5_000;

export default function PhysicsPlayButton({ size }: { size: number }) {
  const { t } = useI18n();
  const { layers } = useBackground();
  const { enabled: perfLite } = usePerfMode();
  const [playing, setPlaying] = useState(isPhysicsPlaying);
  const [refused, setRefused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => subscribePhysicsPlay(setPlaying), []);

  // Rule 10: listener and timer both leave with the component.
  useEffect(() => {
    const onRefused = () => {
      setRefused(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setRefused(false), REFUSED_MS);
    };
    window.addEventListener(PHYSICS_PLAY_REFUSED_EVENT, onRefused);
    return () => {
      window.removeEventListener(PHYSICS_PLAY_REFUSED_EVENT, onRefused);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!layers.has('physics')) return null;

  const label = t(playing ? 'physics.quickStop' : 'physics.play');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <button
        type="button"
        data-testid="physics-play-button"
        data-nav-item={PHYSICS_PLAY_NAV_ITEM}
        role="switch"
        aria-checked={playing}
        aria-label={label}
        title={label}
        onPointerDown={e => e.stopPropagation()}
        onClick={() => { togglePhysicsPlaying(); }}
        style={{
          width: size, height: size, borderRadius: '50%', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
          background: playing
            ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 22%, var(--bg-menu))'
            : 'var(--bg-menu)',
          border: `1px solid ${playing ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 55%, transparent)' : 'var(--border-subtle)'}`,
          boxShadow: playing
            ? 'var(--shadow-widget), 0 0 18px color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)'
            : 'var(--shadow-widget)',
          color: playing ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
          transition: 'background 150ms, box-shadow 150ms, color 150ms',
          userSelect: 'none',
        }}
      >
        <Atom size={Math.round(size * 0.5)} />
      </button>
      {refused && (
        <span
          role="status"
          data-testid="physics-play-refused"
          style={{
            fontSize: 11, padding: '4px 8px', borderRadius: 8, maxWidth: 220,
            background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
          }}
        >
          {perfLite ? t('physics.blockedByLightMode') : t('physics.notOnScreen')}
        </span>
      )}
    </div>
  );
}
