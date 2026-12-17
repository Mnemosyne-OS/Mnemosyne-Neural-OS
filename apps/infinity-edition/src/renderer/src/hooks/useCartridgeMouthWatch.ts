// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeMouthWatch — the host half of `sdk.onMouthWatch` (doc 139 §5):
 * a cartridge asks for hand-to-mouth contacts, the host checks, then forwards
 * each contact the camera sees (components/canvas/gesture/mouthWatch.ts).
 *
 * The cartridge posts `MNEMO_MOUTH_SUBSCRIBE`. The host then:
 *  1. reads the manifest: `camera:observe` must be in `permissions`;
 *  2. asks the person through the permission gateway, once (native dialog);
 *  3. registers an observer and answers `MNEMO_MOUTH_READY` with whether the
 *     camera is on now, then `MNEMO_MOUTH_CAMERA` each time that changes.
 *
 * Each contact travels as `MNEMO_MOUTH_CONTACT { at, ms }`, to this iframe
 * only. No image, no hand, no face ever crosses.
 *
 * Unlike gestures, contacts do not wait for the window to be in front: the
 * person smokes while working in another window. They stop when the window
 * closes, the document reloads, or the cartridge unsubscribes.
 *
 * The camera is NOT opened here. It runs only while Settings › Gestures is
 * on (gestureSettingsModel `enabled`, the person's own switch).
 *
 * @module hooks/useCartridgeMouthWatch
 */
import { useEffect, type RefObject } from 'react';
import { getTargetOrigin } from './usePluginBridge';
import { registerMouthObserver } from '../components/canvas/gesture/mouthWatch';
import { withDeadline } from '../../../shared/lib/withDeadline';

export const MOUTH_PERMISSION = 'camera:observe';
const MANIFEST_MS = 15_000;
/** The permission dialog waits for a person. */
const PERMISSION_MS = 300_000;

export function useCartridgeMouthWatch(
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
    let unwatchSettings: (() => void) | null = null;
    let current: string | null = null;
    let attempt = 0;

    const post = (data: unknown) => {
      const frame = iframeRef.current;
      frame?.contentWindow?.postMessage(data, getTargetOrigin(frame));
    };
    const drop = () => {
      unregister?.();
      unregister = null;
      unwatchSettings?.();
      unwatchSettings = null;
      current = null;
    };

    const subscribe = async (requestId: string) => {
      drop();
      const mine = ++attempt;
      const refuse = (error: string) => {
        console.warn(`[CARTRIDGE-MOUTH] ${pluginId}: ${error}`);
        if (alive) post({ type: 'MNEMO_MOUTH_REFUSED', requestId, error });
      };
      try {
        const res = await withDeadline('plugins.getInstalled', MANIFEST_MS, window.mnemo.plugins.getInstalled());
        if (!res?.success || !res.plugins) { refuse(res?.error ?? 'the installed cartridges could not be read'); return; }
        const found = res.plugins.find(p => p.id === pluginId);
        const perms = (found?.manifest as { permissions?: unknown } | undefined)?.permissions;
        if (!Array.isArray(perms) || !perms.includes(MOUTH_PERMISSION)) { refuse(`"${MOUTH_PERMISSION}" is not in the manifest's permissions`); return; }
        const auth = await withDeadline('plugins.verifyPermission', PERMISSION_MS,
          window.mnemo.plugins.verifyPermission(pluginId, MOUTH_PERMISSION));
        if (!auth.success || !auth.isAuthorized) { refuse(auth.error ?? `the person did not grant "${MOUTH_PERMISSION}"`); return; }
        if (!alive || mine !== attempt) return;

        const settings = await withDeadline('gesture.get', MANIFEST_MS, window.mnemo.gesture.get());
        if (!alive || mine !== attempt) return;
        // 🎭 Unreadable settings = unknown, said as "off": the camera is only
        // claimed on when the person's own switch reads on.
        const cameraOn = settings?.success === true && settings.data?.enabled === true;

        current = requestId;
        unregister = registerMouthObserver(`${widgetId}:${requestId}`, (contact) => {
          post({ type: 'MNEMO_MOUTH_CONTACT', requestId, contact });
        });
        unwatchSettings = window.mnemo.gesture.onSettingsChanged((next) => {
          post({ type: 'MNEMO_MOUTH_CAMERA', requestId, camera: next?.enabled === true });
        });
        post({ type: 'MNEMO_MOUTH_READY', requestId, camera: cameraOn });
      } catch (err) {
        refuse(err instanceof Error ? err.message : String(err));
      }
    };

    const onMessage = (event: MessageEvent) => {
      const d = event.data;
      if (!d || (d.type !== 'MNEMO_MOUTH_SUBSCRIBE' && d.type !== 'MNEMO_MOUTH_UNSUBSCRIBE')) return;
      if (d.pluginId !== pluginId || typeof d.requestId !== 'string') return;
      // SECURITY: only this window's own iframe may ask, never a co-embedded frame.
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (d.type === 'MNEMO_MOUTH_SUBSCRIBE') void subscribe(d.requestId);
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
