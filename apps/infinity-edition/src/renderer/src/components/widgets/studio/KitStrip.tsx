// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * KitStrip — what the next image will be built from, above the prompt.
 *
 * 🚨 This exists because the kit was only visible inside the palette, and the
 * palette is closed by default. A charter switched on rode into every paid
 * generation with nothing on screen saying so, which is the exact failure the
 * whole feature was built to prevent, turned on itself.
 *
 * So it sits where the eye already is: the last thing above the box you type
 * in. It shows the ACTUAL pictures rather than a count, carries the switch, and
 * when the chosen route cannot take references it becomes the refusal and the
 * way out of it.
 *
 * 🪤 It also reads each file NOW rather than at send time. A logo that has
 * moved would otherwise be discovered by a refusal after the prompt is written;
 * here the tile says so while there is still nothing at stake.
 *
 * 🪤 And it appears for a kit that holds ONLY a written charter, with no
 * pictures at all. Keyed on pictures alone, such a kit would have rewritten
 * every prompt from memory with nothing on screen saying so — the same defect
 * as the one this component was created to fix, one step further along.
 */
import { AlertTriangle, Images, PenLine } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { kitVaultNames, type BrandKit } from './brandKit';
import { startKitDrag } from './kitDrag';
import { useKitThumbs } from './useKitThumbs';


