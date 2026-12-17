// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatScopePill — always-visible RAG READ-scope switcher for the chat header.
 *
 * The scope that governs which vaults a question SEARCHES was previously buried
 * in the toolbox under a misleading "memorization" label and shared its state
 * with the vectorization WRITE target — so enabling memory silently collapsed
 * retrieval to a single vault ("j'ai perdu le RAG"). This surfaces the read
 * scope as a segmented pill, switchable in one click:
 *   🌍 Tous (federated)  ·  🔒 <vaults> (a chosen subset)  ·  🚫 Off (no RAG)
 *
 * The middle segment takes SEVERAL vaults (main has run a subset as one query
 * per vault since `vaultIds` landed) and lists them by family, folded, with a
 * filter — a flat list of forty vaults is a list nobody reads to the end.
 *
 * Purely presentational: the scope value + setter are owned by ChatWidget.
 * The memorization WRITE target is now a separate control in the toolbox.
 */
import { Fragment, useMemo, useState, useRef, useEffect, type CSSProperties } from 'react';
import { convLockText } from './vaultNotice';
import { currentLang } from '../../../i18n/useI18n';
import { GlyphGlobe, GlyphLock, GlyphOff, GlyphSpark } from './ChatGlyphs';
import type { ChatVaultEntry } from './chatTypes';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { vaultAccent, withAlpha } from '../vaultTileUtils';
import {
  MAX_SCOPE_VAULTS, SCOPE_AUTO, SCOPE_OFF, SCOPE_FILTER_THRESHOLD, allScopeLabel, attentionNotice, filterScopeVaults,
  focusScopeLabel, childVaultIds, groupScopeVaults, initialOpenGroups, scopeModeOf, scopeSummary, toggleScopeVault,
  toggleScopeVaults, type ScopeMode,
} from './chatScopeSelection';

export interface ChatScopePillProps {
  /** [] = all active (federated), ['disabled'] = RAG off, or the chosen vault ids. */
  scopeVaultIds: string[];
  onScope: (ids: string[]) => void;
  vaultList: ChatVaultEntry[];
  t: (key: string, params?: Record<string, string | number>) => string;
  /** Right-aligned extra control sharing the row (e.g. the model switcher). */
  trailing?: React.ReactNode;
  /**
   * [VAULT-GOV] Protected vaults THIS conversation has already been grounded in.
   *
   * Shown here because this is the only chrome always on screen while talking: the
   * user has to be able to see, without asking, that this conversation no longer
   * goes to the cloud — and why.
   */
  protectedLock?: { vaults: string[]; since: string };
  /** Lifts the lock. Absent = the affordance is simply not offered. */
  onLiftLock?: () => void;
  /**
   * [ORG-SERVER] The organisation server's spaces (doc 271 §6.1). Listed in the
   * picker in a family of their own, ticked into their OWN selection: they are
   * added to whatever the local scope reads, and never touch the vaults' attention.
   */
  orgSpaces?: ChatVaultEntry[];
  orgScopeIds?: string[];
  onOrgScope?: (ids: string[]) => void;
}

export type { ScopeMode };

