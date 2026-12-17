// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LlmCompactGrid.tsx — Compact "logo launcher" for the Intelligence section.
 *
 * A grid of provider tiles. Configured providers and the active one show in full
 * colour; the rest are greyed. Clicking a configured tile switches the model in
 * one click; clicking a greyed tile calls onRequestKey so the parent can expand
 * back to the full view focused on that provider's key.
 *
 * "Configured" is the whole question this file answers, and it has TWO sources,
 * because a key is not the only credential and a typed key is not a stored one:
 *
 *  - `apiKeys` is what has been typed in THIS session and not saved yet. It is
 *    empty on every fresh launch, by design — a stored key is encrypted in
 *    `keys.enc` and never sent back to the renderer.
 *  - `storedKeys` is which providers main reports holding a key for
 *    (`model:getCloudKeyStatus`). It is the one that is true after a restart.
 *  - `selfHostedBaseUrl` is the self-hosted server's credential: most have no
 *    key at all, so their ADDRESS is what says they are set up.
 *
 * `storedKeys` is optional so a mount that cannot supply it still works — but a
 * mount that HAS it and does not pass it paints every saved provider as locked.
 *
 * @module settings/api/LlmCompactGrid
 */
import { useI18n } from '../../../i18n/useI18n';
import { LLM_CLOUD_GROUPS } from './llmProviderGroups';
import { LLM_LOCAL_OPTIONS } from './models.catalog';
import { ProviderLogo } from './providerLogos';
import { GlyphLock } from '../../ui/Glyphs';

interface LlmCompactGridProps {
  selectedModel: string;
  apiKeys: Record<string, string>;
  /** Pick a configured cloud model (one-click switch). */
  onSelect: (modelValue: string) => void;
  /** Pick an unconfigured cloud model — parent expands to its key field. */
  onRequestKey: (modelValue: string) => void;
  /** Toggle the local-models panel (downloaded + downloadable), owned by the parent. */
  onLocalClick: () => void;
  /** Whether the local-models panel is currently open. */
  localOpen: boolean;
  /**
   * The self-hosted server's address. It is that provider's CREDENTIAL: it usually
   * has no API key, so keying "configured" off the key store alone painted a fully
   * working server as a locked tile.
   */
  selfHostedBaseUrl?: string;
  /**
   * Model values whose provider already holds an ENCRYPTED key, as main reports
   * it. Without this the grid could only see `apiKeys` — keys typed in this
   * session — which is empty on every launch, so a user with six saved providers
   * opened Settings to six greyed, padlocked tiles offering to collect keys they
   * had already given. Optional, because a mount that cannot ask main for the
   * status has nothing honest to put here.
   */
  storedKeys?: Set<string>;
}

interface Tile {
  id: string;          // logo / provider id
  name: string;
  primary: string;     // model value selected when the tile is clicked
  values: string[];    // all model values under this provider
  local?: boolean;
}

function isConfigured(
  t: Tile,
  apiKeys: Record<string, string>,
  selfHostedBaseUrl?: string,
  storedKeys?: Set<string>,
): boolean {
  if (t.local) return true; // local models need no key
  const has = (k?: string) => !!(k && k.trim());
  if (t.values.some(v => has(apiKeys[v]))) return true;
  // A key SAVED in a previous session is never handed back to the renderer, so
  // `apiKeys` cannot see it. This is the only source that survives a restart.
  if (storedKeys && t.values.some(v => storedKeys.has(v))) return true;
  // Vertex stores its credentials under a shared key.
  if (t.id === 'google-cloud') return has(apiKeys['vertex-shared']) || has(apiKeys['vertex-llm']);
  // The self-hosted server is configured by its ADDRESS. Most have no key at all,
  // so asking the key store would lock a tile that works.
  if (t.id === 'selfhosted') return has(selfHostedBaseUrl);
  return false;
}

