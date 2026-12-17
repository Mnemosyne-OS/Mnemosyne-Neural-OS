// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * IconPicker — a click-to-choose glyph picker for the creator form, classified by
 * category with filter chips so it covers the range of app styles the store will
 * host (AI, dev, data, knowledge, science, media, audio, nature, mystic, web3,
 * social, utility) plus Mnemosyne's geometric set.
 *
 * The whole store renders cartridge icons as text glyphs (not images), so this is
 * a glyph library. Custom-image upload is deferred to when the store serves assets.
 *
 * @module widgets/mnemohub/IconPicker
 */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { OPAQUE_PANEL_BG } from '../widgetShellStyles';

interface Category {
  id: string;
  labelKey: string;
  icons: string[];
}

/** Icons grouped by app style. Each list is internally unique; cross-category
 *  repeats are de-duplicated for the "All" view. */
const CATEGORIES: Category[] = [
  { id: 'geometric', labelKey: 'hub.icons.geometric', icons: ['⬡', '⏣', '⬗', '⧉', '⌥', '◇', '◈', '❖', '✦', '∞', '⟡', '⌬', '◉', '▣', '✶', '⬢', '◆', '◐', '◑', '⬣', '⬟', '✷', '✸', '✹', '❂', '⊛', '⊚', '⊙', '⟐', '⎔', '✺', '⁂', '♾️'] },
  { id: 'ai', labelKey: 'hub.icons.ai', icons: ['🤖', '🦾', '🧠', '🧬', '👁️', '✨', '🛸', '⚡', '🪄', '🔆', '🕸️', '🦿', '💫', '🛰️'] },
  { id: 'dev', labelKey: 'hub.icons.dev', icons: ['💻', '🖥️', '⌨️', '🖱️', '💾', '🗄️', '🔌', '🐛', '🔧', '🛠️', '🔩', '⚙️', '🧰', '📟', '🪛', '⛏️'] },
  { id: 'data', labelKey: 'hub.icons.data', icons: ['📊', '📈', '📉', '🗃️', '🧮', '🗂️', '📁', '📋', '🧾', '📌', '🔢', '🧊', '🗳️'] },
  { id: 'knowledge', labelKey: 'hub.icons.knowledge', icons: ['📚', '📖', '📝', '🗒️', '🔖', '🗞️', '📰', '💡', '🔍', '🪶', '📜', '🗳️', '🧩'] },
  { id: 'science', labelKey: 'hub.icons.science', icons: ['🧪', '🔬', '🔭', '🪐', '🌌', '⚛️', '🧫', '🦠', '🌡️', '🧲', '⏳', '⌛', '🩺'] },
  { id: 'media', labelKey: 'hub.icons.media', icons: ['🎨', '🖌️', '🖼️', '🎬', '📷', '📸', '📺', '🎞️', '🖍️', '✏️', '🎭', '📹'] },
  { id: 'audio', labelKey: 'hub.icons.audio', icons: ['🎧', '♬', '🎵', '🎼', '🎹', '🎙️', '🔊', '🥁', '🎸', '🎺', '🎷', '📻'] },
  { id: 'nature', labelKey: 'hub.icons.nature', icons: ['🌱', '🌿', '🍃', '🌳', '🌊', '🔥', '❄️', '☀️', '🌙', '⭐', '🌈', '🪴', '🌸', '🌍', '🪨', '⛰️'] },
  { id: 'mystic', labelKey: 'hub.icons.mystic', icons: ['🔮', '🜂', '🝰', '☯️', '⚖️', '🏛️', '💎', '🪪', '🗝️', '🔐', '🛡️', '🧿', '⚜️', '🪬', '🕯️', '🃏'] },
  { id: 'web3', labelKey: 'hub.icons.web3', icons: ['🪙', '💰', '💳', '🏦', '⛓️', '🔗', '🏧', '📈'] },
  { id: 'social', labelKey: 'hub.icons.social', icons: ['💬', '🗨️', '📣', '🔔', '👥', '🤝', '💌', '📨', '📡', '🌐'] },
  { id: 'utility', labelKey: 'hub.icons.utility', icons: ['🧭', '🗺️', '⏱️', '⏰', '📐', '📏', '🔦', '🔋', '🔑', '📦', '🎯', '🚀', '🎲', '🧹'] },
];

interface Props {
  value: string;
  onChange: (icon: string) => void;
}

export function IconPicker({ value, onChange }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState('all');
  const ref = useRef<HTMLDivElement | null>(null);

  const allIcons = useMemo(() => Array.from(new Set(CATEGORIES.flatMap(c => c.icons))), []);
  const shown = cat === 'all' ? allIcons : (CATEGORIES.find(c => c.id === cat)?.icons ?? allIcons);

  useDismissOnOutside(open, () => setOpen(false), [ref]);

  const chipStyle = (active: boolean): CSSProperties => ({
    fontSize: '0.68rem', padding: '3px 9px', borderRadius: '999px', cursor: 'pointer', outline: 'none',
    whiteSpace: 'nowrap', border: '1px solid ' + (active ? 'var(--active-border)' : 'transparent'),
    background: active ? 'var(--active-bg)' : 'transparent',
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
  });

  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={{
          width: '100%', boxSizing: 'border-box', background: 'var(--bg-input)',
          border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '7px 12px',
          color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}
      >
        <span style={{ fontSize: '1.15rem', lineHeight: 1 }}>{value}</span>
        <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>▾</span>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 10,
            // Raised ground: --bg-panel is a 4 % wash inside a Glass window.
            background: OPAQUE_PANEL_BG, border: '1px solid var(--border-subtle)', borderRadius: '8px',
            padding: '8px', boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)', width: '320px',
          }}
        >
          {/* Category filter chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px', maxHeight: '64px', overflowY: 'auto' }}>
            <button type="button" onClick={() => setCat('all')} style={chipStyle(cat === 'all')}>{t('hub.icons.all')}</button>
            {CATEGORIES.map(c => (
              <button key={c.id} type="button" onClick={() => setCat(c.id)} style={chipStyle(cat === c.id)}>{t(c.labelKey)}</button>
            ))}
          </div>

          {/* Icon grid */}
          <div role="listbox" style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '4px', maxHeight: '180px', overflowY: 'auto' }}>
            {shown.map(ic => (
              <button
                key={ic}
                type="button"
                onClick={() => { onChange(ic); setOpen(false); }}
                style={{
                  background: ic === value ? 'var(--active-bg)' : 'transparent',
                  border: '1px solid ' + (ic === value ? 'var(--active-border)' : 'transparent'),
                  borderRadius: '6px', padding: '6px 0', fontSize: '1.1rem', cursor: 'pointer', outline: 'none',
                }}
              >
                {ic}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
