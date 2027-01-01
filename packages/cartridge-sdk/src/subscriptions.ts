/**
 * Host push-channel subscriptions (gestures, agent actions, camera mouth-watch)
 * for `@mnemosyne_os/cartridge-sdk`.
 */
import { DEFAULT_INVOKE_TIMEOUT_MS, MNEMO_HOST_ORIGIN } from './hostBridge';
import type {
  MnemoAgentHandlers,
  MnemoAgentSubscription,
  MnemoGesture,
  MnemoGestureHandlers,
  MnemoGestureName,
  MnemoGestureSubscription,
  MnemoMouthContact,
  MnemoMouthSubscription,
} from './types';

const GESTURE_KINDS: readonly string[] = ['orbit', 'pan', 'depth', 'zoom', 'recenter', 'point', 'select', 'next', 'prev', 'action'];

/** Subscribes to host hand-gesture streams (doc 106 §32). */
export function subscribeGestures(
  pluginId: string,
  handlers: MnemoGestureHandlers,
  timeoutMs: number = DEFAULT_INVOKE_TIMEOUT_MS,
): MnemoGestureSubscription {
  const requestId = Math.random().toString(36).substring(7);
  let stopped = false;
  let timer: number | undefined;
  let settle: { resolve: (v: { takes: MnemoGestureName[]; actions: string[] }) => void; reject: (e: Error) => void } | null = null;
  const ready = new Promise<{ takes: MnemoGestureName[]; actions: string[] }>((resolve, reject) => { settle = { resolve, reject }; });
  // A subscription nobody awaits must not turn a refusal into an
  // unhandled rejection; the caller still sees it through `ready`.
  ready.catch(() => undefined);

  const finish = (fn: (s: NonNullable<typeof settle>) => void) => {
    if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
    const s = settle;
    settle = null;
    if (s) fn(s);
  };

  const listener = (event: MessageEvent) => {
    // SECURITY: only the host frame (our parent) may send gestures.
    if (event.source !== window.parent) return;
    const d = event.data;
    if (!d || typeof d.type !== 'string') return;
    if (d.type === 'MNEMO_GESTURE_READY' && d.requestId === requestId) {
      const takes = Array.isArray(d.takes) ? d.takes.filter((k: unknown) => typeof k === 'string' && GESTURE_KINDS.includes(k)) : [];
      const actions = Array.isArray(d.actions) ? d.actions.filter((a: unknown) => typeof a === 'string') : [];
      finish(s => s.resolve({ takes, actions }));
      return;
    }
    if (d.type === 'MNEMO_GESTURE_REFUSED' && d.requestId === requestId) {
      window.removeEventListener('message', listener);
      finish(s => s.reject(new Error(typeof d.error === 'string' ? d.error : 'The host refused the gestures')));
      return;
    }
    if (d.type === 'MNEMO_GESTURE' && d.requestId === requestId && !stopped) {
      const g = d.gesture as MnemoGesture | undefined;
      if (!g || !GESTURE_KINDS.includes(g.kind)) return;
      const handler = handlers[g.kind] as ((x: MnemoGesture) => void) | undefined;
      if (!handler) return;
      try {
        handler(g);
      } catch (err) {
        console.error(`[MnemoCartridgeSDK] the "${g.kind}" gesture handler threw:`, err);
      }
    }
  };

  const off = () => {
    if (stopped) return;
    stopped = true;
    window.removeEventListener('message', listener);
    finish(s => s.reject(new Error('Gestures were turned off before the host answered')));
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'MNEMO_GESTURE_UNSUBSCRIBE', pluginId, requestId }, MNEMO_HOST_ORIGIN);
    }
  };

  if (window.parent === window) {
    stopped = true;
    finish(s => s.reject(new Error('No Mnemosyne host: gestures were asked outside the shell (this page is not embedded in a host iframe).')));
    return { ready, off };
  }

  window.addEventListener('message', listener);
  if (timeoutMs > 0) {
    timer = window.setTimeout(
      () => finish(s => s.reject(new Error(`Host did not answer the gesture request within ${Math.round(timeoutMs / 1000)}s`))),
      timeoutMs,
    );
  }
  window.parent.postMessage({ type: 'MNEMO_GESTURE_SUBSCRIBE', pluginId, requestId }, MNEMO_HOST_ORIGIN);
  return { ready, off };
}