export function ChatScopePill({ scopeVaultIds, onScope, vaultList, t, trailing, protectedLock, onLiftLock, orgSpaces = [], orgScopeIds = [], onOrgScope }: ChatScopePillProps): JSX.Element {
  const mode = scopeModeOf(scopeVaultIds);
  const summary = scopeSummary(scopeVaultIds, vaultList);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);

  // Close the vault picker on a press outside, or Escape.
  useDismissOnOutside(pickerOpen, () => setPickerOpen(false), [rootRef]);

  // The server's spaces are listed (their own family) but counted nowhere else:
  // « all », the attention notice and the summary are the workstation's.
  const groups = useMemo(() => groupScopeVaults(orgSpaces.length ? [...vaultList, ...orgSpaces] : vaultList), [vaultList, orgSpaces]);
  const isPicked = (v: ChatVaultEntry): boolean => (v.orgServer ? orgScopeIds.includes(v.id) : scopeVaultIds.includes(v.id));
  const filtered = useMemo(
    () => groups
      .map(g => ({ ...g, vaults: filterScopeVaults(g.vaults, query) }))
      .filter(g => g.vaults.length > 0),
    [groups, query],
  );
  const searching = query.trim().length > 0;

  // Opening the picker unfolds the families that hold the current selection —
  // a selection hidden behind a fold reads as "nothing is selected".
  useEffect(() => {
    if (pickerOpen) {
      setQuery('');
      setOpenGroups(initialOpenGroups(groups, scopeVaultIds));
    }
    // Runs on open only: re-deriving it while the user folds groups by hand
    // would keep re-opening the ones they just closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickerOpen]);

  const atCap = summary.count >= MAX_SCOPE_VAULTS;

  const toggleVault = (id: string) => {
    const next = toggleScopeVault(scopeVaultIds, id);
    // Identity means the cap refused it — the notice below already says why,
    // and re-setting the same value would only re-render for nothing.
    if (next !== scopeVaultIds) onScope(next);
  };

  // What « Tous » is allowed to claim: allScopeLabel (shared with the far view).
  const attention = attentionNotice(vaultList);
  const allLabel = allScopeLabel(mode, vaultList, t);
  const allTitle = allTitleOf(attention, mode, t);

  // One vault: its name. Several: how many (focusScopeLabel).
  const focusLabel = focusScopeLabel(summary, t);

  return (
    <div
      ref={rootRef}
      onPointerDown={e => e.stopPropagation()}
      style={{
        display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap',
        padding: '3px 10px', borderBottom: '1px solid var(--border-subtle)',
        background: 'var(--bg-surface)', flexShrink: 0, position: 'relative',
      }}
    >
      <span style={{ fontSize: '8px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.55, marginRight: 2 }}>
        {t('chat.scopeLabel') || 'Portée'}
      </span>

      <ScopeSegments
        mode={mode} allTitle={allTitle} allLabel={allLabel} focusLabel={focusLabel}
        pickerOpen={pickerOpen} setPickerOpen={setPickerOpen} onScope={onScope} t={t}
      />

      {/* [ORG-SERVER] The server's spaces ticked for this window, added to the scope above. */}
      {orgScopeIds.length > 0 && <OrgChip orgScopeIds={orgScopeIds} orgSpaces={orgSpaces} t={t} />}

      {trailing}

      {/* [VAULT-GOV] The conversation is grounded in protected memory and therefore
          stays on this machine. Deliberately a full row rather than an icon: this is
          a state the user never chose (PERSONAL and DREAM vaults are born MAXIMUM),
          and a silent lock is exactly the "capability that disappeared without
          saying so" this branch spent its time removing. */}
      {protectedLock && protectedLock.vaults.length > 0 && (
        <LockRow protectedLock={protectedLock} onLiftLock={onLiftLock} t={t} />
      )}

      {pickerOpen && vaultList.length > 0 && (
        <ScopePicker
          vaultList={vaultList} query={query} setQuery={setQuery} summary={summary} filtered={filtered}
          searching={searching} openGroups={openGroups} setOpenGroups={setOpenGroups} isPicked={isPicked}
          atCap={atCap} scopeVaultIds={scopeVaultIds} orgScopeIds={orgScopeIds} onScope={onScope}
          onOrgScope={onOrgScope} toggleVault={toggleVault} t={t}
        />
      )}
    </div>
  );
}

type Translate = ChatScopePillProps['t'];

/** The title of the « all » segment: plain, or the attention it cannot express. */
function allTitleOf(attention: ReturnType<typeof attentionNotice>, mode: ScopeMode, t: Translate): string {
  const allIsWhole = attention.whole || mode !== 'all';
  return allIsWhole
    ? (t('chat.scopeAllTitle') || '')
    : attention.answering === 0
      ? t('chat.scopeNoneAnsweringHint')
      : t('chat.scopeAllButHint', { n: attention.muted });
}

// Segments follow the shell's chrome language (hairline borders, wide-tracked
// micro-caps, an accent WASH for the active state) instead of saturated pills.
const seg = (active: boolean): CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: '5px',
  padding: '3px 9px', borderRadius: 6, border: 'none',
  fontSize: '9.5px', fontWeight: 600, lineHeight: 1.7, cursor: 'pointer',
  textTransform: 'uppercase', letterSpacing: '0.07em',
  background: active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)' : 'transparent',
  color: active ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
  boxShadow: active ? 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)' : 'none',
  transition: 'background 150ms, color 150ms, box-shadow 150ms',
  whiteSpace: 'nowrap', maxWidth: 170, overflow: 'hidden', textOverflow: 'ellipsis',
});

