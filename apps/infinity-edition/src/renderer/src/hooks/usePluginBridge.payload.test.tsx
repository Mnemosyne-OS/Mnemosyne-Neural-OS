// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePluginBridge.payload.test.tsx — the payload gate of the cartridge bridge
 * (doc 52 §« Payload schemas »), for every `vault.*` action.
 *
 * Each request goes through the real dispatcher (a postMessage from the
 * cartridge frame), never through `actionRegistry[x].handler` directly: a
 * handler called by hand skips the gate this file is about.
 *   - a malformed payload is answered `BAD_PAYLOAD: <action>: …` and main is
 *     never called;
 *   - a valid payload reaches main with the arguments the cartridge sent,
 *     extra fields included (the handler gets the original payload).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, cleanup, waitFor } from '@testing-library/react';
import { usePluginBridge } from './usePluginBridge';
import { actionRegistry } from './pluginBridgeHandlers';
import { checkBridgePayload } from './pluginBridge/bridgePayload';
import { vaultDeleteSchema } from './pluginBridge/vaultPayloadSchemas';
import { mockMnemo } from '../../../test/setup';

const PLUGIN = '@mnemosyne-plugins/mnemo-arena';
const CARTRIDGE_ORIGIN = 'http://localhost:5207';

function makeIframe(): { current: HTMLIFrameElement } {
  const el = document.createElement('iframe');
  el.src = `${CARTRIDGE_ORIGIN}/index.html`;
  document.body.appendChild(el);
  return { current: el };
}

type Posted = Record<string, unknown>;

