// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsPageHeader — the title block every settings page opens with.
 *
 * Before this existed each page hand-rolled its own: four sizes (16/18/20/22px),
 * five weights (300/500/600/650/browser default) and a mix of h1 and h2, so the
 * title jumped every time you changed page in the rail. One component, one look.
 *
 * Slots, all optional:
 *  - `eyebrow`  micro-caps kicker above the title (doc 59 §1.4)
 *  - `icon`     leading stroke icon or logo (NEVER an emoji — doc 59 §1.3)
 *  - `actions`  right-aligned controls that belong to the page (save state,
 *               a view switcher) — they stay on the header's baseline
 *  - `style`    merged onto the root, for pages that own their own spacing
 *
 * The exception is AboutPage: a centered brand card built around the ∞ orb,
 * not a settings page header.
 */
import type { CSSProperties, ReactNode } from 'react';

const eyebrowStyle: CSSProperties = {
  fontSize: '10px', fontWeight: 600, letterSpacing: '0.08em',
  textTransform: 'uppercase', color: 'var(--text-muted)',
  margin: '0 0 6px',
};

const titleStyle: CSSProperties = {
  fontSize: '16px', fontWeight: 300, color: 'var(--text-primary)', margin: 0,
};

const subtitleStyle: CSSProperties = {
  fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5,
  margin: '4px 0 0', maxWidth: '640px',
};

export function SettingsPageHeader({
  title, subtitle, eyebrow, icon, actions, style,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  eyebrow?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
      gap: '16px', ...style,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
        {icon && <span style={{ flexShrink: 0, display: 'flex', color: 'var(--text-secondary)' }}>{icon}</span>}
        <div style={{ minWidth: 0 }}>
          {eyebrow && <p style={eyebrowStyle}>{eyebrow}</p>}
          <h2 style={titleStyle}>{title}</h2>
          {subtitle && <p style={subtitleStyle}>{subtitle}</p>}
        </div>
      </div>
      {actions && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0, paddingTop: '2px' }}>
          {actions}
        </div>
      )}
    </div>
  );
}
