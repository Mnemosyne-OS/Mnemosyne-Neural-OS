// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { KEYBINDINGS_CHANGED_EVENT, loadKeybindings, requestVoiceAction } from '../../lib/keybindings';

/**
 * The palette's combo as a keycap reads it: `Ctrl+K` → `Ctrl K`. Unbound = null.
 * Not exported: a component module that also exports a function breaks Fast Refresh.
 */
function paletteKeyLabel(combo: string | undefined): string | null {
  if (!combo) return null;
  return combo.split('+').join(' ');
}

/**
 * The command palette, always in sight in the title bar.
 *
 * The combo alone was invisible: nobody finds Ctrl+K without being told. The
 * chip shows the person's OWN binding (Settings › Shortcuts), so a rebinding
 * shows here at once, and a click opens the palette exactly as the keys do,
 * through the canvas's action event.
 */
export default function PaletteChip({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const [combo, setCombo] = useState<string | undefined>(() => loadKeybindings()['cmd.palette']);

  useEffect(() => {
    const reload = () => setCombo(loadKeybindings()['cmd.palette']);
    window.addEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
  }, []);

  const keys = paletteKeyLabel(combo);
  const label = t('shortcuts.action.palette');

  return (
    <button
      type="button"
      data-testid="titlebar-palette"
      title={keys ? `${label} (${keys})` : label}
      aria-label={label}
      onClick={() => requestVoiceAction('cmd.palette')}
      style={{
        display: 'flex', alignItems: 'center', gap: 6, marginLeft: 10, flexShrink: 0,
        WebkitAppRegion: 'no-drag', cursor: 'pointer', borderRadius: 6, whiteSpace: 'nowrap',
        padding: compact ? '2px 6px' : '2px 8px', fontSize: 11, lineHeight: 'normal',
        border: '1px solid var(--border-subtle)', background: 'none', color: 'var(--text-muted)',
      } as React.CSSProperties}
    >
      <Search size={12} aria-hidden />
      {keys && (
        <kbd style={{ fontFamily: 'inherit', fontSize: 10.5, letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>
          {keys}
        </kbd>
      )}
    </button>
  );
}