/** Mounts the bridge, sends one request as the cartridge, returns its answer. */
async function send(action: string, payload: unknown, opts: { stream?: boolean } = {}): Promise<Posted> {
  const ref = makeIframe();
  const win = ref.current.contentWindow as Window;
  const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
  const hook = renderHook(() => usePluginBridge(PLUGIN, ref, false));
  window.dispatchEvent(new MessageEvent('message', {
    data: { type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm1', action, payload, ...(opts.stream ? { stream: true } : {}) },
    source: win,
    origin: CARTRIDGE_ORIGIN,
  }));
  const terminal = opts.stream ? ['MNEMO_PLUGIN_DONE', 'MNEMO_PLUGIN_ERROR'] : ['MNEMO_PLUGIN_REPLY'];
  let answer: Posted | undefined;
  await waitFor(() => {
    answer = post.mock.calls.map((c) => c[0] as Posted).find((m) => terminal.includes(m.type as string));
    expect(answer).toBeDefined();
  });
  hook.unmount();
  return answer as Posted;
}

/** One action of the table: payloads it must refuse, one it must pass, and the main call it makes. */
interface Case {
  bad: unknown[];
  good: unknown;
  called: () => ReturnType<typeof vi.fn>;
  args: unknown[];
}

const vault = () => mockMnemo.vault;

const CASES: Record<string, Case> = {
  'vault.memoryStats': {
    bad: [undefined, { vaultId: 5 }, { vaultId: 'NOTES', level: 'ROOT' }],
    good: { vaultId: 'NOTES', level: 'NORMAL' },
    called: () => vault().memoryStats, args: [],
  },
  'vault.getScannedPapers': {
    bad: ['papers', { limit: 10 }],
    good: undefined,
    called: () => vault().getScannedPapers, args: [],
  },
  'vault.scanTree': {
    bad: [{ path: 'C:/' }, 7],
    good: {},
    called: () => vault().scanTree, args: [],
  },
  'vault.getConfig': {
    bad: [42, { key: 'rootPath' }],
    good: null,
    called: () => vault().getConfig, args: [],
  },
  'vault.create': {
    bad: [{ displayName: 'Arena' }, { parentDir: '/v', displayName: 'Arena', spineMotors: 'git' }, 'Arena'],
    good: { parentDir: '/v', displayName: 'Arena', type: 'BENCHMARK', parentId: null, demo: true },
    called: () => vault().create,
    args: [{ parentDir: '/v', displayName: 'Arena', type: 'BENCHMARK', parentId: null, demo: true }],
  },
  'vault.delete': {
    bad: ['/v/arena', { path: '' }, { path: '/v/arena', deleteDocs: 'yes' }],
    good: { path: '/v/arena', deleteDocs: true },
    called: () => vault().delete, args: [{ path: '/v/arena', deleteDocs: true }],
  },
  'vault.spineStats': {
    // Bare (Research Edition) or `{ workspaceId, days }` (Sovereign BI, tested below).
    bad: [{ days: 7 }, { workspaceId: 5 }, 5, ''],
    good: 'ws-1',
    called: () => vault().spineStats, args: ['ws-1'],
  },
  'vault.reclassify': {
    bad: [{ rules: {} }, { path: 'ws-1', rules: { docs: 1 } }],
    good: { path: 'ws-1', rules: { docs: 'NOTE' } },
    called: () => vault().reclassify, args: ['ws-1', { docs: 'NOTE' }],
  },
  'vault.rescan': {
    bad: [{ id: 'ws-1' }, null],
    good: 'ws-1',
    called: () => vault().rescan, args: ['ws-1'],
  },
  'vault.setDocWatch': {
    bad: [{ path: '/v' }, { path: '/v', config: { enabled: true } }, { path: '/v', config: { path: '/w', extensions: '.md' } }],
    // The SDK's own shape: no extensions, and a `recursive` main does not declare.
    good: { path: '/v', config: { path: '/w', enabled: true, recursive: true } },
    called: () => vault().setDocWatch, args: ['/v', { path: '/w', enabled: true, recursive: true }],
  },
  'vault.removeDocWatch': {
    bad: [{ path: '/v' }, { path: '/v', watchPath: 3 }],
    good: { path: '/v', watchPath: '/w' },
    called: () => vault().removeDocWatch, args: ['/v', '/w'],
  },
  'vault.updateManifest': {
    bad: [{ path: '/v' }, { path: '/v', updates: { dreamExcluded: 'no' } }, { path: '/v', updates: { permissions: 'MAXIMUM' } }],
    good: { path: '/v', updates: { description: 'Bench runs', lexicalOnly: true } },
    called: () => vault().updateManifest, args: ['/v', { description: 'Bench runs', lexicalOnly: true }],
  },
  'vault.sandbox.forget': {
    // A mixed list used to be filtered and half-applied; it is now refused whole.
    bad: [{ ids: [] }, { ids: [1, '2'] }, { ids: [0] }, { ids: 3 }],
    good: { ids: [1, 2] },
    called: () => vault().forgetAppSandbox, args: [PLUGIN, [1, 2]],
  },
  'vault.sandbox.ensure': {
    // A cartridge naming another app's sandbox hears the field does not exist.
    bad: [{ appId: 'other-app' }, 'APP-OTHER'],
    good: {},
    called: () => vault().ensureAppSandbox, args: [PLUGIN],
  },
  'vault.pack.ensure': {
    bad: [{}, { pack: '' }, { pack: 'laws', lexicalOnly: 'yes' }],
    good: { pack: 'laws', lexicalOnly: true },
    called: () => mockMnemo.knowledge.ensurePack, args: [{ appId: PLUGIN, pack: 'laws', lexicalOnly: true }],
  },
  'vault.sandbox.describeTile': {
    bad: ['🏝️', { metrics: 'Contacts' }, { metrics: [{ spine: 'SOCIAL_CONTACT' }] }],
    good: { icon: '🏝️', metrics: [{ label: 'Contacts', spine: 'SOCIAL_CONTACT' }] },
    called: () => vault().describeSandboxTile,
    args: [PLUGIN, { icon: '🏝️', metrics: [{ label: 'Contacts', spine: 'SOCIAL_CONTACT' }] }],
  },
  'vault.sandbox.saveImage': {
    bad: [{ name: 'a.png' }, { name: '', base64: 'AAAA' }, { name: 'a.png', base64: 12 }],
    good: { name: 'a.png', base64: 'AAAA' },
    called: () => vault().saveSandboxImage, args: [{ appId: PLUGIN, name: 'a.png', base64: 'AAAA' }],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.plugins.verifyPermission.mockResolvedValue({ success: true, isAuthorized: true });
  mockMnemo.plugins.verifyAccess.mockResolvedValue({ success: true, isAuthorized: true });
  mockMnemo.vault.saveSandboxImage.mockResolvedValue({ success: true, data: { path: 'images/a.png', bytes: 3 } });
  // Not in the shared mock: this suite is the one bridge test that calls it.
  mockMnemo.vault.getScannedPapers = vi.fn().mockResolvedValue({ success: true, papers: [] });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  delete mockMnemo.vault.getScannedPapers;
  mockMnemo.plugins.verifyPermission.mockResolvedValue({ success: true, isAuthorized: false });
  mockMnemo.plugins.verifyAccess.mockResolvedValue({ success: true, isAuthorized: false });
  mockMnemo.vault.saveSandboxImage.mockResolvedValue({ success: false, error: 'NOT_MOCKED' });
});

describe('cartridge bridge — vault.* payload schemas', () => {
  it('covers every vault.* action of the registry, each with a schema', () => {
    const vaultActions = Object.keys(actionRegistry).filter((a) => a.startsWith('vault.')).sort();
    expect(vaultActions).toEqual(Object.keys(CASES).sort());
    for (const action of vaultActions) expect(actionRegistry[action]?.schema, action).toBeDefined();
  });

  for (const [action, c] of Object.entries(CASES)) {
    it(`${action}: a malformed payload is refused as BAD_PAYLOAD, main never called`, async () => {
      for (const payload of c.bad) {
        const answer = await send(action, payload);
        expect(answer.success, JSON.stringify(payload)).toBe(false);
        expect(String(answer.error), JSON.stringify(payload)).toMatch(new RegExp(`^BAD_PAYLOAD: ${action.replace(/\./g, '\\.')}: `));
      }
      expect(c.called()).not.toHaveBeenCalled();
    });

    it(`${action}: a valid payload reaches main as sent`, async () => {
      const answer = await send(action, c.good);
      expect(answer.error).toBeUndefined();
      expect(answer.success).toBe(true);
      expect(c.called()).toHaveBeenCalledTimes(1);
      expect(c.called()).toHaveBeenCalledWith(...c.args);
    });
  }
});

describe('cartridge bridge — payload forms the cartridges already send', () => {
  it('vault.spineStats as { workspaceId, days } (Sovereign BI) reaches main with the bare id', async () => {
    const answer = await send('vault.spineStats', { workspaceId: 'ws-1', days: 30 });
    expect(answer.success).toBe(true);
    expect(mockMnemo.vault.spineStats).toHaveBeenCalledWith('ws-1');
  });

  it('a payload-less action names the stray key, not a union', async () => {
    const answer = await send('vault.sandbox.ensure', { appId: 'other-app' });
    expect(answer.error).toBe('BAD_PAYLOAD: vault.sandbox.ensure: (payload): unrecognized_keys');
    expect(mockMnemo.vault.ensureAppSandbox).not.toHaveBeenCalled();
  });

  it('a payload-less action takes nothing, null or {}', async () => {
    for (const payload of [undefined, null, {}]) {
      const answer = await send('vault.sandbox.ensure', payload);
      expect(answer.success, String(payload)).toBe(true);
    }
    expect(mockMnemo.vault.ensureAppSandbox).toHaveBeenCalledTimes(3);
  });
});

describe('cartridge bridge — the payload gate', () => {
  it('checks the permission first: a cartridge without the right learns nothing about the payload', async () => {
    mockMnemo.plugins.verifyPermission.mockResolvedValue({ success: true, isAuthorized: false });
    const answer = await send('vault.delete', { path: 42 });
    expect(answer.success).toBe(false);
    expect(String(answer.error)).toMatch(/^Unauthorized: /);
    expect(mockMnemo.vault.delete).not.toHaveBeenCalled();
  });

  it('refuses on the streaming path too, with one ERROR and no DONE', async () => {
    const answer = await send('vault.delete', { path: '/v/arena', deleteDocs: 'yes' }, { stream: true });
    expect(answer.type).toBe('MNEMO_PLUGIN_ERROR');
    expect(String(answer.error)).toBe('BAD_PAYLOAD: vault.delete: deleteDocs: expected boolean, received string');
    expect(mockMnemo.vault.delete).not.toHaveBeenCalled();
  });

  it('names the field and its kind, never the value the cartridge sent', () => {
    expect(() => checkBridgePayload('vault.delete', vaultDeleteSchema, { path: 12, deleteDocs: '/home/someone/secret' }))
      .toThrow('BAD_PAYLOAD: vault.delete: path: expected string, received number');
    try {
      checkBridgePayload('vault.delete', vaultDeleteSchema, { path: '/v', deleteDocs: '/home/someone/secret' });
      expect.unreachable('the payload is malformed');
    } catch (err) {
      expect((err as Error).message).not.toContain('secret');
    }
  });

  it('lets an action without a schema through unchecked', () => {
    expect(() => checkBridgePayload('model.infer', undefined, { anything: true })).not.toThrow();
  });
});