const hover = (e: React.MouseEvent<HTMLButtonElement>, on: boolean, active: boolean) => {
  if (!active) e.currentTarget.style.color = on ? 'var(--text-secondary)' : 'var(--text-muted)';
};

/** The four positions of the read scope: all, auto, a chosen set, off. */
function ScopeSegments({ mode, allTitle, allLabel, focusLabel, pickerOpen, setPickerOpen, onScope, t }: {
  mode: ScopeMode;
  allTitle: string;
  allLabel: string;
  focusLabel: string;
  pickerOpen: boolean;
  setPickerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onScope: (ids: string[]) => void;
  t: Translate;
}): JSX.Element {
  return (
    <div style={{
      display: 'inline-flex', alignItems: 'center', gap: '2px',
      border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '2px',
    }}>
      <button
        type="button"
        style={seg(mode === 'all')}
        title={allTitle}
        onClick={() => { onScope([]); setPickerOpen(false); }}
        onMouseEnter={e => hover(e, true, mode === 'all')}
        onMouseLeave={e => hover(e, false, mode === 'all')}
      ><GlyphGlobe size={10} /> {allLabel}</button>

      {/* AUTO — the human hands the choice to the model, question by
          question. Between « all » and a hand-picked set, which is what it
          is: wider than a pick, narrower than everything, and it falls back
          to everything whenever the router cannot answer. */}
      <button
        type="button"
        style={seg(mode === 'auto')}
        title={t('chat.scopeAutoTitle')}
        onClick={() => { onScope([SCOPE_AUTO]); setPickerOpen(false); }}
        onMouseEnter={e => hover(e, true, mode === 'auto')}
        onMouseLeave={e => hover(e, false, mode === 'auto')}
      ><GlyphSpark size={10} /> {t('chat.scopeAuto')}</button>

      <button
        type="button"
        style={seg(mode === 'focus')}
        title={t('chat.scopeFocusTitle') || ''}
        onClick={() => setPickerOpen(o => !o)}
        onMouseEnter={e => hover(e, true, mode === 'focus')}
        onMouseLeave={e => hover(e, false, mode === 'focus')}
      ><GlyphLock size={10} /> {focusLabel} <ScopeChevron open={pickerOpen} /></button>

      <button
        type="button"
        style={seg(mode === 'off')}
        title={t('chat.scopeOffTitle') || ''}
        onClick={() => { onScope([SCOPE_OFF]); setPickerOpen(false); }}
        onMouseEnter={e => hover(e, true, mode === 'off')}
        onMouseLeave={e => hover(e, false, mode === 'off')}
      ><GlyphOff size={10} /> {t('chat.scopeOff') || 'Off'}</button>
    </div>
  );
}

/** [ORG-SERVER] How many server spaces this window reads, named on hover. */
function OrgChip({ orgScopeIds, orgSpaces, t }: { orgScopeIds: string[]; orgSpaces: ChatVaultEntry[]; t: Translate }): JSX.Element {
  return (
    <span
      data-testid="chat-org-scope"
      title={orgScopeIds.map(id => orgSpaces.find(s => s.id === id)?.name ?? id).join(' · ')}
      style={{ fontSize: '9.5px', fontWeight: 600, color: 'var(--accent)', whiteSpace: 'nowrap' }}
    >{t('orgServer.chatChosen', { n: orgScopeIds.length })}</span>
  );
}

