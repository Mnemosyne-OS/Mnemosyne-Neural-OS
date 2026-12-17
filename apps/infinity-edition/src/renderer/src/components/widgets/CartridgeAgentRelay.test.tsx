// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CartridgeAgentRelay — a cartridge says which agent actions it handles; the
 * host serves only those its manifest declares, relays each call into this
 * iframe only, and withdraws when the window goes (doc 149).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useRef } from 'react';
import { CartridgeAgentRelay } from './CartridgeAgentRelay';
import { __resetAgentClients } from './cartridgeAgentClients';

type Fn = ReturnType<typeof vi.fn>;
const mnemo = () => (window as unknown as { mnemo: { plugins: { getInstalled: Fn }; cartridgeAgent: { serve: Fn; onCall: Fn; callDone: Fn } } }).mnemo;

const MANIFEST = { agentActions: [
  { id: 'validateScene', summary: 'Put on site', effect: 'write', params: { sceneId: { type: 'string', description: 'id' } }, required: ['sceneId'] },
  { id: 'scenes', summary: 'List', effect: 'read' },
] };

let frameWin: Window;
let posted: Array<Record<string, unknown>>;
let onCall: ((req: { callId: string; cartridgeId: string; action: string; args: Record<string, unknown> }) => void) | null;

function Host({ active = true }: { active?: boolean }) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  return (
    <>
      <CartridgeAgentRelay pluginId="studio" iframeRef={ref} active={active} loadCount={0} />
      <iframe ref={(el) => { ref.current = el; if (el?.contentWindow) frameWin = el.contentWindow; }} src="http://localhost:5236/index.html" />
    </>
  );
}

const fromFrame = (data: unknown, source: Window | null = frameWin) =>
  act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data, source }));
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
  });

beforeEach(() => {
  posted = [];
  onCall = null;
  mnemo().plugins.getInstalled = vi.fn(async () => ({ success: true, plugins: [{ id: 'studio', manifest: MANIFEST }] }));
  mnemo().cartridgeAgent.serve = vi.fn();
  mnemo().cartridgeAgent.callDone = vi.fn();
  mnemo().cartridgeAgent.onCall = vi.fn((cb) => { onCall = cb; return () => { onCall = null; }; });
});
afterEach(() => { cleanup(); __resetAgentClients(); });

function mount() {
  const r = render(<Host />);
  vi.spyOn(frameWin, 'postMessage').mockImplementation((m: unknown) => { posted.push(m as Record<string, unknown>); });
  return r;
}

describe('the agent relay', () => {
  it('serves only the actions both handled and declared, and tells main', async () => {
    mount();
    await fromFrame({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: 'studio', requestId: 'r1', actions: ['validateScene', 'wipeAll'] });
    expect(posted).toContainEqual({ type: 'MNEMO_AGENT_READY', requestId: 'r1', actions: ['validateScene'] });
    expect(mnemo().cartridgeAgent.serve).toHaveBeenLastCalledWith({ cartridgeId: 'studio', actions: ['validateScene'] });
  });

  it('relays a call into this iframe and hands its answer to main', async () => {
    mount();
    await fromFrame({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: 'studio', requestId: 'r1', actions: ['validateScene'] });
    await act(async () => { onCall!({ callId: 'm1', cartridgeId: 'studio', action: 'validateScene', args: { sceneId: 's1' } }); });
    const call = posted.find((m) => m.type === 'MNEMO_AGENT_CALL')!;
    expect(call).toMatchObject({ requestId: 'r1', action: 'validateScene', args: { sceneId: 's1' } });
    await fromFrame({ type: 'MNEMO_AGENT_RESULT', callId: call.callId, ok: true, result: { online: true } });
    expect(mnemo().cartridgeAgent.callDone).toHaveBeenCalledWith({ callId: 'm1', ok: true, result: { online: true } });
  });

  it('ignores a co-embedded frame, and a result from it', async () => {
    mount();
    await fromFrame({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: 'studio', requestId: 'r1', actions: ['validateScene'] }, null);
    expect(posted).toEqual([]);
    expect(mnemo().cartridgeAgent.serve).not.toHaveBeenCalled();
  });

  it('refuses a cartridge that declares none of its handlers', async () => {
    mount();
    await fromFrame({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: 'studio', requestId: 'r1', actions: ['wipeAll'] });
    expect(posted).toContainEqual(expect.objectContaining({ type: 'MNEMO_AGENT_REFUSED', requestId: 'r1' }));
    expect(mnemo().cartridgeAgent.serve).not.toHaveBeenCalled();
  });

  it('withdraws from main when the window goes, and answers a call that arrives after', async () => {
    const r = mount();
    await fromFrame({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: 'studio', requestId: 'r1', actions: ['validateScene'] });
    const listener = onCall!;
    r.unmount();
    expect(mnemo().cartridgeAgent.serve).toHaveBeenLastCalledWith({ cartridgeId: 'studio', actions: [] });
    listener({ callId: 'late', cartridgeId: 'studio', action: 'validateScene', args: {} });
    expect(mnemo().cartridgeAgent.callDone).toHaveBeenCalledWith(expect.objectContaining({ callId: 'late', ok: false }));
  });
});

