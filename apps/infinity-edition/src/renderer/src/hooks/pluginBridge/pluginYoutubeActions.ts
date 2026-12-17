// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * YouTube actions (doc 151): what a cartridge needs to search YouTube with the
 * person's own API key, read the person's own channel with their Google
 * sign-in, reply to a comment and upload a video.
 *
 * Two permissions, two doors:
 * - `youtube:search` — public data with the person's key (search only).
 * - `youtube:account` — the person's channel with their sign-in (A6, reopened
 *   2026-10-13). The services are FIXED here (`['youtube']`): a cartridge
 *   never chooses an OAuth scope.
 *
 * 🚨 Everything that changes a credential or puts something ONLINE (a reply,
 * an upload) requires the cartridge's frame to have the focus
 * (`NOT_FROM_A_GESTURE`). A voice or an agent can prepare a draft in the
 * cartridge, never send it: the orb's steps run while the focus is elsewhere.
 * Reads and searches need no gesture — that is what makes them reachable by
 * voice — and a search is spaced (`TOO_SOON`) so a loop cannot burn the
 * person's daily quota (100 units a search, 10 000 a day).
 *
 * The app id is always the bridge's trusted `pluginId`, never the payload.
 *
 * 🪤 This file is READ AS TEXT by scripts/generate-cartridge-actions.mjs and by
 * cartridgeActionsDrift.test.ts. Run `pnpm actions` after any change here.
 */
import type { ActionConfig } from './pluginBridgeTypes';
import { withIpcTimeout } from '../../lib/ipcTimeout';

function unwrap<T>(res: { success: boolean; data?: T; error?: string }, what: string): T {
  if (!res?.success) throw new Error(res?.error || `${what} failed`);
  return res.data as T;
}

/** The consent screen waits for the person; main gives up at 5 min. */
const CONNECT_TIMEOUT_MS = 6 * 60_000;
/** Two calls (channel + list) bounded at 15 s each in main. */
const ACCOUNT_TIMEOUT_MS = 35_000;
/** Spacing between two searches of one cartridge. */
export const SEARCH_SPACING_MS = 1500;

const lastSearch = new Map<string, number>();
/** Tests only. */
export function __resetYoutubeSpacingForTests(): void {
  lastSearch.clear();
}

/** The connector's own error words → the codes the cartridge has sentences for. */
export function connectCode(error: string | undefined): string {
  const e = error ?? '';
  if (e === 'GOOGLE_NO_CLIENT') return 'NO_CLIENT';
  if (e === 'GOOGLE_CONSENT_TIMEOUT') return 'CONSENT_TIMEOUT';
  if (e.startsWith('GOOGLE_CONSENT_') || e === 'GOOGLE_STATE_MISMATCH') return 'CONSENT_REFUSED';
  if (e === 'ENCRYPTION_UNAVAILABLE' || e === 'NETWORK_OFFLINE') return e;
  return 'CONNECT_FAILED';
}

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

