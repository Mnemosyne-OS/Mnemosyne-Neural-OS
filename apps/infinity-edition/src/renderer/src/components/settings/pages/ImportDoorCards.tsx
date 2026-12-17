// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImportDoorCards — the ways content comes into memory, side by side on
 * Settings › Vaults › Import (2026-10-23).
 *
 * The tab showed AFFiNE alone, so the other doors read as gone: an Obsidian
 * vault, a conversation export and a folder of notes all had a way in, each in
 * a different place. One card per door, each opening the real thing:
 *
 *   ✦ Obsidian      — a folder LINKED to a vault: it stays where it is and is
 *                     watched (LinkFolderSection, shared with Settings › Connectors).
 *   ✦ Conversations — the chat-import window (doc 118 §11).
 *   ✦ Notes         — the Notes window, whose ribbon COPIES a folder into it.
 *
 * Nothing here imports anything by itself: every card opens the surface that
 * already does it, so there is one import path per door and no second copy.
 *
 * @module settings/pages/ImportDoorCards
 */
import { useI18n } from '../../../i18n/useI18n';
import { SettingsCard } from '../SettingsCard';
import { panelBtn } from '../panelStyles';
import { requestVoiceAction } from '../../../lib/keybindings';
import LinkFolderSection from './LinkFolderSection';
import type { VaultTreeNode } from './vault/vaultTypes';

const hint: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };
const row: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };

interface ImportDoorCardsProps {
  /** The vault tree the page already holds (VaultManager's scan). */
  nodes: VaultTreeNode[];
  /** A folder was linked: the page re-reads its tree. */
  onLinked: () => void;
}

export default function ImportDoorCards({ nodes, onLinked }: ImportDoorCardsProps) {
  const { t } = useI18n();
  const conversationsTitle = t('chatImport.title');
  const notesTitle = t('notes.widgetTitle');

  return (
    <>
      <SettingsCard title={t('importDoors.obsidian.title')}>
        <p style={hint}>{t('importDoors.obsidian.hint')}</p>
        {/* The one « link a folder » brick, shared with Settings › Connectors. */}
        <LinkFolderSection nodes={nodes} onLinked={onLinked} />
      </SettingsCard>

      {/* The windows are named by their OWN title keys, and the Notes button by
          its own label: these cards follow them if they are renamed. */}
      <SettingsCard title={conversationsTitle}>
        <p style={hint}>{t('importDoors.conversations.hint')}</p>
        <div style={row}>
          <button type="button" style={panelBtn} onClick={() => requestVoiceAction('chat-import', { open: true })}>
            {t('importDoors.openWindow', { window: conversationsTitle })}
          </button>
        </div>
      </SettingsCard>

      <SettingsCard title={notesTitle}>
        <p style={hint}>{t('importDoors.notes.hint', { window: notesTitle })}</p>
        <p style={hint}>{t('importDoors.notes.where', { window: notesTitle, label: t('notes.importVault') })}</p>
        <div style={row}>
          <button type="button" style={panelBtn} onClick={() => requestVoiceAction('notes', { open: true })}>
            {t('importDoors.openWindow', { window: notesTitle })}
          </button>
        </div>
      </SettingsCard>

    </>
  );
}