/** Subscribes to agent-action calls dispatched by the host (doc 149). */
export function subscribeAgentActions(
  pluginId: string,
  handlers: MnemoAgentHandlers,
  timeoutMs: number = DEFAULT_INVOKE_TIMEOUT_MS,
): MnemoAgentSubscription {
  const requestId = Math.random().toString(36).substring(7);
  let stopped = false;
  let timer: number | undefined;
  let settle: { resolve: (v: { actions: string[] }) => void; reject: (e: Error) => void } | null = null;
  const ready = new Promise<{ actions: string[] }>((resolve, reject) => { settle = { resolve, reject }; });
  ready.catch(() => undefined);
  const finish = (fn: (s: NonNullable<typeof settle>) => void) => {
    if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
    const s = settle;
    settle = null;
    if (s) fn(s);
  };
  const answer = (callId: string, body: { ok: boolean; result?: unknown; error?: string }) => {
    window.parent.postMessage({ type: 'MNEMO_AGENT_RESULT', pluginId, requestId, callId, ...body }, MNEMO_HOST_ORIGIN);
  };

  const listener = (event: MessageEvent) => {
    // SECURITY: only the host frame (our parent) may call.
    if (event.source !== window.parent) return;
    const d = event.data;
    if (!d || typeof d.type !== 'string' || d.requestId !== requestId) return;
    if (d.type === 'MNEMO_AGENT_READY') {
      finish(s => s.resolve({ actions: Array.isArray(d.actions) ? d.actions.filter((a: unknown) => typeof a === 'string') : [] }));
      return;
    }
    if (d.type === 'MNEMO_AGENT_REFUSED') {
      window.removeEventListener('message', listener);
      finish(s => s.reject(new Error(typeof d.error === 'string' ? d.error : 'The host refused the agent actions')));
      return;
    }
    if (d.type === 'MNEMO_AGENT_CALL' && typeof d.callId === 'string' && !stopped) {
      const handler = typeof d.action === 'string' ? handlers[d.action] : undefined;
      if (!handler) { answer(d.callId, { ok: false, error: `this window has no handler for "${String(d.action)}"` }); return; }
      Promise.resolve()
        .then(() => handler(d.args && typeof d.args === 'object' ? d.args : {}))
        .then(
          (result) => answer(d.callId, { ok: true, result: result === undefined ? null : result }),
          (err: unknown) => answer(d.callId, { ok: false, error: err instanceof Error ? err.message : String(err) }),
        );
    }
  };

  const off = () => {
    if (stopped) return;
    stopped = true;
    window.removeEventListener('message', listener);
    finish(s => s.reject(new Error('Agent actions were turned off before the host answered')));
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'MNEMO_AGENT_UNSUBSCRIBE', pluginId, requestId }, MNEMO_HOST_ORIGIN);
    }
  };

  if (window.parent === window) {
    stopped = true;
    finish(s => s.reject(new Error('No Mnemosyne host: agent actions were asked outside the shell.')));
    return { ready, off };
  }
  window.addEventListener('message', listener);
  if (timeoutMs > 0) {
    timer = window.setTimeout(
      () => finish(s => s.reject(new Error(`Host did not answer the agent actions within ${Math.round(timeoutMs / 1000)}s`))),
      timeoutMs,
    );
  }
  window.parent.postMessage({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId, requestId, actions: Object.keys(handlers) }, MNEMO_HOST_ORIGIN);
  return { ready, off };
}

/** Subscribes to host camera hand-to-mouth contact events (doc 139 §5). */
export function subscribeMouthWatch(
  pluginId: string,
  handlers: { contact: (c: MnemoMouthContact) => void; onCamera?: (on: boolean) => void },
  timeoutMs: number = DEFAULT_INVOKE_TIMEOUT_MS,
): MnemoMouthSubscription {
  const requestId = Math.random().toString(36).substring(7);
  let stopped = false;
  let timer: number | undefined;
  let settle: { resolve: (v: { camera: boolean }) => void; reject: (e: Error) => void } | null = null;
  const ready = new Promise<{ camera: boolean }>((resolve, reject) => { settle = { resolve, reject }; });
  ready.catch(() => undefined);

  const finish = (fn: (s: NonNullable<typeof settle>) => void) => {
    if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
    const s = settle;
    settle = null;
    if (s) fn(s);
  };

  const listener = (event: MessageEvent) => {
    // SECURITY: only the host frame (our parent) may send observations.
    if (event.source !== window.parent) return;
    const d = event.data;
    if (!d || typeof d.type !== 'string' || d.requestId !== requestId) return;
    if (d.type === 'MNEMO_MOUTH_READY') {
      finish(s => s.resolve({ camera: d.camera === true }));
    } else if (d.type === 'MNEMO_MOUTH_REFUSED') {
      window.removeEventListener('message', listener);
      finish(s => s.reject(new Error(typeof d.error === 'string' ? d.error : 'The host refused the camera observation')));
    } else if (d.type === 'MNEMO_MOUTH_CAMERA' && !stopped) {
      try { handlers.onCamera?.(d.camera === true); } catch (err) { console.error('[MnemoCartridgeSDK] the onCamera handler threw:', err); }
    } else if (d.type === 'MNEMO_MOUTH_CONTACT' && !stopped) {
      const c = d.contact as MnemoMouthContact | undefined;
      if (!c || !Number.isFinite(c.at) || !Number.isFinite(c.ms)) return;
      try { handlers.contact({ at: c.at, ms: c.ms }); } catch (err) { console.error('[MnemoCartridgeSDK] the contact handler threw:', err); }
    }
  };

  const off = () => {
    if (stopped) return;
    stopped = true;
    window.removeEventListener('message', listener);
    finish(s => s.reject(new Error('The observation was turned off before the host answered')));
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'MNEMO_MOUTH_UNSUBSCRIBE', pluginId, requestId }, MNEMO_HOST_ORIGIN);
    }
  };

  if (window.parent === window) {
    stopped = true;
    finish(s => s.reject(new Error('No Mnemosyne host: the camera observation was asked outside the shell.')));
    return { ready, off };
  }

  window.addEventListener('message', listener);
  if (timeoutMs > 0) {
    timer = window.setTimeout(
      () => finish(s => s.reject(new Error(`Host did not answer the camera observation request within ${Math.round(timeoutMs / 1000)}s`))),
      timeoutMs,
    );
  }
  window.parent.postMessage({ type: 'MNEMO_MOUTH_SUBSCRIBE', pluginId, requestId }, MNEMO_HOST_ORIGIN);
  return { ready, off };
}
