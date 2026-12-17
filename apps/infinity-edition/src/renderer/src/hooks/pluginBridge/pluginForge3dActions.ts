// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginForge3dActions.ts — what a cartridge reaches of Forge 3D's model (doc 235 §5).
 *
 *   forge3d.status    the model's state, to say « download it in Settings › Video ».
 *   forge3d.generate  STREAMED (sdk.stream): payload { prompt }; each chunk is
 *                     the JSON `{ thought, answer, tokens }` of one batch; the
 *                     terminal data is the answer's end (Forge3dDoneView).
 *
 * Both need `model:infer`: generating spends the machine's card for minutes,
 * the same trust as asking the chat's model. There is NO download action:
 * a cartridge never starts one (rule of 2026-10-09, `splat:download`); it opens
 * Settings › Video with `settings.open`, where the person downloads.
 *
 * The request id is made here, never taken from the payload: the deltas of
 * main are matched on it, so a cartridge cannot read another one's stream.
 *
 * @module hooks/pluginBridge/pluginForge3dActions
 */
import type { ActionConfig } from './pluginBridgeTypes';
import { withIpcTimeout } from '../../lib/ipcTimeout';

let sequence = 0;
function newRequestId(pluginId: string): string {
  sequence += 1;
  return `${pluginId.slice(-40)}:${Date.now().toString(36)}:${sequence}:${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The Forge 3D actions a cartridge can call: the model's status and a streamed generation.
 * Both ask for `model:infer`. No action here downloads the Forge 3D model.
 */
export const forge3dActions: Record<string, ActionConfig> = {
  // Forge 3D's local model: supported, installed, busy, and the bytes a download would fetch (it happens in Settings › Video).
  'forge3d.status': {
    permission: 'model:infer',
    handler: async () => {
      const res = await withIpcTimeout(window.mnemo.forge3d.status(), 'forge3d.status');
      if (!res?.success || !res.data) throw new Error(res?.error || 'FORGE_STATUS_FAILED');
      return res.data;
    },
  },
  // A sentence → a Three.js page by GLB-3D-Coder 4B, STREAMED (sdk.stream): chunks `{ thought, answer, tokens }`, then the answer's end. One at a time.
  'forge3d.generate': {
    permission: 'model:infer',
    handler: async ({ pluginId, payload, sendChunk, signal }) => {
      if (!sendChunk) throw new Error('FORGE_NEEDS_STREAM: call forge3d.generate with sdk.stream');
      const prompt = typeof payload?.prompt === 'string' ? payload.prompt : '';
      if (!prompt.trim()) throw new Error('FORGE_BAD_PROMPT');
      // Stopped before it started: main is never asked (a cancel sent first
      // would find nothing to stop, and the generation would then run whole).
      if (signal?.aborted) throw new Error('FORGE_STOPPED');
      const requestId = newRequestId(pluginId);
      const off = window.mnemo.forge3d.onDelta((d) => {
        if (d.requestId !== requestId) return;
        sendChunk(JSON.stringify({ thought: d.thought, answer: d.answer, tokens: d.tokens }));
      });
      const onAbort = () => {
        void window.mnemo.forge3d.cancel(requestId).catch((err: unknown) => console.error('[forge3d] cancel failed', err));
      };
      signal?.addEventListener('abort', onAbort);
      try {
        // No fixed deadline here: an answer takes minutes. Main ends a wedged
        // one (3 min without a token) and a runaway one (60 min).
        const res = await window.mnemo.forge3d.generate(requestId, prompt);
        if (!res?.success) throw new Error(res?.error || 'FORGE_FAILED');
        return res.data;
      } finally {
        off();
        signal?.removeEventListener('abort', onAbort);
      }
    },
  },
};
