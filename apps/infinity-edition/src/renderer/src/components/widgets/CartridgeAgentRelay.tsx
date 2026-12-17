// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, type RefObject } from 'react';
import { useIsPresent } from 'framer-motion';
import { getTargetOrigin } from '../../hooks/usePluginBridge';
import { withDeadline } from '../../../../shared/lib/withDeadline';
import { AGENT_CALL_MS, AGENT_MESSAGES, agentActionsFromManifest } from '../../../../shared/plugins/cartridgeAgentActions';
import { registerAgentClient, type AgentCallResult } from './cartridgeAgentClients';

/** The installed list: a local read. */
const MANIFEST_MS = 15_000;
/** The cartridge answers inside main's own deadline, so main never times out first on a late reply. */
const CARTRIDGE_ANSWER_MS = AGENT_CALL_MS - 2_000;

interface EarlySubscribe { pluginId: unknown; requestId: string; actions: string[] }
/**
 * Subscriptions a frame posted BEFORE its window's relay listened, by frame.
 * 🪤 A cartridge's app mounts (and its SDK subscribes) inside its module
 * script, before the iframe's `load` event — and the relay only listens once
 * the window has seen that event. The subscription was lost, the SDK never
 * asks twice, and the cartridge stayed « not open » for any agent: Atlas
 * opened by Hermes, NOT_OPEN after 60 s (journal, 2026-10-13). Kept here, the
 * LATEST per frame (a reloaded document subscribes again and replaces it),
 * and taken by the relay the moment it becomes active.
 */
const early = new WeakMap<object, EarlySubscribe>();
if (typeof window !== 'undefined') {
  window.addEventListener('message', (event: MessageEvent) => {
    const d = event.data as { type?: unknown; pluginId?: unknown; requestId?: unknown; actions?: unknown } | null;
    if (!event.source || !d || typeof d.requestId !== 'string') return;
    if (d.type === AGENT_MESSAGES.subscribe) early.set(event.source, { pluginId: d.pluginId, requestId: d.requestId, actions: Array.isArray(d.actions) ? d.actions.filter((a): a is string => typeof a === 'string') : [] });
    else if (d.type === AGENT_MESSAGES.unsubscribe) early.delete(event.source);
  });
}

/**
 * The host half of `sdk.onAgentActions` (doc 149): a cartridge window says
 * which agent actions it handles, the host checks them against the
 * cartridge's INSTALLED manifest and serves the ones declared there; each
 * agent call then travels into this iframe only, and its answer back.
 *
 * A child component, not a hook in the window: the window is mounted while
 * the app runs, and a hook added to it would change its hook order (doc 77 §8).
 * A reload of the cartridge document, an unsubscribe, or the window closing
 * withdraws what it served. Renders nothing.
 *
 * 🚨 « Closing » starts when the close does, not when the window unmounts.
 * The canvas keeps a closed window mounted for its 0.22 s exit
 * (AnimatePresence), and a call that reached it then was answered by the
 * frame being closed: on 2026-11-24 an agent's `closeWindow`, `openWindow`,
 * then a call to a rebuilt cartridge, all inside 80 ms, got its answer from
 * the build before (doc 39 §9). Withdrawn at the close, the call waits for the
 * window that opens again, and the frame that window loads.
 */