/** [VAULT-GOV] The row saying this conversation stays local, and why. */
function LockRow({ protectedLock, onLiftLock, t }: {
  protectedLock: { vaults: string[]; since: string };
  onLiftLock?: () => void;
  t: Translate;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', gap: 6, flexBasis: '100%',
        marginTop: 4, paddingTop: 4, borderTop: '1px solid var(--border-subtle)',
        fontSize: 10, lineHeight: 1.4, color: 'var(--text-muted)',
      }}
      title={t('chat.convLockedHint')}
    >
      <GlyphLock size={10} />
      <span style={{ flex: 1, minWidth: 0 }}>
        {convLockText(protectedLock, t, currentLang())}
      </span>
      {onLiftLock && (
        <button
          type="button"
          onClick={onLiftLock}
          title={t('chat.convLockLiftHint')}
          style={{
            flexShrink: 0, padding: '2px 8px', borderRadius: 6, cursor: 'pointer',
            fontSize: 10, background: 'transparent',
            border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
          }}
        >
          {t('chat.convLockLift')}
        </button>
      )}
    </div>
  );
}

type ScopeGroupView = ReturnType<typeof groupScopeVaults>[number];

/** The vault picker: filter, what is selected, the families, the cap. */
function ScopePicker({
  vaultList, query, setQuery, summary, filtered, searching, openGroups, setOpenGroups, isPicked,
  atCap, scopeVaultIds, orgScopeIds, onScope, onOrgScope, toggleVault, t,
}: {
  vaultList: ChatVaultEntry[];
  query: string;
  setQuery: (q: string) => void;
  summary: ReturnType<typeof scopeSummary>;
  filtered: ScopeGroupView[];
  searching: boolean;
  openGroups: string[];
  setOpenGroups: React.Dispatch<React.SetStateAction<string[]>>;
  isPicked: (v: ChatVaultEntry) => boolean;
  atCap: boolean;
  scopeVaultIds: string[];
  orgScopeIds: string[];
  onScope: (ids: string[]) => void;
  onOrgScope?: (ids: string[]) => void;
  toggleVault: (id: string) => void;
  t: Translate;
}): JSX.Element {
  return (
    <div
      style={{
        // --bg-surface is a 4%-alpha wash and --bg-elevated does not exist:
        // an overlay needs the OPAQUE panel color + blur or the chat text
        // bleeds straight through the vault list.
        position: 'absolute', top: '100%', left: 40, zIndex: 40, marginTop: 4,
        background: 'var(--bg-panel)', backdropFilter: 'blur(14px)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 10, padding: 4, minWidth: 230, maxWidth: 300,
        boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
        display: 'flex', flexDirection: 'column', gap: 3,
      }}
    >
      {/* The filter earns its place only once the list stops being scannable. */}
      {vaultList.length > SCOPE_FILTER_THRESHOLD && (
        <input
          autoFocus
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('chat.scopeFilter')}
          style={{
            width: '100%', boxSizing: 'border-box', padding: '4px 8px',
            borderRadius: 6, border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)', color: 'var(--text-primary)',
            fontSize: 11.5, outline: 'none',
          }}
        />
      )}

      {/* What the next answer will read, in one line, above the folds. */}
      {summary.count > 0 && <SelectedLine count={summary.count} onScope={onScope} t={t} />}

      <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
        {filtered.length === 0 && (
          <div style={{ padding: '8px 9px', fontSize: 11, color: 'var(--text-muted)' }}>
            {t('chat.scopeNoMatch')}
          </div>
        )}
        {filtered.map(g => (
          <ScopeGroupBlock
            key={g.key} g={g}
            // Filtering unfolds everything: hiding matches behind a fold is
            // the same as not finding them.
            open={searching || openGroups.includes(g.key)}
            setOpenGroups={setOpenGroups} isPicked={isPicked} atCap={atCap} vaultList={vaultList}
            scopeVaultIds={scopeVaultIds} orgScopeIds={orgScopeIds} onScope={onScope}
            onOrgScope={onOrgScope} toggleVault={toggleVault} t={t}
          />
        ))}
      </div>

      {/* Main caps a scope at MAX_SCOPE_VAULTS and drops the rest with a console
          warning. Said here instead: a question answered from 12 of the 15 vaults
          you ticked, silently, is the failure this notice exists to prevent. */}
      {atCap && (
        <div style={{ padding: '3px 5px', fontSize: 9.5, lineHeight: 1.4, color: 'var(--text-muted)' }}>
          {t('chat.scopeCap', { n: MAX_SCOPE_VAULTS })}
        </div>
      )}
    </div>
  );
}

