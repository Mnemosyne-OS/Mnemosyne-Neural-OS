// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralDrawer — the ONE panel of the Neural Map's settings.
 *
 * It slides in from the right edge over the graph and stacks every section as
 * a fold (several can be open at once, and which ones is remembered). It
 * replaces the icon rail whose every icon opened its own popover anchored to
 * the icon: seven small windows that had to be closed one by one, each hiding
 * the graph behind a different rectangle — "les panneaux right sont pas
 * pratiques". One drawer, one edge, one gesture to open and to close.
 *
 * It is an overlay, not a splitter: the graph keeps its full width and the
 * WebGL renderer is never resized by opening the settings.
 */
import type { ComponentType, ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { ThemePalette } from './canvasGraphTypes';
import { DRAWER_WIDTH, type DrawerSectionKey } from './neuralDrawerState';

export interface DrawerSection {
  key: DrawerSectionKey;
  title: string;
  Icon: ComponentType<{ size?: number | string }>;
  body: ReactNode;
}

interface NeuralDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  sections: DrawerSection[];
  openSections: ReadonlySet<DrawerSectionKey>;
  onToggleSection: (key: DrawerSectionKey) => void;
  isDark: boolean;
  TC: ThemePalette;
  /** Rendered above the folds, always visible when the drawer is — the view switch lives here. */
  header?: ReactNode;
}

export function NeuralDrawer({
  open, onClose, title, closeLabel, sections, openSections, onToggleSection, isDark, TC, header,
}: NeuralDrawerProps) {
  const accent = isDark ? '#00e5ff' : '#0064D2';

  return (
    <aside
      aria-label={title}
      aria-hidden={!open}
      data-testid="neural-drawer"
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        width: DRAWER_WIDTH,
        display: 'flex',
        flexDirection: 'column',
        background: TC.ctrlBg,
        borderLeft: `1px solid ${TC.ctrlBorder}`,
        backdropFilter: 'blur(14px)',
        boxShadow: open ? (isDark ? '-12px 0 40px rgba(0,0,0,0.45)' : '-12px 0 40px rgba(0,0,0,0.12)') : 'none',
        transform: open ? 'translateX(0)' : `translateX(${DRAWER_WIDTH + 8}px)`,
        // The panel stays in the tree so it can slide; when closed it must not
        // take clicks meant for the graph beneath, nor keep focusable rows.
        visibility: open ? 'visible' : 'hidden',
        pointerEvents: open ? 'auto' : 'none',
        transition: open
          ? 'transform 260ms cubic-bezier(0.16,1,0.3,1), box-shadow 260ms'
          : 'transform 220ms cubic-bezier(0.4,0,1,1), box-shadow 220ms, visibility 0s linear 220ms',
        zIndex: 7,
      }}
    >
      {/* Header */}
      <div
        style={{
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          height: 40,
          padding: '0 8px 0 14px',
          borderBottom: `1px solid ${TC.ctrlBorder}`,
        }}
      >
        <span style={{ flex: 1, fontSize: 10, fontFamily: 'monospace', letterSpacing: '0.14em', color: TC.legendTitle }}>
          {title}
        </span>
        <button
          type="button"
          onClick={onClose}
          title={closeLabel}
          aria-label={closeLabel}
          style={{
            width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: 'none', borderRadius: 6, cursor: 'pointer', color: TC.ctrlText,
          }}
        >
          <X size={15} />
        </button>
      </div>

      {header && (
        <div style={{ flexShrink: 0, padding: '12px 14px 10px', borderBottom: `1px solid ${TC.ctrlBorder}` }}>
          {header}
        </div>
      )}

      {/* Folds */}
      <div style={{ flex: 1, overflowY: 'auto', scrollbarWidth: 'thin', padding: '4px 0 12px' }}>
        {sections.map(({ key, title: sectionTitle, Icon, body }) => {
          const unfolded = openSections.has(key);
          const bodyId = `neural-drawer-${key}`;
          return (
            <section key={key} style={{ borderBottom: `1px solid ${TC.ctrlBorder}` }}>
              <button
                type="button"
                onClick={() => onToggleSection(key)}
                aria-expanded={unfolded}
                aria-controls={bodyId}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '9px 12px 9px 14px',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: unfolded ? accent : TC.ctrlText,
                  textAlign: 'left',
                  transition: 'color 150ms ease',
                }}
              >
                <Icon size={14} />
                <span style={{ flex: 1, fontSize: 10, fontFamily: 'monospace', letterSpacing: '0.1em', color: unfolded ? TC.legendTitle : TC.ctrlText }}>
                  {sectionTitle}
                </span>
                <span style={{ display: 'inline-flex', transform: unfolded ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform 180ms ease', opacity: 0.7 }}>
                  <ChevronDown size={13} />
                </span>
              </button>
              {unfolded && (
                <div
                  id={bodyId}
                  role="group"
                  style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 14px 12px 14px' }}
                >
                  {body}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
