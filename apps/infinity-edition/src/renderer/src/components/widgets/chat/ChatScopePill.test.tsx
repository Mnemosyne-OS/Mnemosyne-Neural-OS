// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatScopePill — the picker a human actually presses.
 *
 * The rules live in chatScopeSelection and are tested there. This file exists
 * for the other half: the WIRING. A multi-select whose rows each close the
 * panel, or whose folds hide the vault you just ticked, passes every pure test
 * and is unusable — the lesson TodoCanvasLayer.test.tsx was written for.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { ChatScopePill } from './ChatScopePill';
import { SCOPE_AUTO, SCOPE_OFF } from './chatScopeSelection';
import type { ChatVaultEntry } from './chatTypes';

afterEach(cleanup);

/** Keys straight through: the assertions are about behaviour, not wording. */
const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${Object.values(params).join(',')}` : key;

const v = (id: string, name: string, type = 'DEV', extra: Partial<ChatVaultEntry> = {}): ChatVaultEntry => ({
  id, name, type, state: 'ACTIVE', chronicleCount: 0, ...extra,
});

const VAULTS = [
  v('code', 'Code'),
  v('notes', 'Notes'),
  v('journal', 'Journal', 'PERSONAL'),
];

function mount(scopeVaultIds: string[], onScope = vi.fn()) {
  render(
    <ChatScopePill scopeVaultIds={scopeVaultIds} onScope={onScope} vaultList={VAULTS} t={t} />,
  );
  return onScope;
}

/** The middle segment, whatever it currently says. */
const focusSegment = () => screen.getByTitle('chat.scopeFocusTitle');

describe('the three segments', () => {
  it('federated and off are one click, and they close the picker', () => {
    const onScope = mount(['code']);
    fireEvent.click(screen.getByTitle('chat.scopeAllTitle'));
    expect(onScope).toHaveBeenCalledWith([]);
    fireEvent.click(screen.getByTitle('chat.scopeOffTitle'));
    expect(onScope).toHaveBeenCalledWith([SCOPE_OFF]);
  });

  it('names the single vault, and counts the rest', () => {
    mount(['code']);
    expect(focusSegment().textContent).toContain('Code');
    cleanup();
    mount(['code', 'notes']);
    // Two names do not fit a segment, and a truncated list would hide which
    // vaults answer — so the segment counts and the picker names.
    expect(focusSegment().textContent).toContain('chat.scopeMulti:2');
  });
});

describe('the picker', () => {
  it('stays open while several vaults are ticked', () => {
    // The whole point of the change: one row per click, panel still there.
    const onScope = mount([]);
    fireEvent.click(focusSegment());
    fireEvent.click(screen.getByText('Code'));
    expect(onScope).toHaveBeenCalledWith(['code']);
    // Still mounted: the next vault is one click away, not one re-open away.
    expect(screen.getByText('Notes')).toBeTruthy();
  });

  it('unfolds the family holding the current selection', () => {
    // PERSONAL is not the first family; a selection folded away reads as none.
    mount(['journal']);
    fireEvent.click(focusSegment());
    // The ticked ROW, not the segment — which also says "Journal" when one
    // vault is in scope, and would make this pass with the panel folded shut.
    expect(screen.getByRole('button', { pressed: true }).textContent).toContain('Journal');
    expect(screen.queryByText('Code')).toBeNull();
  });

  it('a folded family still says how many of its vaults are in scope', () => {
    mount(['code', 'journal']);
    fireEvent.click(focusSegment());
    // Both families open here (both hold a selection) — fold DEV back and its
    // heading must keep the count, or the scope looks smaller than it is.
    const devHeader = screen.getByText('DEV').closest('button');
    expect(devHeader).toBeTruthy();
    fireEvent.click(devHeader!);
    expect(screen.queryByText('Code')).toBeNull();
    expect(within(devHeader!).getByText('1')).toBeTruthy();
  });

  it('clearing goes back to federated, not to no-memory', () => {
    const onScope = mount(['code']);
    fireEvent.click(focusSegment());
    fireEvent.click(screen.getByText('chat.scopeClear'));
    expect(onScope).toHaveBeenCalledWith([]);
  });

  it('filters by name, accents folded, and says when nothing matches', () => {
    cleanup();
    const many = Array.from({ length: 9 }, (_, i) => v(`v${i}`, `Vault ${i}`));
    render(<ChatScopePill scopeVaultIds={[]} onScope={vi.fn()} vaultList={[...many, v('c', 'Créations')]} t={t} />);
    fireEvent.click(focusSegment());
    const box = screen.getByPlaceholderText('chat.scopeFilter');
    fireEvent.change(box, { target: { value: 'creat' } });
    expect(screen.getByText('Créations')).toBeTruthy();
    expect(screen.queryByText('Vault 0')).toBeNull();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('chat.scopeNoMatch')).toBeTruthy();
  });

  it('offers no filter box on a list short enough to read', () => {
    mount([]);
    fireEvent.click(focusSegment());
    expect(screen.queryByPlaceholderText('chat.scopeFilter')).toBeNull();
  });
});

// ── What « Tous » is allowed to claim ────────────────────────────────────────
// Federated does not mean every vault: the core skips the ones muted in the
// Vaults pad. Most of the time the projection turns that into a focus and this
// segment is idle — these are the two attentions no focus can hold, where the
// plain word would be a lie.
describe('the federated segment names the attention it cannot express', () => {
  const many = (n: number, state: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE') =>
    Array.from({ length: n }, (_, i) => v(`v${state}${i}`, `V${i}`, 'DEV', { state }));

  const mountWith = (list: ChatVaultEntry[], scope: string[] = []) => {
    render(<ChatScopePill scopeVaultIds={scope} onScope={vi.fn()} vaultList={list} t={t} />);
  };

  it('says « all » plainly when every vault answers', () => {
    mountWith(VAULTS);
    expect(screen.getByTitle('chat.scopeAllTitle')).toHaveTextContent('chat.scopeAll');
  });

  it('counts the silent ones when more answer than a scope may name', () => {
    // 13 answering + 2 muted: not expressible as a focus, so this segment is
    // the one on screen and it must not say « all ».
    mountWith([...many(13), ...many(2, 'SUSPENDED')]);
    expect(screen.getByTitle('chat.scopeAllButHint:2')).toHaveTextContent('chat.scopeAllBut:2');
  });

  it('says nobody answers rather than « all » when everything is muted', () => {
    mountWith(many(3, 'SUSPENDED'));
    expect(screen.getByTitle('chat.scopeNoneAnsweringHint')).toHaveTextContent('chat.scopeNoneAnswering');
  });

  it('stays plain while a focus is what is on screen', () => {
    // The segment then means "go back to everything", and it is not the one
    // describing the current state — the focus segment is.
    mountWith([...VAULTS.slice(0, 1), ...many(2, 'SUSPENDED')], ['code']);
    expect(screen.getByTitle('chat.scopeAllTitle')).toHaveTextContent('chat.scopeAll');
  });
});

describe('the AUTO position', () => {
  it('is one click, and hands the choice to the model', () => {
    const onScope = mount([]);
    fireEvent.click(screen.getByTitle('chat.scopeAutoTitle'));
    expect(onScope).toHaveBeenCalledWith([SCOPE_AUTO]);
  });

  it('opening the picker from AUTO and ticking a vault leaves AUTO', () => {
    const onScope = mount([SCOPE_AUTO]);
    fireEvent.click(focusSegment());
    fireEvent.click(screen.getByText('Code'));
    expect(onScope).toHaveBeenCalledWith(['code']);
  });
});

describe('the sub-vaults of a parent at once (« all COURS », doc 164 §5.0)', () => {
  const COURSE = [
    v('cours', 'COURS', 'RESEARCH', { parentId: null }),
    v('stats', 'Stats', 'RESEARCH', { parentId: 'cours' }),
    v('droit', 'Droit', 'RESEARCH', { parentId: 'cours' }),
  ];

  it('one press under the parent ticks its sub-vaults', () => {
    const onScope = vi.fn();
    render(<ChatScopePill scopeVaultIds={[]} onScope={onScope} vaultList={COURSE} t={t} />);
    fireEvent.click(focusSegment());
    fireEvent.click(screen.getByText('chat.scopeAllChildren:COURS,2'));
    expect(onScope).toHaveBeenCalledWith(['stats', 'droit']);
    // Only a parent gets the line.
    expect(screen.getAllByText(/^chat\.scopeAllChildren/)).toHaveLength(1);
  });

  it('🚨 more sub-vaults than a question can read: refused, and said', () => {
    const subjects = Array.from({ length: 13 }, (_, i) => v(`s${i}`, `S${i}`, 'RESEARCH', { parentId: 'cours' }));
    const onScope = vi.fn();
    render(<ChatScopePill scopeVaultIds={[]} onScope={onScope} vaultList={[COURSE[0]!, ...subjects]} t={t} />);
    fireEvent.click(focusSegment());
    const button = screen.getByText('chat.scopeAllChildren:COURS,13') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('chat.scopeGroupTooMany:13,12')).toBeTruthy();
  });
});

describe('[ORG-SERVER] the organisation server spaces (doc 271 §6.1)', () => {
  const ORG = [v('ORG:RH', 'Ressources humaines', 'ORG_SERVER', { orgServer: true, slug: 'ORG:RH' })];

  it('ticking a server space touches ONLY its own selection: the local scope and the attention stay', () => {
    const onScope = vi.fn();
    const onOrgScope = vi.fn();
    render(<ChatScopePill scopeVaultIds={[]} onScope={onScope} vaultList={VAULTS} orgSpaces={ORG} orgScopeIds={[]} onOrgScope={onOrgScope} t={t} />);
    fireEvent.click(focusSegment());
    // Unfold the family if the picker did not open it already.
    if (!screen.queryByText('Ressources humaines')) fireEvent.click(screen.getByText('orgServer.chatGroup'));
    fireEvent.click(screen.getByText('Ressources humaines'));
    expect(onOrgScope).toHaveBeenCalledWith(['ORG:RH']);
    expect(onScope).not.toHaveBeenCalled();
  });

  it('« all » counts the workstation only, and the chosen server spaces are said beside it', () => {
    render(<ChatScopePill scopeVaultIds={[]} onScope={vi.fn()} vaultList={VAULTS} orgSpaces={ORG} orgScopeIds={['ORG:RH']} onOrgScope={vi.fn()} t={t} />);
    expect(screen.getByTestId('chat-org-scope').textContent).toBe('orgServer.chatChosen:1');
    // The all-segment label is computed from the local list (3 vaults), never 4.
    expect(screen.getByTitle('chat.scopeAllTitle').textContent).not.toContain('4');
  });
});
