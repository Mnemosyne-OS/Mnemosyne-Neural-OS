// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Hero formula overlay — bottom-left watermark that showcases the active
 * topology's equation. It cross-fades when the topology changes and brightens
 * (revealing the description) on hover.
 */
import { useState, useEffect } from 'react';
import { MathFormula } from './MathInsight';
import { getTopologyInsight } from './neuralTopologyInsight';

interface FormulaHeroProps {
  topology: string;
  isDark: boolean;
  t: (key: string) => string;
}

export function FormulaHero({ topology, isDark, t }: FormulaHeroProps) {
  const [hover, setHover] = useState(false);
  const [visible, setVisible] = useState(true);

  // Cross-fade whenever the topology (model) changes.
  useEffect(() => {
    setVisible(false);
    const id = setTimeout(() => setVisible(true), 40);
    return () => clearTimeout(id);
  }, [topology]);

  const { title, formula, desc } = getTopologyInsight(topology, t);
  const accent = isDark ? '0, 229, 255' : '0, 100, 210';
  const formulaColor = hover
    ? (isDark ? 'rgba(205, 232, 255, 0.95)' : 'rgba(18, 38, 78, 0.92)')
    : (isDark ? 'rgba(190, 225, 255, 0.16)' : 'rgba(40, 70, 120, 0.26)');

  return (
    <div
      data-testid="formula-hero"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        position: 'absolute',
        left: 26,
        bottom: 24,
        maxWidth: 440,
        pointerEvents: 'auto',
        userSelect: 'none',
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(8px)',
        transition: 'opacity 450ms ease, transform 450ms ease',
      }}
    >
      <div
        style={{
          fontFamily: 'monospace',
          fontSize: 11,
          letterSpacing: '0.22em',
          color: `rgba(${accent}, ${hover ? 0.95 : 0.5})`,
          transition: 'color 400ms ease',
        }}
      >
        {title}
      </div>

      <div
        style={{
          marginTop: 10,
          fontSize: 23,
          lineHeight: 1.5,
          color: formulaColor,
          textShadow: hover ? `0 0 22px rgba(${accent}, 0.45)` : 'none',
          transition: 'color 450ms ease, text-shadow 450ms ease',
        }}
      >
        <MathFormula tex={formula} displayMode />
      </div>

      <div
        style={{
          marginTop: 12,
          maxWidth: 400,
          fontFamily: 'monospace',
          fontSize: 11,
          lineHeight: 1.55,
          color: isDark ? 'rgba(203, 213, 225, 0.9)' : 'rgba(51, 65, 85, 0.92)',
          opacity: hover ? 1 : 0,
          transform: hover ? 'translateY(0)' : 'translateY(4px)',
          transition: 'opacity 350ms ease, transform 350ms ease',
          pointerEvents: 'none',
        }}
      >
        {desc}
      </div>
    </div>
  );
}
