// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbShaderSkin — the orb skins drawn by a fragment shader: mercury (liquid
 * chrome that bristles with ferrofluid spikes on her syllables), prism (a glass
 * marble of swirling ink, a ring of light on strong syllables) and lava (neon
 * drops that merge, gather while she listens, and fly off as she speaks).
 *
 * Same contract as OrbSkin: phase, state colour, size, `still` for the
 * settings thumbnails. Her loudness is read from getTtsLevel like the SVG
 * skins, and the syllable onsets come from auraVoice, the aura's own reader.
 *
 * The canvas is wider than the orb's box so spikes, drops and glow can leave it,
 * the way the SVG skins draw with overflow visible; the body at rest keeps the
 * SVG skins' radius. All shader orbs share one WebGL context (shaderGl). Without
 * WebGL, or if a shader fails, the orb is a still disc in the state colour.
 */
import { useEffect, useRef, useState } from 'react';
import { getTtsLevel } from '../../widgets/chat/useTextToSpeech';
import type { OrbShaderSkinId } from './orbFaceConfig';
import type { OrbPhase } from './orbPhaseTime';
import { createOrbPacer } from './orbPacing';
import { createShaderMotion, shaderOrbLayout, stepShaderMotion } from './shader/shaderMotion';
import { paintShaderOrb, SHADER_MAX_PX } from './shader/shaderGl';

/**
 * An orb skin drawn by a fragment shader, with the same props as the SVG skins.
 * When a paint fails (no WebGL, a shader that does not compile, a lost context), it shows a still disc
 * in the state colour.
 */
export function OrbShaderSkin({ skin, phase, color, size, still }: {
  skin: OrbShaderSkinId; phase: OrbPhase; color: string; size: number; still: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const colorRef = useRef(color); colorRef.current = color;
  const [failed, setFailed] = useState(false);
  const { pad, zoom } = shaderOrbLayout(skin, size);
  const box = Math.round(size * pad);
  // A still thumbnail is repainted when what it shows changes; a live orb reads both through refs.
  const stillKey = still ? `${phase}|${color}` : '';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const backing = Math.max(1, Math.min(SHADER_MAX_PX, Math.round(box * dpr)));
    canvas.width = backing;
    canvas.height = backing;
    const motion = createShaderMotion(phaseRef.current, colorRef.current);
    if (still) {
      if (!paintShaderOrb(skin, canvas, motion, zoom)) setFailed(true);
      return;
    }
    let raf = 0;
    let last = performance.now();
    // Gives the frame back to a drag or a struggling board, like the SVG skins.
    const pacer = createOrbPacer();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const ph = phaseRef.current;
      stepShaderMotion(motion, ph, ph === 'speaking' ? Math.min(1, getTtsLevel() * 1.6) : 0, colorRef.current, dt);
      if (pacer.shouldPaint(now) && !paintShaderOrb(skin, canvas, motion, zoom)) {
        cancelAnimationFrame(raf);
        setFailed(true);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [skin, still, box, zoom, stillKey]);

  const offset = -(box - size) / 2;
  return (
    <div data-orb-shader={skin} aria-hidden style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {failed ? (
        // The SVG skins' sphere: r 52 in a 120 box.
        <div data-orb-fallback style={{
          position: 'absolute', inset: size * (8 / 120), borderRadius: '50%',
          background: `radial-gradient(circle at 38% 30%, rgba(255,255,255,0.3), ${color} 42%, rgba(13,10,23,0.95) 80%)`,
        }} />
      ) : (
        <canvas ref={canvasRef} style={{ position: 'absolute', left: offset, top: offset, width: box, height: box, pointerEvents: 'none' }} />
      )}
    </div>
  );
}