/** « n selected » and the button that goes back to federated. */
function SelectedLine({ count, onScope, t }: { count: number; onScope: (ids: string[]) => void; t: Translate }): JSX.Element {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 6, padding: '2px 4px',
      fontSize: 10, color: 'var(--text-muted)',
    }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        {t('chat.scopeSelectedCount', { n: count })}
      </span>
      <button
        type="button"
        onClick={() => onScope([])}
        title={t('chat.scopeClearHint')}
        style={{
          flexShrink: 0, padding: '1px 7px', borderRadius: 5, cursor: 'pointer',
          fontSize: 9.5, background: 'transparent',
          border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
        }}
      >
        {t('chat.scopeClear')}
      </button>
    </div>
  );
}

/** The heading of a family: its name, how many of its vaults are picked. */
function groupTitle(key: string, t: Translate): string {
  return key === 'apps' ? t('vaultWidget.sectionApps')
    : key === 'knowledge' ? t('vaultWidget.sectionKnowledge')
    : key === 'orgServer' ? t('orgServer.chatGroup') : key;
}

/** One family of the picker: its fold heading, then its vaults when open. */
function ScopeGroupBlock({
  g, open, setOpenGroups, isPicked, atCap, vaultList, scopeVaultIds, orgScopeIds, onScope, onOrgScope, toggleVault, t,
}: {
  g: ScopeGroupView;
  open: boolean;
  setOpenGroups: React.Dispatch<React.SetStateAction<string[]>>;
  isPicked: (v: ChatVaultEntry) => boolean;
  atCap: boolean;
  vaultList: ChatVaultEntry[];
  scopeVaultIds: string[];
  orgScopeIds: string[];
  onScope: (ids: string[]) => void;
  onOrgScope?: (ids: string[]) => void;
  toggleVault: (id: string) => void;
  t: Translate;
}): JSX.Element {
  const chosen = g.vaults.filter(isPicked).length;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpenGroups(prev => (
          prev.includes(g.key) ? prev.filter(k => k !== g.key) : [...prev, g.key]
        ))}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, width: '100%',
          background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-subtle)',
          padding: '4px 4px 5px', cursor: 'pointer', textAlign: 'left',
          color: 'var(--text-muted)', transition: 'color 140ms',
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
      >
        <span style={{
          display: 'inline-block', fontSize: '8px', lineHeight: 1,
          transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 150ms',
        }}>▸</span>
        <span style={{
          width: 6, height: 6, borderRadius: '50%', flexShrink: 0,
          background: g.tint, opacity: open ? 1 : 0.45,
        }} />
        <span style={{
          flex: 1, minWidth: 0, fontSize: 9, fontWeight: 600,
          letterSpacing: '0.1em', textTransform: 'uppercase',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {groupTitle(g.key, t)}
        </span>
        {/* A folded family must still say it holds part of the scope. */}
        {chosen > 0 && (
          <span style={{
            fontSize: 9, fontWeight: 600, fontVariantNumeric: 'tabular-nums',
            color: 'var(--accent-violet, #7c4dff)',
          }}>{chosen}</span>
        )}
        <span style={{ fontSize: 9, fontVariantNumeric: 'tabular-nums', opacity: 0.7 }}>
          {chosen > 0 ? `/ ${g.vaults.length}` : g.vaults.length}
        </span>
      </button>

      {open && g.vaults.map(v => (
        <Fragment key={v.id}>
          <VaultRow
            vault={v}
            selected={isPicked(v)}
            // A full scope must not offer a tick that will be refused.
            disabled={v.orgServer ? !onOrgScope : atCap && !scopeVaultIds.includes(v.id)}
            onToggle={() => (v.orgServer
              ? onOrgScope?.(orgScopeIds.includes(v.id) ? orgScopeIds.filter(x => x !== v.id) : [...orgScopeIds, v.id])
              : toggleVault(v.id))}
            t={t}
          />
          {!v.orgServer && <ChildrenRow parent={v} vaultList={vaultList} scopeVaultIds={scopeVaultIds} onScope={onScope} t={t} />}
        </Fragment>
      ))}
    </div>
  );
}

