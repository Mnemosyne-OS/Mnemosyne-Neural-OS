// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatLiveConfig — the two settings the chat must follow WHILE it is open:
 * the web-search configuration and the assistant's personality.
 *
 * Both re-read on change rather than at mount, and that is the point: adopting
 * an archetype in Settings › Soul, or pasting a Jina key, has to take effect in
 * a conversation already on screen. Reopening the widget to pick up a setting
 * is the bug this shape exists to prevent.
 *
 * `webProvider` is null rather than a default when the config could not be
 * read: reporting SearXNG for an unread config sends the human hunting for a
 * Docker daemon that has nothing to do with their problem.
 */
import { useState, useEffect } from 'react';

export function useChatLiveConfig() {
  const [webConfigured, setWebConfigured] = useState(false);
  /** Which web provider is selected — SearXNG needs Docker, Jina does not. */
  const [webProvider, setWebProvider] = useState<string | null>(null);
  /** The user's own Auto-mode trigger words (Settings → Web → Pro mode). */
  const [triggerWords, setTriggerWords] = useState<string[]>([]);
  /** Active personality block — '' when no soul is set or it is switched off. */
  const [personaBlock, setPersonaBlock] = useState('');

  // chat's life — the feature looked broken exactly when it had just been configured.
  useEffect(() => {
    /** Jina Search needs a (free) API key; SearXNG an instance URL; Hermes the
     *  person's recorded agreement (its install is checked by the prereq notice). */
    const isReady = (d?: { enabled: boolean; provider: string; searxngUrl: string; jinaApiKey?: string; hermesConsentAt?: string | null }): boolean =>
      !!d?.enabled && (
        d.provider === 'jina' ? !!d.jinaApiKey
          : d.provider === 'hermes' ? !!d.hermesConsentAt
          : !!d.searxngUrl
      );

    let alive = true;
    const apply = (d?: { enabled: boolean; provider: string; searxngUrl: string; triggerWords?: string[]; jinaApiKey?: string; hermesConsentAt?: string | null }): void => {
      setWebConfigured(isReady(d));
      setTriggerWords(d?.triggerWords ?? []);
      // null, not a default: an unread config must not be reported as SearXNG and
      // send the user hunting for a Docker daemon that has nothing to do with it.
      setWebProvider(d?.provider ?? null);
    };

    window.mnemo.web.getConfig()
      .then(r => { if (alive) apply(r?.success ? r.data : undefined); })
      .catch(() => { if (alive) apply(undefined); });

    const off = window.mnemo.web.onConfigChanged(cfg => { if (alive) apply(cfg); });
    return () => { alive = false; off(); };
  }, []);

  // The assistant's personality (Settings → Soul). Re-read on every change so adopting
  // an archetype takes effect in an open chat, without reopening it.
  useEffect(() => {
    let alive = true;
    const apply = (cfg?: { personaBlock?: string }): void => setPersonaBlock(cfg?.personaBlock ?? '');

    window.mnemo.soul.get()
      .then(r => { if (alive) apply(r?.success ? r.data : undefined); })
      .catch(() => { if (alive) apply(undefined); });

    const off = window.mnemo.soul.onChanged(cfg => { if (alive) apply(cfg); });
    return () => { alive = false; off(); };
  }, []);

  return { webConfigured, webProvider, triggerWords, personaBlock };
}
