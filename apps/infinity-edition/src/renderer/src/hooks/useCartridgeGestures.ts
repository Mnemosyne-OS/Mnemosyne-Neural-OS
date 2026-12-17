// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeGestures — the host half of `sdk.onGestures` (doc 106 §32,
 * lot 1): a cartridge asks for the hand gestures, the host checks, then
 * forwards the ones it declared while its window is in front.
 *
 * The cartridge posts `MNEMO_GESTURE_SUBSCRIBE`. The host then:
 *  1. reads the cartridge's manifest: `gesture:receive` in `permissions` and
 *     a valid `gestures.takes` (validateTakes), or it refuses and says why;
 *  2. asks the person through the permission gateway, once
 *     (`plugins.verifyPermission`, the native dialog);
 *  3. registers the window as a gesture client (gestureClients.ts) and
 *     answers `MNEMO_GESTURE_READY` with what it will send.
 *
 * Each gesture then travels as `MNEMO_GESTURE`, to this iframe only, with
 * the subscription's id. The cartridge never sees the camera nor the hand.
 *
 * A reload of the cartridge document, an unsubscribe, or the window closing
 * removes the client: a document that did not ask again receives nothing.
 *
 * @module hooks/useCartridgeGestures
 */
import { useEffect, type RefObject } from 'react';
import { getTargetOrigin } from './usePluginBridge';
import { registerGestureClient, type GestureMessage } from '../components/canvas/gesture/gestureClients';
import { GESTURE_PERMISSION, gesturesFromManifest } from '../../../shared/plugins/cartridgeGestures';
import { withDeadline } from '../../../shared/lib/withDeadline';

// Re-exported: the vocabulary drift test and this hook's test read them here.
export { GESTURE_PERMISSION, gesturesFromManifest };
/** The installed list: a local read. */
const MANIFEST_MS = 15_000;
/** The permission dialog waits for a person: the SDK's own human-paced bound. */
const PERMISSION_MS = 300_000;

/**
 * @param widgetId - the window's id on the board (the fullscreen id the
 *   engine reads); @param loadCount - the iframe's load counter, so a
 *   reloaded document starts with no gestures until it asks again.
 */
export function useCartridgeGestures(
  widgetId: string,
  pluginId: string,
  iframeRef: RefObject<HTMLIFrameElement | null>,
  active: boolean,
  loadCount: number,
): void {
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let unregister: (() => void) | null = null;
    let current: string | null = null;
    /** The latest request: an older one still waiting on the dialog never registers. */
    let attempt = 0;

    const post = (data: unknown) => {
      const frame = iframeRef.current;
      frame?.contentWindow?.postMessage(data, getTargetOrigin(frame));
    };
    const drop = () => {
      unregister?.();
      unregister = null;
      current = null;
    };

    const subscribe = async (requestId: string) => {
      drop();
      const mine = ++attempt;
      const refuse = (error: string) => {
        console.warn(`[CARTRIDGE-GESTURES] ${pluginId}: ${error}`);
        if (alive) post({ type: 'MNEMO_GESTURE_REFUSED', requestId, error });
      };
      try {
        const res = await withDeadline('plugins.getInstalled', MANIFEST_MS, window.mnemo.plugins.getInstalled());
        if (!res?.success || !res.plugins) { refuse(res?.error ?? 'the installed cartridges could not be read'); return; }
        const found = res.plugins.find(p => p.id === pluginId);
        const display = (found?.manifest as { displayName?: unknown } | undefined)?.displayName;
        const appName = typeof display === 'string' && display ? display : (found?.name ?? pluginId);
        const declared = gesturesFromManifest(found?.manifest);
        if (!declared.ok) { refuse(declared.error); return; }
        const auth = await withDeadline('plugins.verifyPermission', PERMISSION_MS,
          window.mnemo.plugins.verifyPermission(pluginId, GESTURE_PERMISSION));
        if (!auth.success || !auth.isAuthorized) { refuse(auth.error ?? `the person did not grant "${GESTURE_PERMISSION}"`); return; }
        if (!alive || mine !== attempt) return;
        current = requestId;
        const actions = declared.actions.map(a => a.id);
        unregister = registerGestureClient(widgetId, {
          takes: declared.takes,
          // Its own actions fire on the poses the person taught for them in
          // « Mes gestes » (doc 106 §32, lot 2), keyed on this plugin id.
          appId: pluginId,
          actions,
          describe: { name: appName, actions: declared.actions, labels: declared.labels },
          // A screen point in the iframe's own CSS px: the window's rect,
          // corrected for any scale the board applies to it.
          locate: (sx: number, sy: number) => {
            const frame = iframeRef.current;
            if (!frame) return null;
            const r = frame.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0 || sx < r.left || sy < r.top || sx > r.right || sy > r.bottom) return null;
            const scale = frame.clientWidth > 0 ? r.width / frame.clientWidth : 1;
            return { x: (sx - r.left) / scale, y: (sy - r.top) / scale };
          },
          // Posted, not applied: the host cannot see inside the cartridge,
          // so « sent » is all it may claim.
          receive: (gesture: GestureMessage) => { post({ type: 'MNEMO_GESTURE', requestId, gesture }); return true; },
        });
        post({ type: 'MNEMO_GESTURE_READY', requestId, takes: declared.takes, actions });
      } catch (err) {
        refuse(err instanceof Error ? err.message : String(err));
      }
    };

    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (!d || (d.type !== 'MNEMO_GESTURE_SUBSCRIBE' && d.type !== 'MNEMO_GESTURE_UNSUBSCRIBE')) return;
      if (d.pluginId !== pluginId || typeof d.requestId !== 'string') return;
      // SECURITY: only this window's own iframe may ask, never a co-embedded frame.
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (d.type === 'MNEMO_GESTURE_SUBSCRIBE') void subscribe(d.requestId);
      else if (d.requestId === current) drop();
    };

    window.addEventListener('message', onMessage);
    return () => {
      alive = false;
      window.removeEventListener('message', onMessage);
      drop();
    };
  }, [widgetId, pluginId, iframeRef, active, loadCount]);
}
