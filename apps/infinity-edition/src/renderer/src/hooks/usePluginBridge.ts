// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, RefObject } from 'react';
import { COCKPIT_CARD_OPENED_EVENT } from '../components/canvas/cockpit/cockpitBridge';
import { actionRegistry, HOST_TO_DEVEDITION_MODEL } from './pluginBridgeHandlers';
import { checkBridgePayload } from './pluginBridge/bridgePayload';

/**
 * Resolves the target origin of the given iframe element.
 * Safely parses the src attribute, handling both standard URLs and custom protocols.
 */
export function getTargetOrigin(iframe: HTMLIFrameElement | null): string {
  if (!iframe || !iframe.src) return 'null';
  try {
    const url = new URL(iframe.src);
    if (url.origin && url.origin !== 'null') {
      return url.origin;
    }
  } catch {
    // ignore and fallback
  }

  // Fallback regex matching protocol://host
  const match = iframe.src.match(/^([a-zA-Z0-9+\-.]+:\/\/[^/]+)/);
  if (match && match[1]) {
    return match[1];
  }
  
  // If it's a relative URL or about:blank, origin is location.origin or the iframe src itself
  if (iframe.src.startsWith('/') || iframe.src.startsWith('.')) {
    return window.location.origin;
  }
  
  return 'null';
}

/**
 * Does this cartridge DECLARE `metrics:read` in its manifest?
 *
 * Read off the manifest rather than asked through `plugins.verifyPermission`: that
 * one opens a native modal, and a passive background push must never prompt the
 * human. Fails CLOSED — an unreadable plugin list means no push.
 */
async function declaresMetricsRead(pluginId: string): Promise<boolean> {
  try {
    const res = await window.mnemo.plugins.getInstalled();
    if (!res?.success || !res.plugins) return false;
    const found = res.plugins.find(p => p.id === pluginId);
    const perms = (found?.manifest as { permissions?: unknown } | undefined)?.permissions;
    return Array.isArray(perms) && perms.includes('metrics:read');
  } catch (err) {
    console.warn('[PLUGIN-BRIDGE] could not read plugin permissions, metrics push stays off:', err);
    return false;
  }
}