/**
 * Under a parent vault, one press ticks all its sub-vaults (« all COURS »,
 * doc 164 §5.0): the eve of an exam, the chat limited to one parent's subjects.
 * Nothing when the vault has no sub-vault. 🚨 A group that would go past
 * MAX_SCOPE_VAULTS is refused whole, and the line SAYS so: ticking 9 of 13
 * subjects under the word « all » is the silent truncation the cap prevents.
 */
function ChildrenRow({ parent, vaultList, scopeVaultIds, onScope, t }: {
  parent: ChatVaultEntry;
  vaultList: ChatVaultEntry[];
  scopeVaultIds: string[];
  onScope: (ids: string[]) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}): JSX.Element | null {
  const children = childVaultIds(vaultList, parent.id);
  if (children.length === 0) return null;
  const next = toggleScopeVaults(scopeVaultIds, children);
  const all = children.every(id => scopeVaultIds.includes(id));
  // Identity = refused by the cap (see toggleScopeVaults).
  const refused = next === scopeVaultIds;
  return (
    <div style={{ padding: '0 9px 3px 34px', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <button
        type="button"
        aria-pressed={all}
        disabled={refused}
        onClick={() => onScope(next)}
        style={{
          alignSelf: 'flex-start', padding: '1px 7px', borderRadius: 999, fontSize: 9.5,
          border: '1px solid var(--border-subtle)', background: all ? 'var(--bg-surface)' : 'transparent',
          color: 'var(--text-muted)', cursor: refused ? 'not-allowed' : 'pointer', opacity: refused ? 0.5 : 1,
        }}
      >
        {t('chat.scopeAllChildren', { name: parent.name, n: children.length })}
      </button>
      {refused && (
        <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>
          {t('chat.scopeGroupTooMany', { n: children.length, max: MAX_SCOPE_VAULTS })}
        </span>
      )}
    </div>
  );
}

/** One vault line: a checkbox, its own colour, and the protection marker. */
function VaultRow({ vault, selected, disabled, onToggle, t }: {
  vault: ChatVaultEntry;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}): JSX.Element {
  const accent = vaultAccent(vault);
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={selected}
      title={disabled ? t('chat.scopeCap', { n: MAX_SCOPE_VAULTS }) : vault.name}
      style={{
        display: 'flex', alignItems: 'center', gap: 7,
        width: '100%', textAlign: 'left', padding: '5px 9px 5px 16px',
        borderRadius: 6, border: 'none', fontSize: 11.5,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        background: selected ? withAlpha(accent, 0.14) : 'transparent',
        color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
      }}
      onMouseEnter={e => { if (!selected && !disabled) e.currentTarget.style.background = 'var(--bg-surface)'; }}
      onMouseLeave={e => { if (!selected) e.currentTarget.style.background = 'transparent'; }}
    >
      <span style={{
        width: 11, height: 11, borderRadius: 3, flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: `1px solid ${selected ? accent : 'var(--border-active)'}`,
        background: selected ? accent : 'transparent',
      }}>
        {selected && (
          <svg width="7" height="7" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M1.5 5.2l2.4 2.4L8.5 3" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {vault.name}
      </span>
      {/* A protected vault is answerable locally and refused on a cloud
          model. Users never set this themselves — PERSONAL and DREAM
          vaults are born protected — so without a marker here the refusal
          lands over a choice they did not make and could not see. */}
      {vault.protected && (
        <span
          title={t('chat.scopeProtectedHint')}
          style={{
            flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3,
            fontSize: 9, color: 'var(--text-muted)',
          }}
        >
          <GlyphLock size={9} />{t('chat.scopeProtected')}
        </span>
      )}
    </button>
  );
}

// Scope glyphs live in ChatGlyphs (shared with the header, rail and badges);
// only the animated chevron is specific to this control.

const glyph: CSSProperties = { flexShrink: 0, display: 'block' };

function ScopeChevron({ open }: { open: boolean }): JSX.Element {
  return (
    <svg
      width="8" height="8" viewBox="0 0 10 10" fill="none" aria-hidden="true"
      style={{ ...glyph, transition: 'transform 150ms', transform: open ? 'rotate(180deg)' : 'none', opacity: 0.7 }}
    >
      <path d="M2 3.5l3 3 3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
