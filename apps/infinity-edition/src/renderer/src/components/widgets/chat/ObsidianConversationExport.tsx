// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ObsidianConversationExport — the whole conversation summarised into one note
 * of an Obsidian vault (doc 174 §20), at the end of the chat's action line.
 *
 * Same button as an answer's (vault list, outcome in words, open in Obsidian),
 * another exporter: main reads the SAVED conversation and makes one model call.
 * Nothing is drawn for who did not declare Obsidian at onboarding, nor while an
 * answer is still arriving (the conversation on disk is not finished).
 *
 * @module components/widgets/chat/ObsidianConversationExport
 */
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { ObsidianExportButton } from './ObsidianExportButton';
import { useObsidianVaults, type ObsidianVault } from './obsidianVaults';

/** Main gives the model 90 s; the window waits a little longer than that. */
const SUMMARY_WAIT_MS = 100_000;

export function ObsidianConversationExport({ conversationId, streaming }: { conversationId: string; streaming: boolean }): JSX.Element | null {
  const { t } = useI18n();
  const vaults = useObsidianVaults();
  if (streaming || !conversationId || vaults.length === 0) return null;
  const exporter = (vault: ObsidianVault) => withIpcTimeout(
    window.mnemo.obsidian.exportConversation({ vault: vault.path, conversationId, cutNotice: t('chat.obsidianConversationCut') }),
    'obsidian.exportConversation',
    SUMMARY_WAIT_MS,
  );
  return (
    <span data-testid="chat-obsidian-conversation" style={{ flex: '0 0 auto', display: 'inline-flex' }}>
      <ObsidianExportButton vaults={vaults} visible exporter={exporter} label={t('chat.obsidianConversation')} />
    </span>
  );
}
