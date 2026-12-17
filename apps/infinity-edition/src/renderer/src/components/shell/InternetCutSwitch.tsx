// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * InternetCutSwitch — one click cuts Mnemosyne OS off the internet, one click
 * reconnects it (doc 284 §13).
 *
 * In the title bar, beside the diagnostic port, always in sight:
 *   - online: a quiet icon; its tooltip says what the click does;
 *   - cut: a lit pill « Offline »; its tooltip says what still answers (this
 *     machine, the local network) and what the cut does not reach (a process
 *     started before it);
 *   - unreadable: a quiet icon whose tooltip says the setting could not be
 *     read; a click reads it again (the internet may be cut: the person must
 *     never be left without the switch).
 *
 * Main holds the cut (`egress:setModes { cut }`, shell frames only) and
 * enforces it on every request; this button only asks. No agent and no
 * cartridge reaches the channel.
 *
 * @module components/shell/InternetCutSwitch
 */
import { useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useEgressModes } from '../../hooks/useEgressModes';

/** @param compact Icons mode (titleBarMode): the icon only, the sentence in the tooltip. */
export default function InternetCutSwitch({ compact = false }: { compact?: boolean } = {}) {
  const { t } = useI18n();
  const { reading, set, retry } = useEgressModes();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (reading.kind === 'loading') return null;

  const base: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '6px', height: '22px',
    fontSize: '11px', WebkitAppRegion: 'no-drag',
  } as React.CSSProperties;

  if (reading.kind === 'error') {
    const why = `${t('internetCut.error')} ${reading.error}`;
    return (
      <button
        type="button"
        data-testid="internet-cut-error"
        onClick={retry}
        title={why}
        aria-label={why}
        style={{ ...base, padding: '0 6px', border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}
      >
        <Wifi size={12} aria-hidden />
      </button>
    );
  }

  const cut = reading.modes.cut;
  const isCut = cut.enabled;

  const flip = async (): Promise<void> => {
    setBusy(true);
    const err = await set({ cut: !isCut });
    if (err) console.warn('[internet cut] the switch could not be changed:', err);
    setError(err);
    setBusy(false);
  };

  const sentence = isCut ? t('internetCut.badgeTooltip') : t('internetCut.switchOn');
  const tooltip = error || cut.unreadable
    ? `${t('internetCut.error')} ${error ?? 'UNREADABLE'}`
    : sentence;

  if (!isCut) {
    return (
      <button
        type="button"
        data-testid="internet-cut-switch"
        aria-pressed={false}
        onClick={() => { void flip(); }}
        disabled={busy}
        title={tooltip}
        aria-label={tooltip}
        style={{
          ...base, padding: '0 6px', border: 'none', background: 'transparent',
          color: error || cut.unreadable ? 'var(--accent-warning-text, var(--text-muted))' : 'var(--text-muted)',
          cursor: busy ? 'default' : 'pointer',
        }}
      >
        <Wifi size={12} aria-hidden />
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid="internet-cut-switch"
      aria-pressed
      onClick={() => { void flip(); }}
      disabled={busy}
      title={tooltip}
      aria-label={tooltip}
      style={{
        ...base, padding: compact ? '0 6px' : '0 10px', borderRadius: '11px',
        cursor: busy ? 'default' : 'pointer',
        background: 'var(--accent-danger-bg, var(--bg-surface))',
        border: '1px solid var(--accent-danger-border, var(--border-subtle))',
        color: 'var(--accent-danger-text, var(--accent-danger))',
      }}
    >
      <WifiOff size={12} aria-hidden />
      {!compact && <span>{t('internetCut.badge')}</span>}
    </button>
  );
}