describe('the verifier pass (2026-10-12)', () => {
  it('a call goes to the window serving THAT action, not to any window of the cartridge', async () => {
    const { registerAgentClient } = await import('./cartridgeAgentClients');
    const scenesOnly = vi.fn(async () => ({ ok: true, result: 'wrong window' }));
    registerAgentClient({ cartridgeId: 'studio', actions: new Set(['scenes']), call: scenesOnly });
    const validates = vi.fn(async () => ({ ok: true, result: 'right window' }));
    registerAgentClient({ cartridgeId: 'studio', actions: new Set(['validateScene']), call: validates });
    await act(async () => { onCall!({ callId: 'c1', cartridgeId: 'studio', action: 'validateScene', args: {} }); });
    expect(scenesOnly).not.toHaveBeenCalled();
    expect(mnemo().cartridgeAgent.callDone).toHaveBeenCalledWith({ callId: 'c1', ok: true, result: 'right window' });
  });

  it('a call waiting in the iframe is answered when the window goes', async () => {
    const r = mount();
    await fromFrame({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: 'studio', requestId: 'r1', actions: ['validateScene'] });
    await act(async () => { onCall!({ callId: 'm9', cartridgeId: 'studio', action: 'validateScene', args: { sceneId: 's' } }); });
    expect(posted.some((m) => m.type === 'MNEMO_AGENT_CALL')).toBe(true);
    await act(async () => { r.unmount(); await new Promise(res => setTimeout(res, 0)); });
    expect(mnemo().cartridgeAgent.callDone).toHaveBeenCalledWith(expect.objectContaining({ callId: 'm9', ok: false }));
  });
});

describe('a subscription posted before the relay listens (Atlas by Hermes, NOT_OPEN after 60 s)', () => {
  it('is served the moment the window becomes active', async () => {
    const r = render(<Host active={false} />);
    vi.spyOn(frameWin, 'postMessage').mockImplementation((m: unknown) => { posted.push(m as Record<string, unknown>); });
    // The cartridge's app mounted inside its module script, before the iframe's load event.
    await fromFrame({ type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: 'studio', requestId: 'early', actions: ['validateScene'] });
    expect(posted).toEqual([]);
    r.rerender(<Host active />);
    await act(async () => { await new Promise(res => setTimeout(res, 0)); await new Promise(res => setTimeout(res, 0)); });
    expect(posted).toContainEqual({ type: 'MNEMO_AGENT_READY', requestId: 'early', actions: ['validateScene'] });
    expect(mnemo().cartridgeAgent.serve).toHaveBeenLastCalledWith({ cartridgeId: 'studio', actions: ['validateScene'] });
  });
});