export function LlmCompactGrid({ selectedModel, apiKeys, onSelect, onRequestKey, onLocalClick, localOpen, selfHostedBaseUrl, storedKeys }: LlmCompactGridProps) {
  const { t } = useI18n();

  const tiles: Tile[] = [
    ...LLM_CLOUD_GROUPS.map(g => ({
      // Company names are the same word everywhere; "your own server" is not, so
      // the group carries a locale key for the one tile that names a relation.
      id: g.id, name: g.nameKey ? t(g.nameKey) : g.name,
      primary: g.models[0]?.value ?? '', values: g.models.map(m => m.value),
    })),
    {
      id: 'local', name: t('api.col02.local'),
      primary: (LLM_LOCAL_OPTIONS[0] as { value: string }).value,
      values: (LLM_LOCAL_OPTIONS as { value: string }[]).map(m => m.value),
      local: true,
    },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(82px, 1fr))', gap: '8px' }}>
      {tiles.map(tile => {
        const active = tile.values.includes(selectedModel);
        const configured = isConfigured(tile, apiKeys, selfHostedBaseUrl, storedKeys);
        /**
         * 2026-11-14, INT-07: Mnemosyne Cloud runs on credits and has no key, yet
         * its tile was greyed, padlocked and titled « API key needed ». It is lit
         * and says what it runs on. Its click still goes to `onRequestKey`, which
         * opens the list where the balance (or « no credit ») is shown: a tile
         * that switched in one click would move someone without an account onto
         * a route with nothing behind it.
         */
        const keyless = tile.id === 'mnemo';
        const lit = active || configured || keyless;
        const open = !!tile.local && localOpen;        // local panel expanded
        const highlight = active || open;

        const handleClick = () => {
          if (tile.local) onLocalClick();
          else if (configured) onSelect(tile.primary);
          else onRequestKey(tile.primary);
        };

        return (
          <button
            key={tile.id}
            onClick={handleClick}
            title={tile.local ? tile.name
              : keyless ? t('api.catalog.hint.mnemo')
              : configured ? tile.name : `${tile.name} — ${t('api.col02.needsKey')}`}
            style={{
              position: 'relative',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '6px',
              padding: '12px 6px', borderRadius: '10px', cursor: 'pointer',
              background: highlight ? 'var(--bg-surface)' : 'transparent',
              border: `1px solid ${highlight ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
              boxShadow: highlight ? '0 0 0 1px var(--border-focus), 0 4px 14px rgba(0,0,0,0.18)' : 'none',
              transition: 'all 150ms ease-out',
            }}
            onMouseEnter={e => { if (!highlight) e.currentTarget.style.background = 'var(--bg-surface)'; }}
            onMouseLeave={e => { if (!highlight) e.currentTarget.style.background = 'transparent'; }}
          >
            <span style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              filter: lit ? 'none' : 'grayscale(1)',
              opacity: lit ? 1 : 0.38,
              transition: 'all 150ms ease-out',
            }}>
              <ProviderLogo id={tile.id} size={30} />
            </span>

            <span style={{
              fontSize: '11px', lineHeight: 1.15, textAlign: 'center',
              color: lit ? 'var(--text-secondary)' : 'var(--text-muted)',
              maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {tile.name}
            </span>

            {/* Active checkmark */}
            {active && (
              <span style={{
                position: 'absolute', top: '5px', right: '5px',
                width: '13px', height: '13px', borderRadius: '50%',
                background: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <svg width="7" height="5" viewBox="0 0 6 4" fill="none">
                  <path d="M1 2L2.4 3.4L5 1" stroke="var(--bg-void)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            )}

            {/* Lock hint on unconfigured providers */}
            {!lit && (
              <span style={{ position: 'absolute', top: '4px', right: '6px', color: 'var(--text-muted)', display: 'inline-flex' }}><GlyphLock size={9} /></span>
            )}

            {/* Local opens a menu — chevron indicator, rotates when expanded */}
            {tile.local && (
              <span style={{
                position: 'absolute', bottom: '4px', right: '6px', fontSize: '11px',
                color: 'var(--text-muted)', transition: 'transform 200ms',
                transform: open ? 'rotate(180deg)' : 'none', display: 'inline-block',
              }}>▾</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
