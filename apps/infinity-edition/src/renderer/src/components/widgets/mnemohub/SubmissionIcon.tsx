// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SubmissionIcon — the icon box on a creator-submission card/detail.
 *
 * A submission record only stores the EMOJI picked in the form (the embedded
 * icon reaches the signed catalog at publish time, from the local manifest).
 * But when the app is installed/dev-linked on THIS machine and declares an
 * embedded icon, showing the puzzle emoji reads as "wrong icon" to the
 * creator — so we do the same `getInstalled → iconUrl` detection the submit
 * form does and render the real logo, emoji as fallback.
 *
 * @module widgets/mnemohub/SubmissionIcon
 */
import { useEffect, useState } from 'react';

/** One shared lookup for every card on screen, refreshed after a short TTL so
 *  live manifest edits (the host re-reads dev manifests) show up on reopen. */
const TTL_MS = 10_000;
let cache: { at: number; inflight: Promise<Map<string, string>> } | null = null;

async function fetchIconMap(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const res = await window.mnemo.plugins.getInstalled();
  if (res.success && res.plugins) {
    for (const p of res.plugins) {
      if (p.iconUrl) map.set(p.id, p.iconUrl);
    }
  }
  return map;
}

function getIconMap(): Promise<Map<string, string>> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    cache = { at: Date.now(), inflight: fetchIconMap() };
  }
  return cache.inflight;
}

/** The app's embedded icon data-URI, or null while loading / when it has none. */
function useEmbeddedIcon(appId: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getIconMap()
      .then((map) => { if (active) setUrl(map.get(appId) ?? null); })
      .catch((err) => { console.error('[SubmissionIcon] getInstalled lookup failed:', err); });
    return () => { active = false; };
  }, [appId]);
  return url;
}

export function SubmissionIcon({ appId, emoji, size, fontSize }: {
  appId: string;
  /** The emoji stored on the submission — the fallback when no embedded icon. */
  emoji: string;
  size: number;
  fontSize: string;
}) {
  const url = useEmbeddedIcon(appId);
  return (
    <div style={{ width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size * 0.22)}px`, background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize, flexShrink: 0, overflow: 'hidden' }}>
      {url ? <img src={url} alt="" style={{ width: '74%', height: '74%', objectFit: 'contain' }} /> : emoji}
    </div>
  );
}