export function CartridgeAgentRelay({ pluginId, iframeRef, active, loadCount }: {
  pluginId: string;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  active: boolean;
  loadCount: number;
}) {
  // Outside AnimatePresence a window is always present.
  const present = useIsPresent();
  useEffect(() => {
    if (!active || !present) return;
    let alive = true;
    let withdraw: (() => void) | null = null;
    let current: string | null = null;
    let attempt = 0;
    const waiting = new Map<string, (r: AgentCallResult) => void>();

    const post = (data: unknown) => {
      const frame = iframeRef.current;
      frame?.contentWindow?.postMessage(data, getTargetOrigin(frame));
    };
    const drop = () => {
      withdraw?.();
      withdraw = null;
      current = null;
      for (const settle of waiting.values()) settle({ ok: false, error: 'the cartridge window was closed or reloaded' });
      waiting.clear();
    };

    const subscribe = async (requestId: string, handled: string[]) => {
      drop();
      const mine = ++attempt;
      const refuse = (error: string) => {
        console.warn(`[CARTRIDGE-AGENT] ${pluginId}: ${error}`);
        if (alive) post({ type: AGENT_MESSAGES.refused, requestId, error });
      };
      try {
        if (!window.mnemo.cartridgeAgent) { refuse('this Mnemosyne OS predates agent actions: restart the app'); return; }
        const res = await withDeadline('plugins.getInstalled', MANIFEST_MS, window.mnemo.plugins.getInstalled());
        if (!res?.success || !res.plugins) { refuse(res?.error ?? 'the installed cartridges could not be read'); return; }
        const declared = agentActionsFromManifest(res.plugins.find((p) => p.id === pluginId)?.manifest);
        if (!declared.ok) { refuse(declared.error); return; }
        const served = declared.value.map((a) => a.id).filter((id) => handled.includes(id));
        if (!served.length) { refuse('none of these actions is declared in agentActions of mnemo-plugin.json'); return; }
        if (!alive || mine !== attempt) return;
        current = requestId;
        withdraw = registerAgentClient({
          cartridgeId: pluginId,
          actions: new Set(served),
          call: (action, args) => new Promise<AgentCallResult>((resolve) => {
            const callId = `${requestId}:${Math.random().toString(36).slice(2, 10)}`;
            const timer = setTimeout(() => {
              if (waiting.delete(callId)) resolve({ ok: false, error: `the cartridge did not answer in ${CARTRIDGE_ANSWER_MS / 1000} s` });
            }, CARTRIDGE_ANSWER_MS);
            waiting.set(callId, (r) => { clearTimeout(timer); resolve(r); });
            post({ type: AGENT_MESSAGES.call, requestId, callId, action, args });
          }),
        });
        post({ type: AGENT_MESSAGES.ready, requestId, actions: served });
      } catch (err) {
        refuse(err instanceof Error ? err.message : String(err));
      }
    };

    const onMessage = (event: MessageEvent) => {
      // SECURITY: only this window's own iframe speaks here, never a co-embedded frame.
      if (event.source !== iframeRef.current?.contentWindow) return;
      const d = event.data as { type?: unknown; pluginId?: unknown; requestId?: unknown; actions?: unknown; callId?: unknown; ok?: unknown; result?: unknown; error?: unknown } | null;
      if (!d || typeof d.type !== 'string') return;
      if (d.type === AGENT_MESSAGES.result && typeof d.callId === 'string') {
        const settle = waiting.get(d.callId);
        if (!settle) return;
        waiting.delete(d.callId);
        settle(d.ok === true ? { ok: true, result: d.result ?? null } : { ok: false, error: typeof d.error === 'string' ? d.error : 'refused' });
        return;
      }
      if (d.pluginId !== pluginId || typeof d.requestId !== 'string') return;
      if (d.type === AGENT_MESSAGES.subscribe) early.delete(event.source as object);
      if (d.type === AGENT_MESSAGES.subscribe) void subscribe(d.requestId, Array.isArray(d.actions) ? d.actions.filter((a): a is string => typeof a === 'string') : []);
      else if (d.type === AGENT_MESSAGES.unsubscribe && d.requestId === current) drop();
    };

    window.addEventListener('message', onMessage);
    // A subscription that arrived before this relay listened is served now.
    const frameWindow = iframeRef.current?.contentWindow;
    const pending = frameWindow ? early.get(frameWindow) : undefined;
    if (frameWindow && pending && pending.pluginId === pluginId) {
      early.delete(frameWindow);
      void subscribe(pending.requestId, pending.actions);
    }
    return () => {
      alive = false;
      window.removeEventListener('message', onMessage);
      drop();
    };
  }, [pluginId, iframeRef, active, present, loadCount]);

  return null;
}
