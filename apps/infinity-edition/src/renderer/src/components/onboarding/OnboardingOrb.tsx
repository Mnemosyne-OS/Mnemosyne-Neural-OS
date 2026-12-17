// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect } from 'react';
import { paintedThemeBase, type ThemeBase } from '../../theme/useTheme';

/**
 * OnboardingOrb — Pure CSS pulsing orb (replaces Three.js version).
 * Absolutely positioned behind all onboarding content.
 * pointer-events: none so clicks pass through.
 *
 * Previously used @react-three/fiber + three (23 Mo) for a simple wireframe sphere.
 * This CSS version achieves the same organic pulsing effect at 0 bytes of deps.
 */

function getTheme(): ThemeBase {
  return paintedThemeBase();
}

export default function OnboardingOrb() {
  const [theme, setTheme] = useState<ThemeBase>(getTheme);

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(getTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const orbColor = theme === 'light' ? 'rgba(28, 28, 46, 0.12)' : 'rgba(245, 240, 232, 0.06)';
  const glowColor = theme === 'light' ? 'rgba(28, 28, 46, 0.05)' : 'rgba(200, 180, 255, 0.04)';

  return (
    <div style={{
      position: 'absolute', inset: 0,
      pointerEvents: 'none',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      overflow: 'hidden',
    }}>
      {/* Outer glow ring */}
      <div style={{
        position: 'absolute',
        width: '340px', height: '340px',
        borderRadius: '50%',
        border: `1px solid ${orbColor}`,
        boxShadow: `0 0 60px 20px ${glowColor}`,
        animation: 'orbPulse 4s ease-in-out infinite',
      }} />
      {/* Middle ring */}
      <div style={{
        position: 'absolute',
        width: '260px', height: '260px',
        borderRadius: '50%',
        border: `1px solid ${orbColor}`,
        animation: 'orbPulse 4s ease-in-out infinite 0.5s',
      }} />
      {/* Inner ring */}
      <div style={{
        position: 'absolute',
        width: '180px', height: '180px',
        borderRadius: '50%',
        border: `1px solid ${orbColor}`,
        animation: 'orbPulse 4s ease-in-out infinite 1s',
      }} />
      {/* Core dot */}
      <div style={{
        width: '6px', height: '6px',
        borderRadius: '50%',
        background: orbColor,
        animation: 'orbPulse 4s ease-in-out infinite 1.5s',
      }} />
      <style>{`
        @keyframes orbPulse {
          0%, 100% { transform: scale(1); opacity: 0.6; }
          50% { transform: scale(1.06); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
