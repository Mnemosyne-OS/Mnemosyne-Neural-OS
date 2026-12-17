// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The parts of one VaultTile: the sub-vaults chip, the padlock watermark, the
 * top row, the name with its metrics, the bottom row and the weight gauge.
 * Each draws what the tile hands it; the tile owns the hover and the clicks.
 */
import type { ReactNode } from 'react';
import type { useI18n } from '../../i18n/useI18n';
import type { useHoverTip } from './chat/useHoverTip';
import type { ResolvedTileMetric, VaultNode } from './vaultTypes';
import { formatBytes } from './vaultTileUtils';

type T = ReturnType<typeof useI18n>['t'];
type HoverTip = ReturnType<typeof useHoverTip>;

/** The sub-vaults chip, « ▸ n », which opens the band of children. */
export function SubVaultChip({ accent, childCount, isExpanded, onToggleExpand, t, tip }: {
  accent: string;
  childCount: number;
  isExpanded: boolean;
  onToggleExpand: () => void;
  t: T;
  tip: HoverTip;
}) {
  return (
    <button
      onPointerDown={e => e.stopPropagation()}
      onClick={e => { e.stopPropagation(); onToggleExpand(); }}
      aria-label={t('vaultWidget.subVaultsCount').replace('{n}', String(childCount))}
      aria-expanded={isExpanded}
      onMouseEnter={e => tip.show(e, t('vaultWidget.subVaultsCount').replace('{n}', String(childCount)))}
      onMouseLeave={tip.hide}
      style={{
        display: 'flex', alignItems: 'center', gap: '3px',
        background: isExpanded ? accent.replace('1)', '0.14)') : 'var(--bg-void)',
        border: `1px solid ${isExpanded ? accent.replace('1)', '0.5)') : 'var(--border-subtle)'}`,
        borderRadius: '9px',
        padding: '1.5px 7px',
        cursor: 'pointer',
        color: isExpanded ? 'var(--text-primary)' : 'var(--text-secondary)',
        fontSize: '9px',
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1.4,
        flexShrink: 0,
        transition: 'background 140ms, border-color 140ms, color 140ms',
      }}
    >
      <span style={{
        display: 'inline-block', fontSize: '8px',
        transform: isExpanded ? 'rotate(90deg)' : 'none',
        transition: 'transform 150ms',
      }}>▸</span>
      {childCount}
    </button>
  );
}

/** The wire padlock watermark: closed while provisional, open once admitted. */
export function VaultTileLock({ accent, effectiveMuted, isApp, isUnlocked, mini, pick }: {
  accent: string;
  effectiveMuted: boolean;
  isApp: boolean;
  isUnlocked: boolean;
  mini: boolean;
  pick: boolean;
}) {
  return (
    <>
      {(isApp || !isUnlocked) && !pick && (
        <svg
          aria-hidden="true"
          width={mini ? 34 : 56} height={mini ? 34 : 56} viewBox="0 0 24 24" fill="none"
          style={{
            position: 'absolute', right: mini ? 2 : 6, bottom: mini ? 6 : 10,
            color: accent, opacity: effectiveMuted ? 0.06 : (isUnlocked ? 0.13 : 0.11),
            pointerEvents: 'none', transition: 'opacity 200ms',
          }}
        >
          <rect x="5" y="10.5" width="14" height="9" rx="2" stroke="currentColor" strokeWidth="1.3" />
          {isUnlocked
            // Open: the SAME shackle swung wide around its left hinge — the
            // silhouette must read from across the room, not on close reading.
            ? <g transform="rotate(-45 8 10.5)">
                <path d="M8 10.5V7.5a4 4 0 0 1 8 0v1.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </g>
            : <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />}
          <circle cx="12" cy="15" r="1.4" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      )}
    </>
  );
}

/** The one-click mute, ◎ / ◉, always visible and dimmed until hovered. */
export function VaultTileMute({ hovered, muted, onToggleMute, pick, t, tip }: {
  hovered: boolean;
  muted: boolean;
  onToggleMute: (() => void) | undefined;
  pick: boolean;
  t: T;
  tip: HoverTip;
}) {
  return (
    <>
      {onToggleMute && !pick && <button
        onPointerDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); onToggleMute?.(); }}
        // Named: the tooltip shows only on hover, a screen reader had nothing.
        aria-label={muted ? t('vaultWidget.unmuteVault') : t('vaultWidget.muteVault')}
        onMouseEnter={e => tip.show(e, muted ? t('vaultWidget.unmuteVault') : t('vaultWidget.muteVault'))}
        onMouseLeave={tip.hide}
        style={{
          background: 'none', border: 'none', cursor: 'pointer', padding: 0,
          color: muted ? 'var(--text-secondary)' : 'var(--text-muted)',
          fontSize: '12px', lineHeight: 1,
          // Always visible (dimmed until hovered), never opacity:0. This is the
          // one-click mute — hiding it behind hover made the tile look like it
          // had no action but "open details", which invited moving details to
          // a double-click. Card + inline action beats a hidden gesture: a
          // mis-click must never silently change what RAG returns, so the easy
          // gesture stays on the harmless one (open the panel).
          // 0.35 was too far dimmed to read as a control at all on a dense pad;
          // it is dimmed enough at 0.55 to stay chrome, present enough to be found.
          opacity: hovered || muted ? 1 : 0.55,
          transition: 'opacity 140ms, color 140ms',
          flexShrink: 0,
        }}
      >{muted ? '◉' : '◎'}</button>}
    </>
  );
}