export function usePluginBridge(
  pluginId: string,
  iframeRef: RefObject<HTMLIFrameElement | null>,
  isActive: boolean
) {
  useEffect(() => {
    // In-flight streams for THIS cartridge, keyed by the request's messageId, so a
    // MNEMO_PLUGIN_CANCEL can abort exactly one without touching its siblings.
    const activeStreams = new Map<string, AbortController>();

    const handlePluginMessage = async (event: MessageEvent) => {
      const type = event.data?.type;
      // Both a request and a cancel ride this channel; nothing else concerns us.
      if (type !== 'MNEMO_PLUGIN_REQUEST' && type !== 'MNEMO_PLUGIN_CANCEL') return;
      if (event.data.pluginId !== pluginId) return;

      // SECURITY: the spoof guard applies to cancels too — a request and its
      // cancellation must come from the real iframe, never a co-embedded frame.
      if (event.source !== iframeRef.current?.contentWindow) {
        console.warn(`[SECURITY-GATEWAY] Blocked spoofed postMessage from untrusted source for plugin: ${pluginId}`);
        return;
      }
      // SECURITY: and from the cartridge's OWN origin (pentest 2026-12, C-06).
      // The frame's window survives a navigation: a link followed inside the
      // cartridge puts another site in the same window, and that site passed
      // the source check above with the cartridge's granted permissions. The
      // replies already go to this origin only; now the requests come from it.
      const expectedOrigin = getTargetOrigin(iframeRef.current);
      if (event.origin !== expectedOrigin) {
        console.warn(`[SECURITY-GATEWAY] Blocked postMessage for plugin ${pluginId} from origin ${event.origin || '(none)'}: the frame now shows another site than ${expectedOrigin}`);
        return;
      }

      // Cancellation: stop the one in-flight stream this id names (no-op if it
      // already finished — the map entry is gone).
      if (type === 'MNEMO_PLUGIN_CANCEL') {
        const controller = activeStreams.get(event.data.messageId);
        if (controller) {
          console.info(`[PLUGIN-BRIDGE] Cancelling stream ${event.data.messageId} for ${pluginId}`);
          controller.abort();
        }
        return;
      }

      const { messageId, action, payload, stream } = event.data;
      if (!messageId || !action) return;
      // Read NOW, before any await: a click inside the frame makes it this
      // document's active element. A handler that must follow a gesture reads it.
      const fromFocusedFrame = document.activeElement === iframeRef.current;

      const targetOrigin = getTargetOrigin(iframeRef.current);
      const config = actionRegistry[action];

      // ── Streaming path (sdk.stream) ──────────────────────────────────────
      // Same spoof + permission gate as invoke; the difference is the output
      // shape: CHUNK* then a terminal DONE, or a single ERROR. An upstream
      // failure is ALWAYS an ERROR — never a truncated DONE that reads as a
      // complete short answer.
      if (stream) {
        const post = (msg: unknown) => iframeRef.current?.contentWindow?.postMessage(msg, targetOrigin);
        const sendChunk = (text: string) => {
          if (typeof text === 'string' && text.length > 0) post({ type: 'MNEMO_PLUGIN_CHUNK', messageId, chunk: text });
        };
        const done = (data?: unknown) => post({ type: 'MNEMO_PLUGIN_DONE', messageId, data });
        const fail = (error: string) => post({ type: 'MNEMO_PLUGIN_ERROR', messageId, error });

        if (!config) {
          fail(`Action ${action} is not supported or not permitted.`);
          return;
        }

        const controller = new AbortController();
        activeStreams.set(messageId, controller);
        try {
          console.info(`[PLUGIN-BRIDGE] Streaming ${action} for ${pluginId}`);
          if (config.permission) {
            const auth = await window.mnemo.plugins.verifyPermission(pluginId, config.permission);
            if (!auth.success || !auth.isAuthorized) {
              throw new Error(`Unauthorized: This cartridge does not have the "${config.permission}" permission.`);
            }
          }
          checkBridgePayload(action, config.schema, payload);
          const result = await config.handler({ pluginId, payload, sendChunk, signal: controller.signal, fromFocusedFrame });
          done(result);
        } catch (err) {
          console.error(`[PLUGIN-BRIDGE] Error streaming ${action}:`, err);
          fail(err instanceof Error ? err.message : String(err));
        } finally {
          activeStreams.delete(messageId);
        }
        return;
      }

      // ── Non-streaming path (sdk.invoke) — unchanged ──────────────────────
      const reply = (success: boolean, data?: unknown, error?: string) => {
        if (!iframeRef.current?.contentWindow) return;
        iframeRef.current.contentWindow.postMessage(
          { type: 'MNEMO_PLUGIN_REPLY', messageId, success, data, error },
          targetOrigin
        );
      };

      if (!config) {
        reply(false, undefined, `Action ${action} is not supported or not permitted.`);
        return;
      }

      try {
        console.info(`[PLUGIN-BRIDGE] Processing ${action} for ${pluginId}`);

        if (config.permission) {
          const auth = await window.mnemo.plugins.verifyPermission(pluginId, config.permission);
          if (!auth.success || !auth.isAuthorized) {
            throw new Error(`Unauthorized: This cartridge does not have the "${config.permission}" permission.`);
          }
        }
        // Third gate, after the permission: the payload's shape (bridgePayload.ts).
        checkBridgePayload(action, config.schema, payload);

        const result = await config.handler({ pluginId, payload, fromFocusedFrame });
        reply(true, result);
      } catch (err) {
        console.error(`[PLUGIN-BRIDGE] Error processing ${action}:`, err);
        reply(false, undefined, err instanceof Error ? err.message : String(err));
      }
    };

    window.addEventListener('message', handlePluginMessage);
    return () => {
      window.removeEventListener('message', handlePluginMessage);
      // Abort every stream still in flight so its handler stops pushing into a
      // torn-down iframe (and stops any upstream spend it owns).
      for (const controller of activeStreams.values()) controller.abort();
      activeStreams.clear();
    };
  }, [pluginId, iframeRef]);

  useEffect(() => {
    if (!isActive || !iframeRef.current?.contentWindow) return;

    const targetOrigin = getTargetOrigin(iframeRef.current);

    // A cartridge's host-side mirror was changed by main (an agent door, doc 75
    // §14). Relayed ONLY to the cartridge that owns it, and as a nudge with no
    // data: the cartridge reads its own mirror through `state.get`, so this
    // push cannot hand one cartridge another's state. Older cartridges that
    // never listen for it lose nothing — they re-read on their next mount.
    const unsubState = window.mnemo.cartridgeState.onChanged((data) => {
      if (!iframeRef.current?.contentWindow || data?.cartridgeId !== pluginId) return;
      iframeRef.current.contentWindow.postMessage({
        type: 'MNEMO_PLUGIN_EVENT',
        event: 'mnemosyne:state-changed',
        data: { cartridgeId: pluginId },
      }, targetOrigin);
    });

    // A card of this cartridge was opened from the canvas (doc 110): which one,
    // so the cartridge shows that card's subject. Only the module that
    // published the card hears it.
    const onCardOpened = (e: Event) => {
      const d = (e as CustomEvent<{ sourceId?: string; cardId?: string }>).detail;
      if (!iframeRef.current?.contentWindow || d?.sourceId !== pluginId || typeof d.cardId !== 'string') return;
      iframeRef.current.contentWindow.postMessage({
        type: 'MNEMO_PLUGIN_EVENT',
        event: 'cockpit:card-opened',
        data: { id: d.cardId },
      }, targetOrigin);
    };
    window.addEventListener(COCKPIT_CARD_OPENED_EVENT, onCardOpened);

    const unsubProgress = window.mnemo.model.onDownloadProgress((data) => {
      if (!iframeRef.current?.contentWindow) return;
      const { modelId, status, bytesReceived = 0, bytesTotal = 0, speedBps = 0 } = data;
      
      const deModelId = HOST_TO_DEVEDITION_MODEL[modelId] || modelId;
      const percent = bytesTotal > 0 ? Math.round((bytesReceived / bytesTotal) * 100) : 0;
      
      let phase = 'downloading';
      if (status === 'ready') phase = 'done';
      else if (status === 'error') phase = 'error';
      // The cartridge contract has no « cancelled » phase: it ends as an error
      // named CANCELLED, never as a download parked at 0 %.
      else if (status === 'cancelled') phase = 'error';
      else if (status === 'pending') phase = 'start';
      
      iframeRef.current.contentWindow.postMessage({
        type: 'MNEMO_PLUGIN_EVENT',
        event: 'mnemosyne:download-progress',
        data: {
          id: deModelId,
          phase,
          percent,
          downloaded: bytesReceived,
          total: bytesTotal,
          speed: speedBps,
          error: status === 'cancelled' ? 'CANCELLED' : data.error
        }
      }, targetOrigin);
    });

    // System metrics push — ONLY for a cartridge that declared `metrics:read`.
    //
    // This used to run for every open cartridge, unconditionally. Two problems in
    // one: `metrics:get` calls si.processes() + si.cpuTemperature(), which on
    // Windows shell out to WMI and walk the whole process table — every 2s, per
    // open cartridge, whether or not it ever wanted metrics (14 of 16 cartridges
    // don't). And the `metrics.get` ACTION is gated on `metrics:read` while this
    // push bypassed the gate entirely, handing the machine's CPU/RAM/GPU to
    // cartridges that never asked for it. Closing the gate fixes both.
    let cancelled = false;
    let metricsInterval: ReturnType<typeof setInterval> | null = null;

    const pushMetrics = async () => {
      if (!iframeRef.current?.contentWindow) return;
      try {
        const metrics = await window.mnemo.metrics.get();
        // D6: a GPU load nobody measured is null on the wire — it used to be a
        // random `npuLoad` from main with a `?? 0` on top, two fabrications.
        const gpuLoadVal = metrics.gpuInfo?.controllers?.[0]?.utilizationGpu ?? null;
        iframeRef.current.contentWindow.postMessage({
          type: 'MNEMO_PLUGIN_EVENT',
          event: 'mnemosyne:network-event',
          data: {
            type: 'SYSTEM_METRICS',
            cpuPct: metrics.cpuLoad,
            ramPct: metrics.memUsed,
            usedRamGb: (metrics.memUsedBytes / 1024 / 1024 / 1024).toFixed(1),
            totalRamGb: metrics.memTotal.toString(),
            gpuLoad: gpuLoadVal === null ? null : `${gpuLoadVal}%`,
            rssMb: Math.round(metrics.memUsedBytes / 1024 / 1024)
          }
        }, targetOrigin);
      } catch (err) {
        console.warn(`[PLUGIN-BRIDGE] metrics push failed for ${pluginId}:`, err);
      }
    };

    void (async () => {
      if (!(await declaresMetricsRead(pluginId))) return;
      if (cancelled) return; // unmounted while we were asking
      void pushMetrics();
      metricsInterval = setInterval(() => void pushMetrics(), 2000);
    })();

    return () => {
      cancelled = true;
      unsubState();
      window.removeEventListener(COCKPIT_CARD_OPENED_EVENT, onCardOpened);
      unsubProgress();
      if (metricsInterval) clearInterval(metricsInterval);
    };
  }, [isActive, iframeRef, pluginId]);
}
