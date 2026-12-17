// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * settingsDeepLink — which part of a link the container leaves for the page.
 */
import { describe, it, expect } from 'vitest';
import { linkHasPayload, modelLinkSettings } from './settingsDeepLink';

describe('linkHasPayload', () => {
  it('keeps a tab for the pages that read one', () => {
    expect(linkHasPayload({ page: 'api', tab: 'keys' })).toBe(true);
    expect(linkHasPayload({ page: 'gestures', tab: 'camera' })).toBe(true);
    // The recorder's « Ma voix » button lands on Settings › Voice › Ma voix.
    expect(linkHasPayload({ page: 'voice', tab: 'voiceprint' })).toBe(true);
    // An install door lands on Settings › Video › Editing (NVIDIA is its other tab).
    expect(linkHasPayload({ page: 'video', tab: 'editing' })).toBe(true);
    // Settings › Connectors sends its folder tiles to Vaults › Import (2026-11-03):
    // Vaults now reads the tab, so the link keeps it.
    expect(linkHasPayload({ page: 'vaults', tab: 'import' })).toBe(true);
  });

  it('keeps the Spine Studio vault for the studio, so the offer card lands on « sort for me » (doc 213, review F3)', () => {
    expect(linkHasPayload({ page: 'spineStudio', vaultId: 'v1' })).toBe(true);
    // Without a vault the link is the page alone: the container serves it.
    expect(linkHasPayload({ page: 'spineStudio' })).toBe(false);
    // A vaultId aimed at another page is not that page's payload.
    expect(linkHasPayload({ page: 'ocr', vaultId: 'v1' })).toBe(false);
  });

  it('keeps a Hugging Face model link for Settings › Intelligence, and only there', () => {
    const modelLink = { repo: 'owner/repo', file: 'm.gguf', source: 'owner/repo/m.gguf' };
    expect(modelLinkSettings(modelLink)).toEqual({ page: 'api', tab: 'model', modelLink });
    // Without its tab the link must still reach ApiSettings, which prefills the form.
    expect(linkHasPayload({ page: 'api', modelLink })).toBe(true);
    expect(linkHasPayload({ page: 'ocr', modelLink })).toBe(false);
  });

  it('keeps a local model to select for Settings › Intelligence, and only there (chat credit doors)', () => {
    // Cleared by the container, the chat's « local model » door would open the
    // page on whatever model was there before.
    expect(linkHasPayload({ page: 'api', tab: 'model', localModel: 'qwen35-2b-q4' })).toBe(true);
    expect(linkHasPayload({ page: 'api', localModel: 'qwen35-2b-q4' })).toBe(true);
    expect(linkHasPayload({ page: 'ocr', localModel: 'qwen35-2b-q4' })).toBe(false);
  });

  it('🚨 does not keep a tab no page will read (it would steer the next opening)', () => {
    expect(linkHasPayload({ page: 'ocr', tab: 'anything' })).toBe(false);
  });

  it('keeps the Security tab for Backup, which reads it (2026-11-14, cartridge-prose-pointers-no-links)', () => {
    expect(linkHasPayload({ page: 'backup', tab: 'security' })).toBe(true);
    // Notifications has no tab: the container serves the page alone (TODO-1).
    expect(linkHasPayload({ page: 'notifications' })).toBe(false);
  });

  it('keeps the vault payloads, and nothing else', () => {
    expect(linkHasPayload({ page: 'vaults', vaultPath: 'C:/v' })).toBe(true);
    expect(linkHasPayload({ page: 'vaults', rebuildAll: true })).toBe(true);
    expect(linkHasPayload({ page: 'ocr' })).toBe(false);
  });
});