/** Top row: accent dot (🧪 for apps), lock and wall state, the pick badge, the mute toggle. */
export function VaultTileTopRow({ accent, checked, effectiveMuted, hovered, isApp, isProtected, isUnlocked, m, mini, muted, onToggleMute, pick, subVaultChip, t, tip }: {
  accent: string;
  checked: boolean | undefined;
  effectiveMuted: boolean;
  hovered: boolean;
  isApp: boolean;
  isProtected: boolean;
  isUnlocked: boolean;
  m: VaultNode['manifest'];
  mini: boolean;
  muted: boolean;
  onToggleMute: (() => void) | undefined;
  pick: boolean;
  subVaultChip: ReactNode;
  t: T;
  tip: HoverTip;
}) {
  return (
    <>
      {/* Top row: accent dot (🧪 for apps) + lock/wall state, mute toggle on hover */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        {isApp ? (
          <span style={{ fontSize: '10px', lineHeight: 1, flexShrink: 0, opacity: effectiveMuted ? 0.5 : 1 }}>
            {m.appSandbox?.tile?.icon ?? '🧪'}
          </span>
        ) : (
          <span style={{
            width: '8px', height: '8px', borderRadius: '50%', flexShrink: 0,
            background: effectiveMuted ? 'rgba(142,142,147,0.35)' : accent,
            boxShadow: effectiveMuted ? 'none' : `0 0 6px ${accent.replace('1)', '0.4)')}`,
            transition: 'background 250ms, box-shadow 250ms',
          }} />
        )}
        {isProtected && (
          <span
            style={{ fontSize: '9px', lineHeight: 1 }}
            onMouseEnter={e => tip.show(e, `${t('vaultWidget.protection')}: ${m.permissions.protection}`)}
            onMouseLeave={tip.hide}
          >
            🔒
          </span>
        )}
        {(isApp || !isUnlocked) && (
          <span
            style={{
              fontSize: '9px',
              lineHeight: 1,
              // Walled: a glyph tinted with the sandbox accent rather than an
              // emoji — a 🧱 rendered as a loud orange blob, the one saturated
              // spot on an otherwise muted tile. Unlocked keeps the 🔓 emoji:
              // it is the rarer, deliberate state and earns the color.
              ...(isUnlocked ? {} : { color: accent, opacity: effectiveMuted ? 0.5 : 0.75 }),
            }}
            onMouseEnter={e => tip.show(e, isUnlocked ? t('vaultWidget.unlockedState') : t('vaultWidget.walled'))}
            onMouseLeave={tip.hide}
          >
            {isUnlocked ? '🔓' : '▨'}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {(mini || pick) && subVaultChip}
        {pick && (
          <span aria-hidden="true" data-testid="vault-tile-check" style={{
            width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0,
            display: 'grid', placeItems: 'center', boxSizing: 'border-box',
            fontSize: '11px', fontWeight: 700, lineHeight: 1,
            background: checked ? 'var(--accent)' : 'transparent',
            color: 'var(--text-on-accent)',
            border: checked ? 'none' : '1.5px solid var(--border-active)',
            transition: 'background 140ms, border-color 140ms',
          }}>{checked ? '✓' : ''}</span>
        )}
        <VaultTileMute hovered={hovered} muted={muted} onToggleMute={onToggleMute} pick={pick} t={t} tip={tip} />
      </div>
    </>
  );
}

/** The name, up to two lines, and the host-computed metrics under it. */
export function VaultTileName({ checked, displayName, effectiveMuted, isSelected, mini, nameFontSize, tileMetrics }: {
  checked: boolean | undefined;
  displayName: string;
  effectiveMuted: boolean;
  isSelected: boolean;
  mini: boolean;
  nameFontSize: number;
  tileMetrics: ResolvedTileMetric[] | undefined;
}) {
  return (
    <>
      {/* Name — up to 2 lines (1 in mini) */}
      <div style={{
        marginTop: mini ? '5px' : '7px',
        fontSize: `${mini ? 10.5 : nameFontSize}px`,
        fontWeight: isSelected || checked ? 600 : 500,
        letterSpacing: '-0.01em',
        color: effectiveMuted ? 'var(--text-muted)' : 'var(--text-primary)',
        lineHeight: 1.25,
        display: '-webkit-box',
        WebkitLineClamp: mini ? 1 : 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        wordBreak: 'break-word',
        // Never let flex steal the name's lines to fit the rest: the spacer
        // below is what absorbs slack.
        flexShrink: 0,
        transition: 'color 200ms',
      }}>
        {displayName}
      </div>

      {/* Host-computed metrics — an app's declared ones ("42 contacts"), or the
          vault's chronicle count for everything else */}
      {tileMetrics && tileMetrics.length > 0 && (
        <div style={{ marginTop: mini ? '2px' : '4px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
          {tileMetrics.slice(0, mini ? 1 : 2).map(metric => (
            <div key={metric.label} style={{
              fontSize: mini ? '9px' : '10px', lineHeight: 1.35,
              color: effectiveMuted ? 'var(--text-muted)' : 'var(--text-secondary)',
              fontVariantNumeric: 'tabular-nums',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              <span style={{ fontWeight: 600, color: effectiveMuted ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                {metric.value ?? '…'}
              </span>{' '}
              {metric.label}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Bottom row: RAM, watched sources, indexing, weight and the sub-vaults chip. */
export function VaultTileBottomRow({ indexedPct, isApp, m, memBytes, mini, muted, pick, subVaultChip, t, tip, weight }: {
  indexedPct: number | null | undefined;
  isApp: boolean;
  m: VaultNode['manifest'];
  memBytes: number | undefined;
  mini: boolean;
  muted: boolean;
  pick: boolean;
  subVaultChip: ReactNode;
  t: T;
  tip: HoverTip;
  weight: number;
}) {
  return (
    <>
      {/* Bottom row: RAM + weight% (when reduced) + watch/sub-vault chips —
          dropped entirely in mini, where the tile is a name-and-count readout
          (the sub-vaults chip moves to the top row; the weight bar stays). */}
      {!mini && !pick && (
      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minHeight: '18px' }}>
        <span style={{
          fontSize: '9px', color: 'var(--text-muted)',
          fontVariantNumeric: 'tabular-nums', flexShrink: 0,
        }}>
          {formatBytes(memBytes)}
        </span>
        {!isApp && m.docWatchTargets.length > 0 && (
          <span
            onMouseEnter={e => tip.show(e, t('vaultWidget.watchedSources'))}
            onMouseLeave={tip.hide}
            style={{ fontSize: '9px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
          >
            📡{m.docWatchTargets.length}
          </span>
        )}
        {/* Indexing progress — shown ONLY while it is short of 100%. A chronicle
            without a vector is on disk but invisible to RAG, so this is the tile
            saying "I hold more than I can answer with yet". At 100% there is
            nothing to report and the chip disappears rather than sitting there
            as permanent green noise. */}
        {indexedPct !== null && indexedPct !== undefined && indexedPct < 100 && (
          <span
            onMouseEnter={e => tip.show(e, t('vaultWidget.indexingProgress').replace('{pct}', String(indexedPct)))}
            onMouseLeave={tip.hide}
            style={{
              fontSize: '9px', color: 'hsla(160,55%,55%,1)',
              fontVariantNumeric: 'tabular-nums', flexShrink: 0,
            }}
          >
            ⚡{indexedPct}%
          </span>
        )}
        {!muted && weight < 100 && (
          <span style={{
            fontSize: '9px', color: 'var(--text-secondary)',
            fontVariantNumeric: 'tabular-nums', flexShrink: 0,
          }}>
            {weight}%
          </span>
        )}
        {muted && (
          <span style={{ fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}>
            {t('vaultWidget.off')}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {subVaultChip}
      </div>
      )}
    </>
  );
}

/** The weight gauge, a hairline at the tile foot. */
export function VaultTileGauge({ accent, effectiveMuted, pick, weight }: {
  accent: string;
  effectiveMuted: boolean;
  pick: boolean;
  weight: number;
}) {
  return (
    <>
      {/* Weight gauge — hairline at the tile's foot (not in pick mode: weight is not what is chosen there) */}
      {!pick && <div style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, height: '2.5px',
        background: 'var(--border-subtle)',
      }}>
        <div style={{
          height: '100%',
          width: `${effectiveMuted ? 0 : weight}%`,
          background: accent,
          transition: 'width 200ms ease, background 300ms ease',
        }} />
      </div>}
    </>
  );
}