export const youtubeActions: Record<string, ActionConfig> = {
  // ── Public search with the person's own API key ─────────────────────
  // Whether the person's YouTube API key is stored, when, and how it is sealed. Never the key.
  'youtube.keyState': {
    permission: 'youtube:search',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.youtube.keyState(), 'youtube.keyState'), 'youtube.keyState'),
  },
  // The API key, typed once in the cartridge and sealed in main. Rejects with
  // EMPTY · HAS_WHITESPACE · LOOKS_LIKE_URL · TOO_LONG · SEAL_REFUSED. Requires the frame to have focus.
  'youtube.setKey': {
    permission: 'youtube:search',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.youtube.setKey({ key: str(payload?.key, 300) }), 'youtube.setKey'), 'youtube.setKey');
    },
  },
  // Deletes the sealed API key. Requires the frame to have focus.
  'youtube.removeKey': {
    permission: 'youtube:search',
    handler: async ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.youtube.removeKey(), 'youtube.removeKey'), 'youtube.removeKey');
    },
  },
  // Public, embeddable YouTube videos for a few words (`live: true` for live
  // streams only), with the person's key. 100 quota units a call: at most one
  // every 1.5 s per cartridge (TOO_SOON). KEY_MISSING · KEY_REFUSED · QUOTA_EXCEEDED · …
  'youtube.search': {
    permission: 'youtube:search',
    handler: async ({ pluginId, payload }) => {
      const query = str(payload?.query, 200).trim();
      if (!query) throw new Error('EMPTY_QUERY');
      const now = Date.now();
      if (now - (lastSearch.get(pluginId) ?? 0) < SEARCH_SPACING_MS) throw new Error('TOO_SOON');
      lastSearch.set(pluginId, now);
      const maxResults = typeof payload?.maxResults === 'number' ? payload.maxResults : undefined;
      return unwrap(await withIpcTimeout(window.mnemo.youtube.search({ query, live: payload?.live === true, ...(maxResults ? { maxResults } : {}) }), 'youtube.search'), 'youtube.search');
    },
  },

  // ── The person's own channel, with their Google sign-in ─────────────
  // What the cartridge may know of the sign-in: a client is set, the account is
  // connected, and which YouTube calls its scopes allow. Never an email, a token or the secret.
  'youtube.accountState': {
    permission: 'youtube:account',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.youtube.accountState(), 'youtube.accountState'), 'youtube.accountState'),
  },
  // The OAuth client (id + secret) the person made in their own Google Cloud
  // project, sealed in main. BAD_CLIENT · ENCRYPTION_UNAVAILABLE. Requires the frame to have focus.
  'youtube.setClient': {
    permission: 'youtube:account',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 300).trim();
      const secret = str(payload?.secret, 300).trim();
      const res = await withIpcTimeout(window.mnemo.google.setClient({ id, secret }), 'youtube.setClient');
      if (!res?.success) throw new Error(res?.error || 'CLIENT_NOT_PERSISTED');
      return unwrap(await withIpcTimeout(window.mnemo.youtube.accountState(), 'youtube.accountState'), 'youtube.accountState');
    },
  },
  // Opens Google's consent page in the browser for the three YouTube scopes and
  // waits for the person (5 min). NO_CLIENT · CONSENT_REFUSED · CONSENT_TIMEOUT · CONNECT_FAILED. Requires the frame to have focus.
  'youtube.connect': {
    permission: 'youtube:account',
    handler: async ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const res = await withIpcTimeout(window.mnemo.google.connect({ services: ['youtube'] }), 'youtube.connect', CONNECT_TIMEOUT_MS);
      if (!res?.success) throw new Error(connectCode(res?.error));
      return unwrap(await withIpcTimeout(window.mnemo.youtube.accountState(), 'youtube.accountState'), 'youtube.accountState');
    },
  },
  // Signs YouTube's Google connection out (the Agenda's stays). Requires the frame to have focus.
  'youtube.disconnect': {
    permission: 'youtube:account',
    handler: async ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const res = await withIpcTimeout(window.mnemo.google.disconnect({ services: ['youtube'] }), 'youtube.disconnect', 30_000);
      if (!res?.success) throw new Error(res?.error || 'DISCONNECT_FAILED');
      return unwrap(await withIpcTimeout(window.mnemo.youtube.accountState(), 'youtube.accountState'), 'youtube.accountState');
    },
  },
  // The person's channel: title, picture, subscribers (null when hidden), views, video count.
  'youtube.channel': {
    permission: 'youtube:account',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.youtube.channel(), 'youtube.channel', ACCOUNT_TIMEOUT_MS), 'youtube.channel'),
  },
  // The person's latest 25 uploads with privacy, views, likes and comment counts (null = not shown).
  'youtube.videos': {
    permission: 'youtube:account',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.youtube.videos(), 'youtube.videos', ACCOUNT_TIMEOUT_MS), 'youtube.videos'),
  },
  // The person's own YouTube playlists (up to 50).
  'youtube.playlists': {
    permission: 'youtube:account',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.youtube.playlists(), 'youtube.playlists', ACCOUNT_TIMEOUT_MS), 'youtube.playlists'),
  },
  // The latest 30 comment threads on the person's channel, newest first, with their replies.
  'youtube.comments': {
    permission: 'youtube:account',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.youtube.comments(), 'youtube.comments', ACCOUNT_TIMEOUT_MS), 'youtube.comments'),
  },
  // Posts ONE reply under one comment thread of the person's channel.
  // Only from a click in the frame: a voice or an agent drafts, the person sends.
  'youtube.reply': {
    permission: 'youtube:account',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const threadId = str(payload?.threadId, 200);
      const text = str(payload?.text, 5000);
      return unwrap(await withIpcTimeout(window.mnemo.youtube.reply({ threadId, text }), 'youtube.reply'), 'youtube.reply');
    },
  },
  // Asks the person to pick a video file in the system's own dialog; the
  // cartridge gets an id, a name and a size, never the path. Requires the frame to have focus.
  'youtube.pickVideo': {
    permission: 'youtube:account',
    handler: async ({ pluginId, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      // No deadline: the dialog stays open as long as the person is choosing.
      return unwrap(await window.mnemo.youtube.pickVideo({ pluginId }), 'youtube.pickVideo');
    },
  },
  // Starts sending a picked video to the person's channel, ALWAYS private (YouTube
  // keeps API uploads private until Google audits the app). Answers a job at
  // once; follow it with youtube.uploadStatus. Only from a click in the frame.
  'youtube.upload': {
    permission: 'youtube:account',
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const tags = Array.isArray(payload?.tags) ? (payload.tags as unknown[]).filter((t): t is string => typeof t === 'string').slice(0, 30) : [];
      return unwrap(await withIpcTimeout(window.mnemo.youtube.upload({
        pluginId,
        fileId: str(payload?.fileId, 100),
        title: str(payload?.title, 100),
        description: str(payload?.description, 5000),
        tags,
        madeForKids: payload?.madeForKids as boolean,
      }), 'youtube.upload'), 'youtube.upload');
    },
  },
  // An upload THIS cartridge started: bytes Google confirmed, state, and the privacy YouTube answered.
  'youtube.uploadStatus': {
    permission: 'youtube:account',
    handler: async ({ pluginId, payload }) => unwrap(await withIpcTimeout(window.mnemo.youtube.uploadStatus({ pluginId, jobId: str(payload?.jobId, 100) }), 'youtube.uploadStatus'), 'youtube.uploadStatus'),
  },
  // Stops an upload THIS cartridge started; nothing is published by a stopped upload.
  'youtube.uploadCancel': {
    permission: 'youtube:account',
    handler: async ({ pluginId, payload }) => unwrap(await withIpcTimeout(window.mnemo.youtube.uploadCancel({ pluginId, jobId: str(payload?.jobId, 100) }), 'youtube.uploadCancel'), 'youtube.uploadCancel'),
  },
};
