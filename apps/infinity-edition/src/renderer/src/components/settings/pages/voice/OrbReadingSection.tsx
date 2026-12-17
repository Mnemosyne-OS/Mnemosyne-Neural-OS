// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbReadingSection — what the orb reads when it answers (doc 182 §11.8):
 * the manual always or only when asked, and the vaults it searches.
 *
 * Three states for the vault list (rule 11): loading, refused, the list. No
 * tile ticked means every vault that answers, exactly as before the setting:
 * the default changes nothing for anyone who never opens this card.
 *
 * The list is the Vault Pad's own (VaultPadGroups + VaultTile in pick mode):
 * the same families, tiles and search, so thirty-odd vaults read as they do
 * on the board instead of as one long column of boxes.
 *
 * @module components/settings/pages/voice/OrbReadingSection
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import SegmentedChoice from '../../SegmentedChoice';
import {
  ORB_PREFS_EVENT, readOrbManualMode, readOrbVaults, writeOrbManualMode, writeOrbVaults, type OrbManualMode,
} from '../../../shell/voice/orbPrefs';
import { isKnowledgePack, type VaultNode } from '../../../widgets/vaultTypes';
import VaultPadGroups from '../../../widgets/vault/VaultPadGroups';
import VaultSearchField from '../../../widgets/vault/VaultSearchField';
import { filterVaultNodes } from '../../../widgets/vault/filterVaultNodes';
import { APP_SANDBOX_TINT } from '../../../widgets/vaultTileUtils';
import { sectionLabel } from './voiceSharedValues';

type T = (key: string, vars?: Record<string, string | number>) => string;

type VaultState = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; nodes: VaultNode[] };

/** No app sandboxes are listed, so no app names to resolve. */
const NO_APP_NAMES: Record<string, string> = {};
const NO_GROUPS = new Set<string>();

/** The vaults a person may pick: their own, not app sandboxes nor Memory Packs (those answer only when picked in the chat). */
function pickableVaults(nodes: VaultNode[]): VaultNode[] {
  return nodes
    .filter(n => !n.manifest.appSandbox && !isKnowledgePack(n.manifest))
    .map(n => ({ ...n, children: pickableVaults(n.children ?? []) }));
}

/** The parents to unfold so every ticked vault is on screen, never inside a closed band. */
function ancestorsOf(nodes: VaultNode[], ids: readonly string[]): Set<string> {
  const out = new Set<string>();
  const walk = (list: VaultNode[]): boolean => {
    let any = false;
    for (const n of list) {
      const below = walk(n.children ?? []);
      if (below) out.add(n.manifest.id);
      if (below || ids.includes(n.manifest.id)) any = true;
    }
    return any;
  };
  walk(nodes);
  return out;
}

/** The same set with `key` added or removed. */
function flip(set: Set<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key); else next.add(key);
  return next;
}

