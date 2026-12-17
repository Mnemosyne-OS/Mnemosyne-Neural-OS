// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Copy text to the clipboard, three ways, best first.
 *
 * `navigator.clipboard.writeText` throws "Write permission denied" in this
 * renderer whenever the window lacks focus, and it does it by REJECTING a
 * promise — so a button wired straight to it does nothing and says nothing.
 * That has now been found in the field three times: the gallery's path copy
 * (2026-08-24), then the studio's prompt copy and the encryption recovery
 * phrase (2026-08-28), which is the worst possible place for a button that
 * quietly fails.
 *
 * So the host goes FIRST: `dialog:copyText` is Electron's own clipboard module
 * in the main process, with no focus gate and no permission prompt. The two web
 * paths stay underneath for a renderer running outside the host, and because a
 * fallback that is never needed costs nothing.
 *
 * Returns whether the copy actually succeeded — callers must gate any "Copied!"
 * feedback on this. Claiming success on a private key that never reached the
 * clipboard is how someone loses one.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    const res = await window.mnemo?.dialog?.copyText?.(text);
    if (res?.success) return true;
  } catch (err) {
    // No host, or the channel is gone: the web paths below still stand.
    console.warn('[clipboard] host copy unavailable:', err);
  }

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Async API denied — fall through to the execCommand path below.
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (err) {
    console.error('[clipboard] copy failed:', err);
    return false;
  }
}
