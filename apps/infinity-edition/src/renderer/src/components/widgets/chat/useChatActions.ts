// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatActions — the three things you can do WITH a conversation, as opposed
 * to inside it: save a reply into a vault, vectorize the conversation, and
 * extract durable facts from it.
 *
 * They share one trait that is why they sit together: each one WRITES to
 * memory, so each is explicit and human-triggered. None of them ever runs on
 * its own — an automatic write is the one thing memory must not do behind the
 * human's back.
 *
 * Lifted out of ChatWidget unchanged.
 */
import { useState, useCallback } from 'react';
import type { Message, ChatVaultEntry } from './chatTypes';

/** A reply waiting in the save dialog, with the vaults it may go to. */
export interface SaveDraft {
  content: string;
  targets: ChatVaultEntry[];
  defaultVaultId: string;
  defaultFilename: string;
}

/** The vaults a reply may be saved into: active ones, Memory Packs excluded (public knowledge, not the person's notes). */
export function saveTargets(vaults: ChatVaultEntry[]): ChatVaultEntry[] {
  return vaults.filter(v => v.state === 'ACTIVE' && !v.knowledgePack);
}

export interface UseChatActionsParams {
  vaultList: ChatVaultEntry[];
  /** The vault the conversation writes to ('disabled' = none chosen). */
  targetVaultId: string;
  convId: string;
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  isVectorizing: boolean;
  setIsVectorizing: (v: boolean) => void;
  isExtractingFacts: boolean;
  setIsExtractingFacts: (v: boolean) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export function useChatActions(p: UseChatActionsParams) {
  const {
    vaultList, targetVaultId, convId, messages, setMessages,
    isVectorizing, setIsVectorizing, isExtractingFacts, setIsExtractingFacts, t,
  } = p;

  const [saveDraft, setSaveDraft] = useState<SaveDraft | null>(null);
  const saveToVault = useCallback((content: string) => {
    // Every vault the person can write a note into, so the dialog can offer them
    // all: the conversation's vault is only the preselection.
    const targets = saveTargets(vaultList);
    const preferred = targets.find(v => v.id === targetVaultId)?.id ?? targets[0]?.id;
    if (!preferred) {
      setMessages(prev => [...prev, { role: 'mnemosyne', content: t('chat.saveNoVault'), error: true }]);
      return;
    }
    setSaveDraft({
      content, targets, defaultVaultId: preferred,
      defaultFilename: `note-${new Date().toISOString().slice(0, 10)}`,
    });
  }, [vaultList, targetVaultId, t, setMessages]);

  const cancelSave = useCallback(() => setSaveDraft(null), []);

  const confirmSave = useCallback(async (values: { vaultId: string; subdir: string; filename: string }) => {
    const content = saveDraft?.content;
    setSaveDraft(null);
    if (content === undefined) return;
    try {
      const res = await window.mnemo.capability.run('write_note_to_vault', {
        vaultId: values.vaultId, subdir: values.subdir, filename: values.filename, content,
      });
      if (res?.success && res.data) {
        const { path } = res.data as { path: string };
        // Render as a markdown file:// link so clicking opens it in the Notes app.
        const normalized = path.replace(/\\/g, '/');
        const fileName = normalized.split('/').pop() || normalized;
        const link = `[${fileName}](file://${normalized})`;
        setMessages(prev => [...prev, { role: 'mnemosyne', content: t('chat.saveOk').replace('{path}', link) }]);
      } else {
        setMessages(prev => [...prev, { role: 'mnemosyne', content: t('chat.saveFailed').replace('{error}', res?.error ?? ''), error: true }]);
      }
    } catch (e) {
      setMessages(prev => [...prev, { role: 'mnemosyne', content: t('chat.saveFailed').replace('{error}', e instanceof Error ? e.message : String(e)), error: true }]);
    }
  }, [saveDraft, t, setMessages]);


  // Manual "vectorize now" — an empty target routes to the Conversations vault.
  const onVectorizeNow = useCallback(async () => {
    if (isVectorizing) return;
    if (!messages.some(m => m.role === 'user')) return;
    setIsVectorizing(true);
    try {
      const res = await window.mnemo.conversation.vectorize(convId, targetVaultId);
      if (!res.success) console.error('[CHAT] Vectorization failed:', res.error);
    } catch (err) { console.error('[CHAT] Vectorization error:', err); }
    finally { setIsVectorizing(false); }
  }, [isVectorizing, messages, convId, targetVaultId, setIsVectorizing]);

  // [CONV-FACTS] Extract durable facts into atomic PROFILE memories. Force: an
  // explicit click means "re-extract now", even if unchanged.
  const onExtractFacts = useCallback(async () => {
    if (isExtractingFacts) return;
    if (!messages.some(m => m.role === 'user')) return;
    setIsExtractingFacts(true);
    try {
      const res = await window.mnemo.conversation.extractFacts(convId, targetVaultId, true);
      if (!res.success) console.error('[CHAT] Fact extraction failed:', res.error);
    } catch (err) { console.error('[CHAT] Fact extraction error:', err); }
    finally { setIsExtractingFacts(false); }
  }, [isExtractingFacts, messages, convId, targetVaultId, setIsExtractingFacts]);

  return { saveDraft, saveToVault, confirmSave, cancelSave, onVectorizeNow, onExtractFacts };
}
