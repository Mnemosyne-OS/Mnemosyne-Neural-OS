// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * knowledgeFamily.dom.test — the Knowledge family of the vault lists
 * (doc 135 §6.6.5): first, shown even empty, and its button opens MnemoHub
 * on Memory Packs.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import VaultPadGroups from './VaultPadGroups';
import VaultManagerGroups from '../../settings/pages/vault/VaultManagerGroups';
import type { VaultNode, VaultManifest } from '../vaultTypes';
import { OPEN_HUB_EVENT, takePendingHubTab, openHub } from '../../../lib/hubDeepLink';

const manifest = (over: Partial<VaultManifest> = {}): VaultManifest => ({
  id: 'uuid-notes', displayName: 'Notes', type: 'CUSTOM', color: '#8e8e93',
  absolutePath: 'C:/vaults/notes', permissions: { protection: 'NORMAL' }, docWatchTargets: [],
  ...over,
} as VaultManifest);
const node = (m: VaultManifest): VaultNode => ({ manifest: m, children: [] } as unknown as VaultNode);

const t = (k: string) => k;

function renderPad(nodes: VaultNode[]) {
  return render(
    <VaultPadGroups
      nodes={nodes} weights={{}} expandedIds={new Set()} foldedGroups={new Set()}
      onToggleGroup={vi.fn()} onToggleExpand={vi.fn()} onToggleMute={vi.fn()} onSelect={vi.fn()}
      onLaunchApp={vi.fn()} metricsFor={() => []} memBytesFor={() => undefined}
      spineStatsByVault={{}} appNames={{}} selected={null} miniPad={false} flashId={null}
      appSandboxTint="rgba(124,77,255,1)" t={t}
    />,
  );
}

function renderSettings(nodes: VaultNode[]) {
  return render(
    <VaultManagerGroups
      nodes={nodes as never} weights={{}} expandedIds={new Set()} foldedGroups={new Set()}
      selected={null} memBytesById={{}} metricsFor={() => []} appNames={{}}
      onToggleGroup={vi.fn()} onToggleExpand={vi.fn()} onToggleMute={vi.fn()} onSelect={vi.fn()}
      flashId={null} t={t}
    />,
  );
}

const pack = manifest({
  id: 'uuid-pack', displayName: 'kp-mnemo-law-co',
  knowledgePack: { appId: 'mnemo-law', pack: 'co' },
} as Partial<VaultManifest>);

afterEach(() => { cleanup(); takePendingHubTab(); });

describe.each([
  ['the vault pad', renderPad],
  ['Settings › Vaults', renderSettings],
])('the Knowledge family in %s', (_host, renderHost) => {
  it('🚨 is shown even with no pack, first, with the way to fill it', () => {
    renderHost([node(manifest())]);
    const headings = screen.getAllByText(/^vaultWidget\.(sectionKnowledge|typeLabels\.CUSTOM)$/).map(el => el.textContent);
    expect(headings[0]).toBe('vaultWidget.sectionKnowledge');
    expect(screen.getByText('vaultWidget.knowledgeEmpty')).toBeTruthy();
    expect(screen.getByRole('button', { name: /vaultWidget\.addKnowledge/ })).toBeTruthy();
  });

  it('holds its packs, and still offers to add one without the empty line', () => {
    renderHost([node(manifest()), node(pack)]);
    expect(screen.queryByText('vaultWidget.knowledgeEmpty')).toBeNull();
    expect(screen.getByRole('button', { name: /vaultWidget\.addKnowledge/ })).toBeTruthy();
    expect(screen.queryByText('kp-mnemo-law-co')).toBeNull();
  });

  it('🚨 the button opens MnemoHub on Memory Packs', () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_HUB_EVENT, heard);
    renderHost([node(manifest())]);
    fireEvent.click(screen.getByRole('button', { name: /vaultWidget\.addKnowledge/ }));
    window.removeEventListener(OPEN_HUB_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(takePendingHubTab()).toBe('packs');
  });
});

// Main walls a pack out of « all »; the tile must say the same with the frame its
// sandbox sisters wear, or it reads as admitted memory (verification 06/10, finding 1).
describe('a pack tile', () => {
  it('🚨 wears the walled, dashed frame — a personal vault does not', () => {
    const { container } = renderPad([node(manifest()), node(pack)]);
    const tileOf = (id: string) => container.querySelector<HTMLElement>(`[data-tile="${id}"]`)!;
    expect(tileOf('uuid-pack').style.border).toContain('dashed');
    expect(tileOf('uuid-notes').style.border).not.toContain('dashed');
  });
});

describe('the pending Hub tab', () => {
  it('is read once, and opening the Hub with no tab leaves none', () => {
    openHub('packs');
    expect(takePendingHubTab()).toBe('packs');
    expect(takePendingHubTab()).toBeNull();
    openHub();
    expect(takePendingHubTab()).toBeNull();
  });
});

// 🎭 An unreadable or unplugged folder lists no pack: the family must not then
// say « no knowledge yet » over packs that exist (verification 06/10, finding 4).
describe('the Knowledge family over a folder nobody could read', () => {
  it.each([
    ['unreadable', 'vaultWidget.knowledgeUnreadable'],
    ['missing', 'vaultWidget.knowledgeMissing'],
  ] as const)('%s: says so instead of « no knowledge yet »', (state, key) => {
    render(
      <VaultPadGroups
        nodes={[node(manifest())]} weights={{}} expandedIds={new Set()} foldedGroups={new Set()}
        onToggleGroup={vi.fn()} onToggleExpand={vi.fn()} onToggleMute={vi.fn()} onSelect={vi.fn()}
        onLaunchApp={vi.fn()} metricsFor={() => []} memBytesFor={() => undefined}
        spineStatsByVault={{}} appNames={{}} selected={null} miniPad={false} flashId={null}
        appSandboxTint="rgba(124,77,255,1)" knowledgeState={state} t={t}
      />,
    );
    expect(screen.getByText(key)).toBeTruthy();
    expect(screen.queryByText('vaultWidget.knowledgeEmpty')).toBeNull();
  });
});