export function OrbReadingSection({ t }: { t: T }) {
  const [mode, setMode] = useState<OrbManualMode>(readOrbManualMode);
  const [picked, setPicked] = useState<string[]>(readOrbVaults);
  const [vaults, setVaults] = useState<VaultState>({ status: 'loading' });
  const [notSaved, setNotSaved] = useState(false);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [folded, setFolded] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { if (alive) setVaults({ status: 'error', error: 'TIMEOUT' }); }, 15_000);
    window.mnemo.vault.scanTree()
      .then((tree) => {
        if (!alive) return;
        if (!tree?.success) {
          setVaults({ status: 'error', error: tree?.error ?? 'unknown' });
          return;
        }
        const nodes = pickableVaults(tree.nodes as VaultNode[]);
        setVaults({ status: 'ready', nodes });
        setExpanded(ancestorsOf(nodes, readOrbVaults()));
      })
      .catch((err: unknown) => {
        console.warn('[OrbReadingSection] the vault list could not be read:', err);
        if (alive) setVaults({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => clearTimeout(timer));
    // The pinned orb writes in another window: its choice arrives as a storage event.
    const onChange = () => { setMode(readOrbManualMode()); setPicked(readOrbVaults()); };
    window.addEventListener(ORB_PREFS_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener(ORB_PREFS_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);

  const pickMode = (next: OrbManualMode) => {
    setNotSaved(!writeOrbManualMode(next));
    setMode(next);
  };
  const save = (next: string[]) => {
    setNotSaved(!writeOrbVaults(next));
    setPicked(next);
  };
  const toggle = (id: string) => save(picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id]);

  const nodes = useMemo(() => (vaults.status === 'ready' ? vaults.nodes : []), [vaults]);
  const searching = search.trim().length > 0;
  const filtered = useMemo(() => filterVaultNodes(nodes, search, NO_APP_NAMES), [nodes, search]);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  // While searching, every match is shown: its parents unfold, no family stays folded.
  const shownExpanded = useMemo(
    () => (searching ? new Set([...expanded, ...filtered.expandIds]) : expanded),
    [searching, expanded, filtered],
  );

  const hint: CSSProperties = { fontSize: '12px', color: 'var(--text-muted)', marginTop: -2, marginBottom: 8 };

  return (
    <div data-testid="orb-reading" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <p style={sectionLabel}>{t('orbReading.manual')}</p>
        <SegmentedChoice
          label={t('orbReading.manual')}
          value={mode}
          onChange={pickMode}
          vertical
          options={[
            { id: 'always', label: t('orbReading.manualAlways'), hint: t('orbReading.manualAlwaysHint') },
            { id: 'asked', label: t('orbReading.manualAsked'), hint: t('orbReading.manualAskedHint') },
            { id: 'off', label: t('orbReading.manualOff'), hint: t('orbReading.manualOffHint') },
          ]}
        />
      </div>
      <div>
        <p style={sectionLabel}>{t('orbReading.vaults')}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: -2, marginBottom: 10 }}>
          <p style={{ ...hint, margin: 0, flex: 1 }}>
            {picked.length === 0 ? t('orbReading.vaultsAll') : t('orbReading.vaultsSome', { count: picked.length })}
          </p>
          {picked.length > 0 && (
            <button
              type="button"
              data-testid="orb-reading-reset"
              onClick={() => save([])}
              style={{
                padding: '5px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: 600, flexShrink: 0,
                background: 'var(--accent-soft)', color: 'var(--text-primary)',
                border: '1px solid color-mix(in srgb, var(--accent) 55%, transparent)',
              }}
            >{t('orbReading.vaultsReset')}</button>
          )}
        </div>
        {vaults.status === 'loading' && <p style={hint} data-testid="orb-reading-loading">{t('orbReading.loading')}</p>}
        {vaults.status === 'error' && <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }} data-testid="orb-reading-error">{t('orbReading.loadFailed', { error: vaults.error })}</p>}
        {vaults.status === 'ready' && nodes.length > 0 && (
          <>
            <VaultSearchField value={search} onChange={setSearch} t={t} fontSize={13} />
            {searching && filtered.matchCount === 0 && (
              <p style={hint}>{t('vaultWidget.searchNoMatch', { query: search.trim() })}</p>
            )}
            {(!searching || filtered.matchCount > 0) && (
              <VaultPadGroups
                nodes={filtered.nodes}
                weights={{}}
                expandedIds={shownExpanded}
                foldedGroups={searching ? NO_GROUPS : folded}
                hideEmptyGroups
                onToggleGroup={key => setFolded(prev => flip(prev, key))}
                onToggleExpand={id => setExpanded(prev => flip(prev, id))}
                onSelect={m => toggle(m.id)}
                metricsFor={() => []}
                memBytesFor={() => undefined}
                spineStatsByVault={{}}
                appNames={NO_APP_NAMES}
                selected={null}
                miniPad={false}
                appSandboxTint={APP_SANDBOX_TINT}
                checkedIds={pickedSet}
                t={t}
              />
            )}
          </>
        )}
      </div>
      {notSaved && <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }}>{t('orbReading.notSaved')}</p>}
    </div>
  );
}