export default function KitStrip({
  kit, enabled, onToggle, blocked, refsMax, onOpenPalette, vaults, charterVaultName,
  inspiration, onDropInspiration, picturesHome = false, onSwitchModel = null,
}: {
  /**
   * The model takes no picture, but the kit's WRITTEN charter still rides:
   * said, so nobody believes their logo went with the words (doc 92 §24).
   */
  picturesHome?: boolean;
  /** Switches to a model that can carry the kit. Null = none anywhere can. */
  onSwitchModel?: (() => void) | null;
  /** The selected kit, or null when none is. */
  kit: BrandKit | null;
  /** Every vault that can hold images, to turn an id into a name. */
  vaults: Array<{ workspaceId: string; name: string }>;
  /** The vault whose WRITTEN charter rewrites the prompt, named. Empty for
   *  none — the words side of a kit, next to its pictures. */
  charterVaultName: string;
  /**
   * A picture pasted for THIS piece of work, as a data URL, or null.
   *
   * ⛔ Never part of the kit and never stored. A charter is permanent and a
   * pasted reference is a passing idea; letting one become the other would
   * make the brand drift on the first style experiment.
   */
  inspiration: string | null;
  onDropInspiration: () => void;
  enabled: boolean;
  onToggle: (next: boolean) => void;
  /** True when the kit cannot travel on the chosen route. */
  blocked: boolean;
  /** What that route carries, for the sentence that says why. */
  refsMax: number;
  onOpenPalette: () => void;
}) {
  const { t } = useI18n();
  const tiles = useKitThumbs(kit ? kit.picks : null);

  // Pictures, a written charter, or something pasted: any one of the three
  // feeds the next image, and a thing that feeds it must be visible.
  if (!inspiration && (!kit || (kit.picks.length === 0 && !charterVaultName))) return null;

  const missing = tiles.filter(x => x.missing);
  const sources = kit ? kitVaultNames(kit, vaults) : [];
  // Three different sentences, because they need three different gestures:
  // change route, fix the kit, or nothing at all.
  const line = picturesHome
    ? t('imageStudio.kit.picturesHome')
    : blocked && (kit?.picks.length ?? 0) > 0
    ? (refsMax === 0 ? t('imageStudio.kit.blockedRoute') : t('imageStudio.kit.blockedCount').replace('{n}', String(refsMax)))
    : missing.length > 0
      ? t('imageStudio.kit.missingHere').replace('{f}', missing.map(m => m.name).join(', '))
      : null;

  return (
    <div
      data-testid="kit-strip"
      style={{
        ...wrapStyle,
        border: blocked || missing.length > 0
          ? '1px solid var(--accent-warning-border)'
          : '1px solid var(--border-subtle)',
        // Off, the strip stays: knowing a charter EXISTS and is not applied is
        // as useful as knowing it is.
        opacity: enabled ? 1 : 0.55,
      }}
    >
      <button
        onClick={onOpenPalette}
        title={t('imageStudio.kit.title')}
        aria-label={t('imageStudio.kit.title')}
        style={iconStyle}
      >
        <Images size={12} />
      </button>

      <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
        {tiles.map(tile => (
          <span
            key={tile.filePath}
            title={tile.filePath}
            data-testid={`kit-tile-${tile.name}`}
            draggable={!tile.missing}
            onDragStart={e => startKitDrag(e, tile.filePath)}
            style={{
              ...tileStyle,
              border: tile.missing ? '1px solid var(--accent-warning-text)' : '1px solid var(--border-subtle)',
            }}
          >
            {tile.thumb
              ? <img src={tile.thumb} alt={tile.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <AlertTriangle size={10} color="var(--accent-warning-text)" />}
          </span>
        ))}
        {/* Pasted for this piece of work. Marked apart from the kit's tiles,
            because one is permanent and the other is a passing idea. */}
        {inspiration && (
          <span
            style={{ ...tileStyle, border: '1px solid var(--accent-violet, #7c4dff)', position: 'relative' }}
            title={t('imageStudio.inspiration')}
          >
            <img src={inspiration} alt={t('imageStudio.inspiration')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <button
              onClick={onDropInspiration}
              aria-label={t('imageStudio.inspirationDrop')}
              style={{
                position: 'absolute', inset: 0, cursor: 'pointer',
                background: 'transparent', border: 'none', color: 'transparent',
              }}
            >
              ×
            </button>
          </span>
        )}
      </div>

      {/* The kit, and WHERE its pictures come from. "Which vault does this
          draw on" was answerable only by opening the palette, which is the
          same mistake as hiding the kit itself. Silent when unknown: a kit
          stored before picks carried their vault must not be given one. */}
      <span style={nameStyle}>
        {kit?.name}
        {sources.length > 0 && <span style={sourceStyle}> · {sources.join(', ')}</span>}
        {charterVaultName && (
          <span style={sourceStyle}> · <PenLine size={9} style={{ verticalAlign: -1 }} /> {charterVaultName}</span>
        )}
      </span>

      {line && <span style={warnStyle}>{line}</span>}
      {(blocked || picturesHome) && onSwitchModel && (
        <button type="button" data-testid="kit-switch-model" onClick={onSwitchModel} style={switchBtnStyle}>
          {t('imageStudio.kit.switchModel')}
        </button>
      )}

      <label style={switchStyle}>
        <input
          type="checkbox"
          checked={enabled}
          onChange={e => onToggle(e.target.checked)}
          aria-label={t('imageStudio.kit.enabled')}
        />
        {enabled ? t('imageStudio.kit.on') : t('imageStudio.kit.off')}
      </label>
    </div>
  );
}

const wrapStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0,
  padding: '4px 7px', borderRadius: 8,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};

const iconStyle: React.CSSProperties = {
  display: 'flex', padding: 3, borderRadius: 6, cursor: 'pointer', flexShrink: 0,
  background: 'transparent', border: 'none', color: 'var(--text-muted)',
};

const tileStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 22, height: 22, borderRadius: 5, overflow: 'hidden',
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
};

const sourceStyle: React.CSSProperties = { color: 'var(--text-muted)' };

const nameStyle: React.CSSProperties = {
  fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap',
  overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 140, flexShrink: 0,
};

const switchBtnStyle: React.CSSProperties = {
  padding: '3px 8px', borderRadius: 6, fontSize: 10.5, cursor: 'pointer', whiteSpace: 'nowrap',
  background: 'var(--bg-surface)', border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--text-primary)',
};

const warnStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, fontSize: 10, lineHeight: 1.3,
  color: 'var(--accent-warning-text)',
};

const switchStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, marginLeft: 'auto', flexShrink: 0,
  fontSize: 10, color: 'var(--text-secondary)', cursor: 'pointer',
};
