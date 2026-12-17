// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Cartridge-oriented bridge actions:
 * Mnemosyne MCP bridge, Plugin Manager (MnemoHub Store),
 * and the Translator cartridge. Composed into the main actionRegistry.
 */
import type { ActionConfig, ConvMeta } from './pluginBridgeTypes';
import {
  noPayloadSchema, vaultPackEnsureSchema, vaultSandboxDescribeTileSchema, vaultSandboxForgetSchema,
  vaultSandboxSaveImageSchema,
} from './vaultPayloadSchemas';
import { hermesActions } from './pluginHermesActions';
import { studioActions } from './pluginStudioActions';
import { translatorActions } from './pluginTranslatorActions';
import { youtubeActions } from './pluginYoutubeActions';
import { founderActions } from './pluginFounderActions';
import { readCartridgeLicense } from './cartridgeLicense';
import { composeCountryRequest } from './cartridgeCountryRequest';
import { withDeadlineCode, withIpcTimeout } from '../../lib/ipcTimeout';
import { localOption, requestLoadRitual } from '../../lib/modelLoadRitual';
import { attachDocumentToChat, chatDocumentFrom } from '../../lib/chatDocumentDoor';
import { ORB_SUMMON_EVENT, type OrbSummonDetail } from '../../lib/keybindings';
import { attachOrb, orbAttachment } from '../../components/shell/floatingOrb/orbAttachStore';
import { openHub, openHubAt } from '../../lib/hubDeepLink';
import { CARTRIDGE_SETTINGS_PAGES, installDoorLink, openSettingsAt, type CartridgeSettingsPage } from '../../lib/settingsDeepLink';
import { requestCreditPurchase } from '../../lib/creditPurchaseIntent';
import {
  CARTRIDGE_BOARD_EVENT, CARTRIDGE_BOARD_LEAVE_EVENT, boardDesktopName, makeBoardThrottle, parseBoardRequest,
  type BoardWidgetDecl, type CartridgeBoardDetail, type CartridgeLeaveDetail,
} from '../../lib/cartridgeBoard';

/**
 * The chip under the orb says the app's display name. Read after she came;
 * written only if she still works for THAT app (a × in between is final).
 * An unread catalogue leaves the id on the chip, and says so in the log.
 */
export async function nameTheAttachment(pluginId: string): Promise<void> {
  try {
    const name = await manifestNameOf(pluginId);
    if (name && orbAttachment()?.appId === pluginId) attachOrb(pluginId, name);
  } catch (err) {
    console.warn('[orb.summon] app name unread, the chip shows its id:', err);
  }
}

/** The app's display name as its manifest says it; null when it gives none. Throws when the catalogue cannot be read. */
async function manifestNameOf(pluginId: string): Promise<string | null> {
  const res = await withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled');
  const m = ((res?.plugins ?? []) as Array<{ id: string; manifest?: Record<string, unknown> }>).find(p => p.id === pluginId)?.manifest;
  const n = m?.displayName ?? m?.name;
  return typeof n === 'string' && n.trim() ? n.trim() : null;
}

/** The app's display name for the host's mail dialog, its id when the catalogue cannot be read. */
async function displayNameOf(pluginId: string): Promise<string> {
  try {
    return (await manifestNameOf(pluginId)) ?? pluginId;
  } catch (err) {
    console.warn('[mail.outbox] app name unread, the dialog shows its id:', err);
    return pluginId;
  }
}

/** Between two checks of the mailbox asked by one app (`mail.outboxInbound`). */
export const INBOUND_GAP_MS = 20_000;
/** Above main's own bound for one check (45 s), so its verdict arrives before this one. */
const INBOUND_IPC_MS = 60_000;
/** Per app: a check in flight, or when the last one ended. */
const inboundChecks = new Map<string, 'running' | number>();
/** Tests only: forget every app's last check. */
export function __resetInboundChecksForTests(): void {
  inboundChecks.clear();
}

/** One board request per cartridge per BOARD_REQUEST_GAP_MS (lib/cartridgeBoard). */
const boardThrottle = makeBoardThrottle();

/** A `{ success, data, error }` answer from main as the cartridge's result, or its error thrown. */
function unwrap<T>(res: { success: boolean; data?: T; error?: string }, what: string): T {
  if (!res?.success) throw new Error(res?.error || `${what} failed`);
  return res.data as T;
}

/**
 * One :7799 memory method, run in main for this cartridge (doc 288 §10). The
 * id is the bridge's, never the payload's; main applies the CUSTOM vault rules.
 */
async function sdkMemoryCall(pluginId: string, method: string, payload: unknown): Promise<unknown> {
  const params = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
  return unwrap(await window.mnemo.sdkApps.cartridgeCall({ cartridgeId: pluginId, method, params }), method);
}

/** The ecosystem a vulns.mirror* call names (main refuses anything it does not hold); undefined means npm. */
/** The registry a marks action names; main refuses anything off its closed list. */
const registryOf = (payload: unknown): string =>
  payload && typeof payload === 'object' && typeof (payload as { registry?: unknown }).registry === 'string'
    ? (payload as { registry: string }).registry
    : '';

const ecosystemOf = (payload: unknown): string | undefined => {
  const e = (payload as { ecosystem?: unknown } | null | undefined)?.ecosystem;
  return typeof e === 'string' ? e : undefined;
};

/** Mnemosyne MCP bridge + store + translator actions. */
export const cartridgeActions: Record<string, ActionConfig> = {
  ...hermesActions,
  ...studioActions,
  ...translatorActions,
  ...youtubeActions,
  ...founderActions,

  // ── Mnemosyne MCP Bridge ─────────────────────────────────────────
  // Routes cartridge requests to existing preload APIs.
  // query/prime → model.infer  |  status → vault.memoryStats
  // focus → vault.scanTree     |  ingest → conversation.vectorize
  'mnemosyne.query': {
    permission: 'vault:read',
    handler: async ({ payload }) => {
      const query = typeof payload?.query === 'string' ? payload.query.slice(0, 2000) : '';
      if (!query) throw new Error('mnemosyne.query requires a non-empty string query (max 2000 chars)');
      try {
        // The model pipeline's real request shape is InferRequest — `prompt` +
        // `systemPrompt` (modelHandlers.ts). This handler used to send a
        // `messages`/`useVault` shape that no layer reads: the prompt arrived
        // undefined, RAG embedded an empty string, and every cartridge query
        // came back hollow. RAG is on by default, which is the point of this
        // action: it answers from the user's memory, like the chat does.
        const result = await window.mnemo.model.infer({
          prompt: query,
          systemPrompt: 'You are Mnemosyne, the user\'s AI memory cortex. Answer from the memory (vault) context provided. Be concise and precise.',
          maxTokens: 2048,
        });
        return result;
      } catch (err) {
        throw new Error(`Query failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  },
  'mnemosyne.status': {
    permission: 'vault:read',
    handler: async () => {
      try {
        const [memStats, modelStatus] = await Promise.all([
          window.mnemo.vault.memoryStats(),
          window.mnemo.model.getStatus(),
        ]);
        return {
          vaultReady: memStats.success,
          state: memStats.success ? 'online' : 'offline',
          vaults: memStats.success ? memStats.stats : [],
          model: modelStatus,
          chronicleCount: memStats.success
            ? memStats.stats.reduce((sum, v) => sum + (v.chronicleCount || 0), 0)
            : 0,
        };
      } catch (err) {
        // Same shape as the success branch (`vaults`/`model` included, empty/null
        // rather than absent) — a cartridge reading `.vaults.length` or `.model`
        // after an "offline" state must not crash on a field the happy path
        // always provides.
        console.warn('[mnemosyne.status] failed, reporting offline:', err);
        return { vaultReady: false, state: 'offline', vaults: [], model: null, chronicleCount: 0 };
      }
    }
  },
  'mnemosyne.prime': {
    permission: 'vault:read',
    handler: async () => {
      try {
        // Build a session briefing from vault stats + recent conversations
        const [memStats, convList] = await Promise.all([
          window.mnemo.vault.memoryStats(),
          window.mnemo.conversation.list(),
        ]);
        const vaultSummary = memStats.success
          ? memStats.stats.map(v => `• ${v.displayName}: ${v.chronicleCount ?? '—'} chronicles (${v.state})`).join('\n')
          : 'No vaults available';
        const recentConvs = (convList as unknown as ConvMeta[]).slice(0, 5)
          .map(c => `• ${c.title || c.id} (${c.updatedAt || 'unknown'})`)
          .join('\n');
        return `📋 Session Briefing\n\n🗄️ Vaults:\n${vaultSummary}\n\n💬 Recent conversations:\n${recentConvs || 'None'}`;
      } catch (err) {
        throw new Error(`Prime failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  },
  'mnemosyne.focus': {
    permission: 'vault:read',
    handler: async ({ payload }) => {
      const filePath = typeof payload?.filePath === 'string' ? payload.filePath.slice(0, 500) : '';
      if (!filePath) throw new Error('mnemosyne.focus requires a non-empty filePath string');
      if (filePath.includes('..')) {
        throw new Error('Invalid file path: path traversal not allowed');
      }
      // Read the file and return its content (renderer can use for context)
      const result = await window.mnemo.dialog.readFile(filePath);
      if (!result.success) throw new Error(result.error || 'Failed to read file');
      return { filePath, content: result.content?.slice(0, 10000) };
    }
  },
  // Write one chronicle into a vault and return its chronicleId. Same pipeline
  // as social.ingest: routePulse, PromptShield, SHA-256 dedup, persistence.
  // (It formerly embedded the text, discarded the vector and answered success
  // without storing anything — a cartridge could "remember" and keep nothing.)
  // ── Local OSV mirror (MnemoVulns, doc 135) ─────────────────────────────
  // Download and update return at once; the cartridge polls the status. A
  // refusal from main is thrown, never answered as an empty state.
  // Ungated on purpose, like cockpit.state: the cartridge asks it when its
  // window opens, and a gated read there would raise the permission dialog on
  // nobody's gesture. It reveals only whether a public database is on disk.
  'vulns.mirrorStatus': {
    handler: async ({ payload }) => unwrap(await window.mnemo.vulns.mirrorStatus(ecosystemOf(payload)), 'mirrorStatus'),
  },
  'vulns.mirrorDumpSize': {
    permission: 'vulns:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.vulns.mirrorDumpSize(ecosystemOf(payload)), 'mirrorDumpSize'),
  },
  'vulns.mirrorDownload': {
    permission: 'vulns:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.vulns.mirrorDownload(ecosystemOf(payload)), 'mirrorDownload'),
  },
  'vulns.mirrorUpdate': {
    permission: 'vulns:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.vulns.mirrorUpdate(ecosystemOf(payload)), 'mirrorUpdate'),
  },
  'vulns.mirrorCancel': {
    permission: 'vulns:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.vulns.mirrorCancel(ecosystemOf(payload)), 'mirrorCancel'),
  },
  'vulns.mirrorQuery': {
    permission: 'vulns:mirror',
    handler: async ({ payload }) => {
      const names = Array.isArray(payload?.names) ? payload.names.filter((n: unknown): n is string => typeof n === 'string') : null;
      if (!names) throw new Error('vulns.mirrorQuery requires names: string[]');
      return unwrap(await window.mnemo.vulns.mirrorQuery(names, ecosystemOf(payload)), 'mirrorQuery');
    },
  },

  // ── Trademark registries (MnemoMarks, doc 135 §7) ──────────────────────
  // The key is sealed in main; no action ever returns it.
  // Ungated, like vulns.mirrorStatus: asked when the window opens, it reveals
  // only THAT a key is stored, and a gated read would raise the dialog on nobody's gesture.
  'marks.keyState': {
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.keyState(registryOf(payload)), 'keyState'),
  },
  'marks.keySet': {
    permission: 'marks:registry',
    handler: async ({ payload }) => {
      if (typeof payload?.key !== 'string') throw new Error('marks.keySet requires key: string');
      return unwrap(await window.mnemo.marks.keySet(registryOf(payload), payload.key), 'keySet');
    },
  },
  'marks.keyClear': {
    permission: 'marks:registry',
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.keyClear(registryOf(payload)), 'keyClear'),
  },
  'marks.verify': {
    permission: 'marks:registry',
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.verify(registryOf(payload)), 'verify'),
  },

  // Ungated, like vulns.mirrorStatus: it reveals only whether a public register is on disk.
  'marks.mirrorStatus': {
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.mirrorStatus(registryOf(payload)), 'mirrorStatus'),
  },
  'marks.mirrorPlan': {
    permission: 'marks:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.mirrorPlan(registryOf(payload)), 'mirrorPlan'),
  },
  'marks.mirrorDownload': {
    permission: 'marks:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.mirrorDownload(registryOf(payload)), 'mirrorDownload'),
  },
  'marks.mirrorCancel': {
    permission: 'marks:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.mirrorCancel(registryOf(payload)), 'mirrorCancel'),
  },
  'marks.mirrorRemove': {
    permission: 'marks:mirror',
    handler: async ({ payload }) => unwrap(await window.mnemo.marks.mirrorRemove(registryOf(payload)), 'mirrorRemove'),
  },
  'marks.search': {
    permission: 'marks:mirror',
    handler: async ({ payload }) => {
      const names = Array.isArray(payload?.names) ? payload.names.filter((n: unknown): n is string => typeof n === 'string') : null;
      if (!names) throw new Error('marks.search requires names: string[]');
      return unwrap(await window.mnemo.marks.search(names), 'search');
    },
  },

  'mnemosyne.ingest': {
    permission: 'vault:write',
    handler: async ({ pluginId, payload }) => {
      const content = typeof payload?.content === 'string' ? payload.content.slice(0, 50000) : '';
      if (!content) throw new Error('mnemosyne.ingest requires non-empty content (max 50000 chars)');
      const res = await window.mnemo.social.ingest({
        vault: typeof payload?.vault === 'string' ? payload.vault : undefined,
        content,
        spineType: typeof payload?.spineType === 'string' ? payload.spineType : undefined,
        // The trusted caller, so main can refuse another app's sandbox (doc 58 R2).
        appId: pluginId,
        ...(typeof payload?.sourceRef === 'string' ? { sourceRef: payload.sourceRef } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Ingest failed');
      return res.data;
    }
  },

  // ── The SDK memory surface, through the bridge (doc 288 §10) ─────────
  // An enforced cartridge frame reaches no port of this machine, :7799
  // included. These run the :7799 methods in main, for the caller's id, on
  // custom vaults only (no core vault, no other app's sandbox, no server
  // space). Each answers what the method answers on :7799.
  'memory.vaults': {
    permission: 'vault:read',
    handler: async ({ pluginId }) => sdkMemoryCall(pluginId, 'sdk.vaults.list', {}),
  },
  'memory.ask': {
    permission: 'vault:read',
    handler: async ({ pluginId, payload }) => sdkMemoryCall(pluginId, 'sdk.ask', payload),
  },
  'memory.spineAssignments': {
    permission: 'vault:read',
    handler: async ({ pluginId, payload }) => sdkMemoryCall(pluginId, 'sdk.spine.assignments', payload),
  },
  'memory.dreamBridges': {
    permission: 'vault:read',
    handler: async ({ pluginId, payload }) => sdkMemoryCall(pluginId, 'sdk.dream.bridges', payload),
  },
  'memory.ingest': {
    permission: 'vault:write',
    handler: async ({ pluginId, payload }) => sdkMemoryCall(pluginId, 'sdk.ingest', payload),
  },

  // Re-read this cartridge's manifest from disk and REPORT which of the asked
  // permissions it now holds. Enforcement uses the registry built at startup,
  // so a manifest that gained a permission stayed refused until a restart.
  //
  // Ungated on purpose: a permission check that itself needed a permission
  // would be a locked door with the key inside. It GRANTS nothing — discover()
  // re-scans manifests the user owns on disk (a cartridge is an iframe and
  // cannot write them) and the answer is a boolean, not an authorisation. The
  // id comes from the trusted caller, never the payload, so no cartridge can
  // ask about another.
  'permissions.refresh': {
    handler: async ({ pluginId, payload }) => {
      const asked = Array.isArray(payload?.permissions)
        ? payload.permissions.filter((p: unknown): p is string => typeof p === 'string').slice(0, 12)
        : [];
      const rescan = await window.mnemo.plugins.discover();
      if (!rescan.success) throw new Error(rescan.error || 'Could not re-read the cartridge manifests');
      const granted: Record<string, boolean> = {};
      for (const permission of asked) {
        const res = await window.mnemo.plugins.verifyPermission(pluginId, permission);
        granted[permission] = !!(res.success && res.isAuthorized);
      }
      return { granted };
    }
  },

  // ── Social Engine Data Plane ────────────────────────────────────────
  // Real vault ingest/query + host-side fetch for the multi-network hub.
  'social.ingest': {
    permission: 'vault:write',
    handler: async ({ pluginId, payload }) => {
      const content = typeof payload?.content === 'string' ? payload.content : '';
      if (!content) throw new Error('social.ingest requires non-empty content');
      const res = await window.mnemo.social.ingest({
        vault: typeof payload?.vault === 'string' ? payload.vault : undefined,
        content,
        spineType: typeof payload?.spineType === 'string' ? payload.spineType : undefined,
        checksum: typeof payload?.checksum === 'string' ? payload.checksum : undefined,
        appId: pluginId,
        // The IPC has persisted sourceRef since [SOURCE-REF]; this action was
        // dropping it, so a cartridge could not tag what it wrote and a later
        // human-gated forget had nothing to target.
        ...(typeof payload?.sourceRef === 'string' ? { sourceRef: payload.sourceRef } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Ingest failed');
      return res.data;
    }
  },
  'social.query': {
    permission: 'vault:read',
    handler: async ({ pluginId, payload }) => {
      const res = await window.mnemo.social.query({
        vault: typeof payload?.vault === 'string' ? payload.vault : undefined,
        limit: typeof payload?.limit === 'number' ? payload.limit : undefined,
        appId: pluginId,
      });
      if (!res.success) throw new Error(res.error || 'Query failed');
      return res.data;
    }
  },
  'social.fetch': {
    permission: 'vault:read',
    handler: async ({ pluginId, payload }) => {
      const url = typeof payload?.url === 'string' ? payload.url : '';
      if (!url) throw new Error('social.fetch requires a url');
      // `fresh`: a person's click, not a timer (doc 284 §10 line 4).
      // `appId` is the caller's id, never the payload's: the strict mode judges
      // the address against THIS cartridge's manifest (doc 284 §12.6).
      const res = await window.mnemo.social.fetch({ url, ...(payload?.fresh === true ? { fresh: true } : {}), appId: pluginId });
      if (!res.success) throw new Error(res.error || 'Fetch failed');
      return res.data;
    }
  },

  // [DOC-214 §7] One WHOLE page read on this machine, for the Translator: title,
  // date, every text block (no selection against a question). Same gate as
  // social.fetch (`vault:read`, decision C8: hostFetch, https only). Answers
  // `{ success, data | error }`; the error is a code the cartridge says in words.
  'web.readPage': {
    permission: 'vault:read',
    handler: async ({ pluginId, payload }) => {
      const url = typeof payload?.url === 'string' ? payload.url.trim().slice(0, 2048) : '';
      if (!url) throw new Error('web.readPage requires a url');
      // The caller's id, never the payload's (doc 284 §12.6).
      return window.mnemo.web.readPage(url, pluginId);
    }
  },

  // ── Durable cartridge settings (doc 73) ──────────────────────────────
  // Ungated on purpose: this is the cartridge's OWN blob, namespaced by the
  // caller's id and size-capped — the same trust level as the localStorage
  // it backs up, with none of its fragility. Prompting for "may I remember
  // your own settings?" would be noise that teaches users to click through.
  'state.get': {
    handler: async ({ pluginId }) => {
      const res = await window.mnemo.cartridgeState.get({ cartridgeId: pluginId });
      if (!res.success) throw new Error(res.error || 'State read failed');
      return res.data;
    }
  },
  'state.set': {
    handler: async ({ pluginId, payload }) => {
      const state = payload?.state;
      if (!state || typeof state !== 'object') throw new Error('state.set requires a state object');
      const res = await window.mnemo.cartridgeState.set({
        cartridgeId: pluginId,
        state: state as Record<string, unknown>,
      });
      if (!res.success) throw new Error(res.error || 'State write failed');
      return res.data;
    }
  },

  // ── Background watch (doc 72) ────────────────────────────────────────
  // A cartridge is an iframe: it cannot notice what arrived while closed.
  // These four let it hand the host a declarative watch and read the
  // result. The cartridge id is taken from the CALLER, never the payload —
  // no cartridge may register a watch, or read an inbox, under another's
  // name.
  'watch.register': {
    permission: 'watch:background',
    handler: async ({ pluginId, payload }) => {
      const res = await window.mnemo.watch.register({
        cartridgeId: pluginId,
        // Derived from the bridge signature rather than the ambient name:
        // global.d.ts is a module, so its interfaces are not visible here.
        targets: Array.isArray(payload?.targets)
          ? payload.targets as Parameters<typeof window.mnemo.watch.register>[0]['targets']
          : [],
        intervalMin: typeof payload?.intervalMin === 'number' ? payload.intervalMin : undefined,
        notify: payload?.notify !== false,
      });
      if (!res.success) throw new Error(res.error || 'Watch registration failed');
      return res.data;
    }
  },
  'watch.unregister': {
    permission: 'watch:background',
    handler: async ({ pluginId }) => {
      const res = await window.mnemo.watch.unregister({ cartridgeId: pluginId });
      if (!res.success) throw new Error(res.error || 'Watch unregistration failed');
      return res.data;
    }
  },
  'watch.inbox': {
    permission: 'watch:background',
    handler: async ({ pluginId }) => {
      const res = await window.mnemo.watch.inbox({ cartridgeId: pluginId });
      if (!res.success) throw new Error(res.error || 'Watch inbox unavailable');
      const status = await window.mnemo.watch.status({ cartridgeId: pluginId });
      // The status rides along so the cartridge can say WHY an empty inbox
      // is empty — nothing new, or the last run failed.
      return { ...res.data, status: status.success ? status.data : null };
    }
  },
  'watch.clearInbox': {
    permission: 'watch:background',
    handler: async ({ pluginId, payload }) => {
      const ids = Array.isArray(payload?.ids)
        ? payload.ids.filter((i: unknown): i is string => typeof i === 'string')
        : undefined;
      const res = await window.mnemo.watch.clearInbox({ cartridgeId: pluginId, ids });
      if (!res.success) throw new Error(res.error || 'Watch inbox clear failed');
      return res.data;
    }
  },

  // ── GitHub Watch (doc 193) ───────────────────────────────────────────
  // The founder's GitHub, read in main with the sealed token: the rows
  // cross, the token never does. Founders only, re-checked in main.
  'githubWatch.snapshot': {
    permission: 'license:admin',
    handler: async () => {
      const res = await withIpcTimeout(window.mnemo.githubWatch.snapshot(), 'githubWatch.snapshot', 15_000);
      if (!res.success) throw new Error(res.error || 'GitHub Watch unavailable');
      return res.data;
    }
  },
  'githubWatch.checkNow': {
    permission: 'license:admin',
    handler: async ({ payload }) => {
      const volets = Array.isArray(payload?.volets)
        ? payload.volets.filter((v: unknown): v is 'participation' | 'inbound' | 'repos' | 'follow' =>
          v === 'participation' || v === 'inbound' || v === 'repos' || v === 'follow')
        : undefined;
      // A full pass spaces its calls one second apart; main bounds it at two minutes.
      const res = await withIpcTimeout(window.mnemo.githubWatch.checkNow(volets ? { volets } : undefined), 'githubWatch.checkNow', 130_000);
      if (!res.success) throw new Error(res.error || 'GitHub Watch check failed');
      return res.data;
    }
  },
  // One PR or issue in full, read on a click; only a repo name and a number cross.
  'githubWatch.detail': {
    permission: 'license:admin',
    handler: async ({ payload }) => {
      const repo = typeof payload?.repo === 'string' ? payload.repo : '';
      const number = typeof payload?.number === 'number' ? payload.number : NaN;
      const res = await withIpcTimeout(window.mnemo.githubWatch.detail({ repo, number }), 'githubWatch.detail', 70_000);
      if (!res.success) throw new Error(res.error || 'GitHub Watch detail unavailable');
      return res.data;
    }
  },
  'githubWatch.setFollows': {
    permission: 'license:admin',
    handler: async ({ payload }) => {
      const strings = (v: unknown): string[] =>
        Array.isArray(v) ? v.filter((s: unknown): s is string => typeof s === 'string') : [];
      const res = await withIpcTimeout(
        window.mnemo.githubWatch.setFollows({ creators: strings(payload?.creators), projects: strings(payload?.projects) }),
        'githubWatch.setFollows',
        15_000,
      );
      if (!res.success) throw new Error(res.error || 'GitHub Watch follows not saved');
      return res.data;
    }
  },

  // The Hermes cockpit family (~35 actions, all behind `hermes:control`) lives
  // in ./pluginHermesActions and is spread in below.
  // ── Plugin Manager Bridge (MnemoHub Store) ──────────────────────────
  'plugins.getInstalled': {
    permission: 'vault:read',
    handler: async () => window.mnemo.plugins.getInstalled()
  },
  'plugins.install': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const id = typeof payload?.id === 'string' ? payload.id.slice(0, 200) : '';
      const gitUrl = typeof payload?.gitUrl === 'string' ? payload.gitUrl.slice(0, 500) : '';
      if (!id || !gitUrl) throw new Error('plugins.install requires id and gitUrl');
      // Block non-https git URLs for security
      if (!gitUrl.startsWith('https://')) throw new Error('Only HTTPS git URLs are allowed');
      return window.mnemo.plugins.install(id, gitUrl);
    }
  },
  'plugins.uninstall': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const id = typeof payload?.id === 'string' ? payload.id.slice(0, 200) : '';
      if (!id) throw new Error('plugins.uninstall requires id');
      return window.mnemo.plugins.uninstall(id);
    }
  },
  // Opens the Mnemosyne Hub on this cartridge's own page, where its update is offered (doc 142 §4.2). Installs nothing; the id is the bridge's, never the payload's. `opened: false` when no Hub heard it.
  'hub.showUpdate': {
    handler: ({ pluginId }) => ({ opened: openHubAt(pluginId) === 'opened' }),
  },
  // Opens Mnemosyne's Settings on the page where a feature this cartridge uses is installed ('theia' = Images, 'ocr'). Only from a click in the frame, and only those pages: never the keys, the vaults or the developer page.
  'settings.open': {
    handler: ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const page = payload?.page;
      if (!(CARTRIDGE_SETTINGS_PAGES as readonly unknown[]).includes(page)) throw new Error('UNKNOWN_SETTINGS_PAGE');
      openSettingsAt(installDoorLink(page as CartridgeSettingsPage));
      return { page };
    },
  },
  // A cartridge opens one more window of ITSELF (Parts detaches a model into
  // its own window). Ungated: the id is the trusted caller's, never the
  // payload's, so no cartridge can open another one this way. The page gets
  // the instance token in its URL and nothing else; main caps how many.
  'plugins.detach': {
    handler: async ({ pluginId, payload }) => {
      const instance = typeof payload?.instance === 'string' ? payload.instance : '';
      const res = await window.mnemo.plugins.launchWindow(pluginId, { instance });
      if (!res?.success) throw new Error(res?.error || 'DETACH_FAILED');
      return { opened: true };
    }
  },
  // A cartridge lays its OWN declared windows out on ITS OWN desktop (named
  // after it, found or created empty) and the camera frames them: MnemoClio's
  // exploded view. Ungated for the three reasons lib/cartridgeBoard gives —
  // own windows only, own desktop name, and only right after the person used
  // the frame (`NOT_FROM_A_GESTURE`), at most once every 2 s (`TOO_SOON`).
  'canvas.openBoard': {
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const res = await withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled');
      if (!res?.success) throw new Error(`INSTALLED_UNREADABLE: ${res?.error ?? 'no answer'}`);
      const plugin = ((res.plugins ?? []) as Array<{ id: string; manifest?: Record<string, unknown> }>).find(p => p.id === pluginId);
      if (!plugin?.manifest) throw new Error('NOT_INSTALLED');
      const declared = Array.isArray(plugin.manifest.widgets) ? plugin.manifest.widgets as BoardWidgetDecl[] : [];
      const req = parseBoardRequest(payload, declared);
      if (!req.ok) throw new Error(req.detail ? `${req.error}: ${req.detail}` : req.error);
      if (!boardThrottle(pluginId, Date.now())) throw new Error('TOO_SOON');
      const desktop = boardDesktopName(plugin.manifest, pluginId);
      const here = payload?.here === true;
      const detail: CartridgeBoardDetail = {
        pluginId, manifest: plugin.manifest, desktopName: desktop, windows: req.windows,
        ...(here ? { here } : {}), ...(req.fill ? { fill: req.fill } : {}), ...(payload?.replace === true ? { replace: true } : {}),
      };
      window.dispatchEvent(new CustomEvent(CARTRIDGE_BOARD_EVENT, { detail }));
      const outcome = detail.outcome ?? 'unheard';
      if (outcome !== 'opened') throw new Error(`BOARD_${outcome.toUpperCase()}`);
      return here ? { opened: true, here: true } : { opened: true, desktop };
    }
  },
  // Back from a cartridge's board to the desktop its board was opened from (this session).
  // Same gesture rule and the same throttle as opening: switching the board is a movement.
  'canvas.leaveBoard': {
    handler: async ({ pluginId, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      if (!boardThrottle(pluginId, Date.now())) throw new Error('TOO_SOON');
      const detail: CartridgeLeaveDetail = { pluginId };
      window.dispatchEvent(new CustomEvent(CARTRIDGE_BOARD_LEAVE_EVENT, { detail }));
      const outcome = detail.outcome ?? 'unheard';
      if (outcome !== 'returned') throw new Error(`BOARD_${outcome.toUpperCase()}`);
      return { returned: true };
    }
  },
  // Bring the orb onto the board, listening (doc 123: the microphone stays with
  // the host, so a cartridge with a voice of its own hands it to her). Ungated
  // like the board: it needs a click in the frame, and it only opens what the
  // rail's orb button opens, never a microphone of the cartridge's own.
  'orb.summon': {
    handler: async ({ pluginId, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const detail: OrbSummonDetail = { pluginId };
      window.dispatchEvent(new CustomEvent(ORB_SUMMON_EVENT, { detail }));
      if (detail.outcome !== 'summoned') throw new Error('ORB_UNHEARD');
      // Called from inside this app: she works for it until the chip's ×, the
      // rail, her leaving or the app's window closing. Attached at once under
      // the id; the name follows. Reading the catalogue first made the cartridge
      // wait up to 15 s while it waits 5 (verifier, 2026-10-21).
      attachOrb(pluginId, pluginId);
      void nameTheAttachment(pluginId);
      return { summoned: true };
    }
  },
  // [DOC-214 D9] A text into the chat as a DOCUMENT attachment, with a draft
  // in the composer: the top visible chat takes it, or a new one opens (routed
  // like the gallery's images). Nothing is sent: the person reads and presses
  // Send. Ungated like the orb, and like it refused without a click in the
  // frame: a cartridge does not push into the chat on its own. A cartridge in
  // its own window has no board to route to: CHAT_UNHEARD, never « attached »
  // (the orb's ORB_UNHEARD rule).
  'chat.attachDocument': {
    handler: ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const detail = chatDocumentFrom(payload?.name, payload?.text, payload?.draft);
      if (!detail) throw new Error('chat.attachDocument requires a name and a non-empty text');
      if (!attachDocumentToChat(detail)) throw new Error('CHAT_UNHEARD');
      return { attached: true, truncated: detail.document.truncated };
    }
  },
  'plugins.launch': {
    permission: 'vault:read',
    handler: async ({ payload }) => {
      const id = typeof payload?.id === 'string' ? payload.id.slice(0, 200) : '';
      if (!id) throw new Error('plugins.launch requires id');
      return window.mnemo.plugins.launchWindow(id);
    }
  },
  // The USER's own credit balance — read-only, their own wallet, nothing about
  // anyone else (the founder-side ledgers stay behind license:admin). A creation
  // cartridge snapshots `usedUsdMicro` around a generation to tell the user what
  // that generation actually cost: the metered amount, never an estimate.
  'credits.status': {
    permission: 'metrics:read',
    handler: async () => window.mnemo.credits.status()
  },
  // Whether this install holds an Engramm license, as ONE word: active, inactive
  // or unknown (nobody could check — never read it as a refusal). No wallet, no
  // token, no expiry. Ungated: a cartridge asks at boot to draw its limits, and a
  // permission dialog there would fire on nobody's gesture. A cartridge-side gate
  // is commercial, not security (see cartridgeLicense.ts).
  'license.status': {
    handler: async () => readCartridgeLicense(() => window.mnemo.license.getStatus()),
  },
  // Open the wallet, where a license is bought or asked for. The cartridge calls
  // it from its own "get a license" button; the host decides what the wallet
  // shows, the cartridge never builds a purchase flow of its own.
  'license.offer': {
    handler: async () => {
      window.dispatchEvent(new CustomEvent('mnemo:open-wallet'));
      return { opened: true };
    },
  },
  // Open the wallet's « Add credit » sheet: the packs and their confirmation.
  // The cartridge calls it from its own « Buy credits » button under a refusal
  // for want of credit (Vitrine Studio's clips and pictures). The host shows the
  // packs and opens the checkout; the cartridge never sees a link or a price
  // list. Only from a click in the frame: a cartridge cannot pop the wallet.
  'credits.offer': {
    handler: ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      requestCreditPurchase();
      return { opened: true };
    },
  },
  // Dev-link bridge (Muse): a builder cartridge scaffolds a REAL cartridge in
  // the user's app space, so it must be able to link that folder and open it
  // in its own Mnemosyne window — otherwise the user has to leave the flow and
  // link it by hand. Same trust model as `app.clone`: the cartridge collects
  // explicit user consent in its own UI, and the REAL enforcement stays
  // main-side (plugins:linkDev requires a valid mnemo-plugin.json, refuses id
  // conflicts, and gates the 2nd+ link behind the dev.linkExtra license).
  'plugins.getLinkedDev': {
    permission: 'vault:read',
    handler: async () => window.mnemo.plugins.getLinkedDev()
  },
  'plugins.linkDev': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const dirPath = typeof payload?.dirPath === 'string' ? payload.dirPath.slice(0, 500) : '';
      if (!dirPath) throw new Error('plugins.linkDev requires dirPath');
      return window.mnemo.plugins.linkDev(dirPath);
    }
  },
  'plugins.unlinkDev': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const dirPath = typeof payload?.dirPath === 'string' ? payload.dirPath.slice(0, 500) : '';
      if (!dirPath) throw new Error('plugins.unlinkDev requires dirPath');
      return window.mnemo.plugins.unlinkDev(dirPath);
    }
  },

  // ── App sandbox vault ─────────────────────────────────────────────
  // A cartridge may ensure exactly ONE vault: its own walled-off sandbox
  // (doc 58). The app id is the TRUSTED pluginId of the bridge — never the
  // payload — so a cartridge can never claim another app's vault. Returns
  // { vault, created, unlocked }; `vault` is the name to target in
  // social.ingest / social.query calls.
  // Delete a project FOLDER a creation cartridge scaffolded — the destructive
  // half of "delete my project, files included". The generic host-side
  // dialog.deleteDirectory stays unexposed; this one is fenced main-side
  // (home-scoped, min depth 2, and the folder must carry a project manifest
  // marker), and the cartridge must collect the human's confirmation first —
  // same trust model as app.clone.
  'dialog.deleteProjectDir': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const dirPath = typeof payload?.dirPath === 'string' ? payload.dirPath.slice(0, 500) : '';
      if (!dirPath) throw new Error('dialog.deleteProjectDir requires dirPath');
      return window.mnemo.dialog.deleteProjectDir(dirPath);
    }
  },
  // Read ONE device on the user's own network (doc 94). The cartridge id comes
  // from the bridge, never the payload, so an app cannot spend another one's
  // grants; main asks the human at first use, per host:port, and refuses
  // anything that does not resolve inside the LAN. There is no lan.revoke on
  // purpose: taking a door back is the human's, and an app able to call it
  // could tidy away the record of what it had been given.
  'lan.fetch': {
    permission: 'net:lan',
    handler: async ({ pluginId, payload }) => {
      const p = payload as { url?: unknown; name?: unknown; authorization?: unknown; accept?: unknown };
      const url = typeof p?.url === 'string' ? p.url.slice(0, 2000) : '';
      if (!url) throw new Error('lan.fetch requires url');
      return window.mnemo.lan.fetch({
        cartridgeId: pluginId,
        ...(typeof p?.name === 'string' ? { cartridgeName: p.name.slice(0, 120) } : {}),
        url,
        ...(typeof p?.authorization === 'string' ? { authorization: p.authorization } : {}),
        ...(typeof p?.accept === 'string' ? { accept: p.accept } : {}),
      });
    }
  },
  // A public HTTPS server the person named (doc 288 §9): the LAN door's twin,
  // asked per host:port, GET only, never a redirect. What lets a cartridge read
  // user-chosen servers while its frame reaches none (the Partner Console).
  'server.fetch': {
    permission: 'net:servers',
    handler: async ({ pluginId, payload }) => {
      const p = payload as { url?: unknown; name?: unknown; authorization?: unknown; accept?: unknown };
      const url = typeof p?.url === 'string' ? p.url.slice(0, 2000) : '';
      if (!url) throw new Error('server.fetch requires url');
      return window.mnemo.server.fetch({
        cartridgeId: pluginId,
        ...(typeof p?.name === 'string' ? { cartridgeName: p.name.slice(0, 120) } : {}),
        url,
        ...(typeof p?.authorization === 'string' ? { authorization: p.authorization } : {}),
        ...(typeof p?.accept === 'string' ? { accept: p.accept } : {}),
      });
    }
  },
  // The doors THIS cartridge holds, so it can show them and explain a refusal.
  // Scoped to the caller: an app learns nothing about what any other was given.
  'lan.grants': {
    permission: 'net:lan',
    handler: async ({ pluginId }) => {
      const res = await window.mnemo.lan.grants();
      return { success: res.success, data: { hosts: res.data?.[pluginId] ?? [] }, error: res.error };
    }
  },
  // Breach Watch (doc 141 §4): whether the person's own HIBP key is stored, when
  // and how it is sealed. Never the key: there is no action that returns it.
  'breach.keyState': {
    permission: 'breach:lookup',
    handler: async () => unwrap(await window.mnemo.breach.keyState(), 'breach.keyState'),
  },
  // The key, typed once in the cartridge and sealed in main. Rejects with
  // EMPTY · HAS_WHITESPACE · LOOKS_LIKE_URL · SEAL_REFUSED.
  'breach.setKey': {
    permission: 'breach:lookup',
    handler: async ({ payload }) => {
      const key = typeof (payload as { key?: unknown })?.key === 'string' ? (payload as { key: string }).key.slice(0, 200) : '';
      return unwrap(await window.mnemo.breach.setKey({ key }), 'breach.setKey');
    },
  },
  // Deletes the sealed key file.
  'breach.removeKey': {
    permission: 'breach:lookup',
    handler: async () => unwrap(await window.mnemo.breach.removeKey(), 'breach.removeKey'),
  },
  // Which known breaches one email is in, sent to Have I Been Pwned with the
  // person's key. Main refuses (NOT_DECLARED) any email this cartridge did not
  // save in its own profile: the id comes from the bridge, never the payload.
  'breach.lookup': {
    permission: 'breach:lookup',
    handler: async ({ pluginId, payload }) => {
      const account = typeof (payload as { account?: unknown })?.account === 'string' ? (payload as { account: string }).account.slice(0, 320) : '';
      if (!account) throw new Error('MISSING_ACCOUNT');
      const res = await window.mnemo.breach.lookup({ cartridgeId: pluginId, account });
      // A rejection only carries a message, so HIBP's wait rides in it
      // ("RATE_LIMITED retryAfter=3"); without this the host measured it and
      // nobody could ever read it.
      const wait = !res.success && res.data && 'retryAfterSec' in res.data ? res.data.retryAfterSec : undefined;
      if (!res.success && typeof wait === 'number') throw new Error(`${res.error ?? 'RATE_LIMITED'} retryAfter=${wait}`);
      return unwrap(res, 'breach.lookup');
    },
  },
  // ProspectionCRM's places door (doc 198 §16). Ungated, like marks.keyState:
  // asked when Settings opens, it reveals only THAT a key is stored, and a gated
  // read would raise the dialog on nobody's gesture.
  'places.keyState': {
    handler: async () => unwrap(await window.mnemo.places.keyState(), 'places.keyState'),
  },
  // The person's own Apify key, typed once and sealed in main.
  'places.setKey': {
    permission: 'places:lookup',
    handler: async ({ payload }) => {
      const key = typeof (payload as { key?: unknown })?.key === 'string' ? (payload as { key: string }).key.slice(0, 200) : '';
      return unwrap(await window.mnemo.places.setKey({ key }), 'places.setKey');
    },
  },
  'places.removeKey': {
    permission: 'places:lookup',
    handler: async () => unwrap(await window.mnemo.places.removeKey(), 'places.removeKey'),
  },
  // ONE company on Google Maps, billed on the person's Apify account. Main
  // builds the actor input (one place) and runs one lookup at a time per cartridge.
  'places.lookup': {
    permission: 'places:lookup',
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { query?: unknown; location?: unknown; language?: unknown };
      const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
      return unwrap(
        await window.mnemo.places.lookup({ cartridgeId: pluginId, query: str(p.query, 200), location: str(p.location, 200), language: str(p.language, 2) }),
        'places.lookup',
      );
    },
  },
  // Public Tenders' TED door (doc 254 lot 1). Ungated: the same public, keyless,
  // read-only notices the cartridge reads from the BOAMP without a gate; only
  // the transport differs (TED is POST without CORS). Main builds the query.
  'tenders.tedCounts': {
    handler: async ({ payload }) => {
      const p = (payload ?? {}) as { keys?: unknown; filters?: unknown };
      const keys = Array.isArray(p.keys) ? p.keys.filter((k): k is string => typeof k === 'string').slice(0, 60) : [];
      return unwrap(await window.mnemo.tenders.tedCounts({ keys, filters: p.filters }), 'tenders.tedCounts');
    },
  },
  'tenders.tedSearch': {
    handler: async ({ payload }) => {
      const p = (payload ?? {}) as { country?: unknown; region?: unknown; filters?: unknown; page?: unknown; lang?: unknown };
      const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
      return unwrap(
        await window.mnemo.tenders.tedSearch({
          country: s(p.country, 3), region: s(p.region, 5), filters: p.filters,
          page: typeof p.page === 'number' ? p.page : 1, lang: s(p.lang, 2),
        }),
        'tenders.tedSearch',
      );
    },
  },
  // E-mails an app hands the host to send (doc 198 §18.2, lib/cartridgeMailOutbox).
  // The app never sends: the host's dialog shows every message, the person
  // approves once, and each one leaves when the app asks for the next. No mail
  // account here: the app is told, and keeps its own way (a mailto: link).
  // A window over the board needs a click in the frame (`NOT_FROM_A_GESTURE`):
  // an app cannot raise it on a timer, under a click meant for something else.
  'mail.outboxOpen': {
    permission: 'mail:send',
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      // Loaded on the first batch, like the dialog itself: nothing of this is in the shell's boot.
      const { normalizeBatch, requestOutbox } = await import('../../lib/cartridgeMailOutbox');
      const batch = normalizeBatch((payload as { messages?: unknown } | null | undefined)?.messages);
      if (!batch.ok) throw new Error(batch.error);
      const status = await withIpcTimeout(window.mnemo.mail.status(), 'mail.status');
      const account = status?.success && status.data?.state === 'ok' && status.data.hasPassword ? status.data.account?.user : undefined;
      if (!account) throw new Error('NOT_CONFIGURED');
      const answer = await requestOutbox({ pluginId, appName: await displayNameOf(pluginId), account, messages: batch.messages });
      if (!answer.approved) throw new Error(answer.reason);
      return { approved: true, batchId: answer.batchId, count: batch.messages.length };
    },
  },
  // ONE message per call, so the app writes each result down before the next leaves.
  'mail.outboxNext': {
    permission: 'mail:send',
    handler: async ({ pluginId, payload }) => {
      const batchId = typeof (payload as { batchId?: unknown } | null | undefined)?.batchId === 'string' ? (payload as { batchId: string }).batchId.slice(0, 80) : '';
      const { outboxStore } = await import('../../lib/cartridgeMailOutbox');
      return outboxStore.next(batchId, pluginId);
    },
  },
  // « Did one of these addresses write since Mnemosyne OS wrote to it for me? »
  // Main bounds it to the addresses the person approved for THIS app, and
  // answers an address and a time: no subject, no body. One check at a time
  // per app and no more than one every INBOUND_GAP_MS: each check is a
  // connection to the person's mail server. Only after a click in the frame
  // (`NOT_FROM_A_GESTURE`): an app does not watch the mailbox on a timer.
  // An answer to the mail the host sent counts too, whoever sent it: it is
  // still said under the address written to, never under the one that answered.
  'mail.outboxInbound': {
    permission: 'mail:inbound',
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const raw = (payload as { addresses?: unknown } | null | undefined)?.addresses;
      const addresses = Array.isArray(raw) ? raw.filter((a): a is string => typeof a === 'string').map((a) => a.slice(0, 320)) : [];
      if (!addresses.length) throw new Error('BAD_REQUEST');
      const last = inboundChecks.get(pluginId);
      if (last === 'running') throw new Error('BUSY');
      if (typeof last === 'number' && Date.now() - last < INBOUND_GAP_MS) throw new Error('TOO_SOON');
      inboundChecks.set(pluginId, 'running');
      try {
        // Main bounds the whole check at 45 s; this only guards a bridge that never answers (rule 9).
        return unwrap(await withDeadlineCode(window.mnemo.mailOutbox.inbound({ app: pluginId, addresses }), 'TIMEOUT', INBOUND_IPC_MS), 'mail.outboxInbound');
      } finally {
        inboundChecks.set(pluginId, Date.now());
      }
    },
  },
  // kicad-cli on a KiCad project the HUMAN picked (doc 218 §5), same shape as
  // git:read below: main opens the file dialog, the project is named by an id
  // from THIS cartridge's list, and a job is one word from main's enum.
  'kicad.status': {
    permission: 'kicad:run',
    handler: async () => unwrap(await window.mnemo.kicad.status(), 'kicad.status'),
  },
  'kicad.declareProject': {
    permission: 'kicad:run',
    handler: async ({ pluginId }) => unwrap(await window.mnemo.kicad.declareProject({ pluginId }), 'kicad.declareProject'),
  },
  'kicad.projects': {
    permission: 'kicad:run',
    handler: async ({ pluginId }) => unwrap(await window.mnemo.kicad.projects({ pluginId }), 'kicad.projects'),
  },
  'kicad.forgetProject': {
    permission: 'kicad:run',
    handler: async ({ pluginId, payload }) => {
      const projectId = typeof payload?.projectId === 'string' ? payload.projectId.slice(0, 64) : '';
      if (!projectId) throw new Error('kicad.forgetProject requires projectId');
      return unwrap(await window.mnemo.kicad.forgetProject({ pluginId, projectId }), 'kicad.forgetProject');
    },
  },
  'kicad.readSources': {
    permission: 'kicad:run',
    handler: async ({ pluginId, payload }) => {
      const projectId = typeof payload?.projectId === 'string' ? payload.projectId.slice(0, 64) : '';
      if (!projectId) throw new Error('kicad.readSources requires projectId');
      return unwrap(await window.mnemo.kicad.readSources({ pluginId, projectId }), 'kicad.readSources');
    },
  },
  'kicad.run': {
    permission: 'kicad:run',
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { projectId?: unknown; job?: unknown; fabricator?: unknown; side?: unknown };
      const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
      const projectId = str(p.projectId, 64);
      const job = str(p.job, 32);
      if (!projectId || !job) throw new Error('kicad.run requires projectId and job');
      return unwrap(await window.mnemo.kicad.run({
        pluginId, projectId, job,
        ...(typeof p.fabricator === 'string' ? { fabricator: str(p.fabricator, 32) } : {}),
        ...(typeof p.side === 'string' ? { side: str(p.side, 16) } : {}),
      }), 'kicad.run');
    },
  },
  'kicad.reveal': {
    permission: 'kicad:run',
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { projectId?: unknown; job?: unknown };
      const projectId = typeof p.projectId === 'string' ? p.projectId.slice(0, 64) : '';
      const job = typeof p.job === 'string' ? p.job.slice(0, 32) : '';
      if (!projectId || !job) throw new Error('kicad.reveal requires projectId and job');
      return unwrap(await window.mnemo.kicad.reveal({ pluginId, projectId, job }), 'kicad.reveal');
    },
  },
  // The history of a repository the HUMAN declared (doc 140 §7). The folder is
  // picked in main's native dialog, and every call names it by an id from THIS
  // cartridge's list (the id comes from the bridge, never the payload), so an
  // app can neither hand git a path nor read what another app was given.
  'git.declareRepo': {
    permission: 'git:read',
    handler: async ({ pluginId }) => unwrap(await window.mnemo.git.declareRepo({ pluginId }), 'git.declareRepo'),
  },
  'git.repos': {
    permission: 'git:read',
    handler: async ({ pluginId }) => unwrap(await window.mnemo.git.repos({ pluginId }), 'git.repos'),
  },
  'git.forgetRepo': {
    permission: 'git:read',
    handler: async ({ pluginId, payload }) => {
      const repoId = typeof payload?.repoId === 'string' ? payload.repoId.slice(0, 64) : '';
      if (!repoId) throw new Error('git.forgetRepo requires repoId');
      return unwrap(await window.mnemo.git.forgetRepo({ pluginId, repoId }), 'git.forgetRepo');
    },
  },
  'git.log': {
    permission: 'git:read',
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { repoId?: unknown; limit?: unknown; skip?: unknown; allBranches?: unknown };
      const repoId = typeof p.repoId === 'string' ? p.repoId.slice(0, 64) : '';
      if (!repoId) throw new Error('git.log requires repoId');
      return unwrap(await window.mnemo.git.log({
        pluginId,
        repoId,
        ...(typeof p.limit === 'number' ? { limit: p.limit } : {}),
        ...(typeof p.skip === 'number' ? { skip: p.skip } : {}),
        allBranches: p.allBranches === true,
      }), 'git.log');
    },
  },
  // "Add my country" from a cartridge (doc 134 lot 5). The cartridge hands one
  // ISO country code and nothing else: the host checks it and writes the words
  // itself, so no cartridge can make the person's wallet sign a text of its
  // choosing. Rides the feedback rail as kind `request` (one row per wallet and
  // country on the gate, never the person's avis, no machine context).
  'feedback.requestCountry': {
    permission: 'feedback:send',
    handler: async ({ pluginId, payload }) => {
      const req = composeCountryRequest(pluginId, payload?.country);
      if (!req) throw new Error('UNKNOWN_COUNTRY');
      const res = await window.mnemo.feedback.submit({ kind: 'request', ...req });
      if (!res?.success) throw new Error(res?.error || 'REQUEST_FAILED');
      // `sent` | `queued` (offline, goes out later) | `cooldown` (+ retryAfterMs when the gate said).
      return res.data;
    }
  },
  // A document an app sends to someone else, signed by the person's sovereign wallet (doc 177
  // §27.3). The cartridge hands a 64-hex fingerprint and nothing else: main writes the signed
  // text itself with the TRUSTED pluginId, so no cartridge can make the wallet sign a text of its
  // choosing nor sign in another app's name. NO_WALLET / NO_KEY / KEY_UNREADABLE come back as the
  // error: the app then writes the file unsigned and says why.
  'wallet.signDocument': {
    permission: 'wallet:sign',
    handler: async ({ pluginId, payload }) => {
      const sha256 = typeof payload?.sha256 === 'string' ? payload.sha256 : '';
      return unwrap(await withIpcTimeout(window.mnemo.wallet.signAppDocument({ pluginId, sha256 }), 'wallet.signDocument'), 'wallet.signDocument');
    }
  },
  // Whether `wallet` signed this fingerprint for THIS app (the trusted pluginId). No permission:
  // checking uses no key. Main says whether it is the person's own wallet only to an app granted
  // `wallet:sign` (it reveals the address). A bad signature is `valid: false`; a failure here is the
  // host not answering, which the app shows as « not checked », never « forged ».
  'wallet.verifyDocument': {
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { sha256?: unknown; wallet?: unknown; signature?: unknown };
      return unwrap(await withIpcTimeout(window.mnemo.wallet.verifyAppDocument({
        pluginId,
        sha256: typeof p.sha256 === 'string' ? p.sha256 : '',
        wallet: typeof p.wallet === 'string' ? p.wallet : '',
        signature: typeof p.signature === 'string' ? p.signature : '',
      }), 'wallet.verifyDocument'), 'wallet.verifyDocument');
    }
  },
  // Forget rows the app itself wrote in its OWN sandbox — what an app needs to
  // offer "delete this project" without wiping its whole vault. The app id is
  // the TRUSTED pluginId of the bridge, never the payload, so a cartridge can
  // never reach another app's store; main re-checks the target IS that app's
  // sandbox. Strictly narrower than vault.delete, which is already permitted.
  'vault.sandbox.forget': {
    permission: 'vault:write',
    schema: vaultSandboxForgetSchema,
    handler: async ({ pluginId, payload }) => {
      const raw = (payload as { ids?: unknown })?.ids;
      const ids = Array.isArray(raw) ? raw.filter((n): n is number => Number.isInteger(n) && (n as number) > 0) : [];
      if (!ids.length) throw new Error('vault.sandbox.forget requires a non-empty ids array');
      return window.mnemo.vault.forgetAppSandbox(pluginId, ids);
    }
  },
  'vault.sandbox.ensure': {
    permission: 'vault:write',
    schema: noPayloadSchema,
    handler: async ({ pluginId }) => {
      const res = await window.mnemo.vault.ensureAppSandbox(pluginId);
      if (!res?.success) throw new Error(res?.error || 'ENSURE_SANDBOX_FAILED');
      return { vault: res.vault, created: res.created, unlocked: res.unlocked };
    }
  },
  // The vault of one Memory Pack (doc 135 §6.6.2): `<knowledge root>/<app>/
  // kp-<app>-<pack>/`, created on first call. The cartridge names the PACK and
  // nothing else; the app id is the trusted pluginId. Write into it with
  // `mnemosyne.ingest` and the returned name — main refuses another app's pack.
  // `folder` = `<knowledge root>/<app>/`: the cartridge keeps its readable
  // files there and never asks for a folder of its own (Tony, 07/10).
  // NO_KNOWLEDGE_ROOT = the person has not chosen the folder yet: the Hub opens
  // on its Memory Packs tab, which asks, and the cartridge says to try again.
  'vault.pack.ensure': {
    permission: 'vault:write',
    schema: vaultPackEnsureSchema,
    handler: async ({ pluginId, payload }) => {
      const p = payload as { pack?: unknown; lexicalOnly?: unknown };
      const pack = typeof p?.pack === 'string' ? p.pack : '';
      if (!pack) throw new Error('vault.pack.ensure requires a pack name');
      // Bounded (rule 9): a first call creates and MOUNTS a vault, and a mount
      // that never settles would hold the cartridge's import forever.
      const res = await withIpcTimeout(
        window.mnemo.knowledge.ensurePack({ appId: pluginId, pack, lexicalOnly: p?.lexicalOnly === true }),
        'knowledge.ensurePack', 30_000,
      );
      if (!res?.success) {
        if (res?.error === 'NO_KNOWLEDGE_ROOT') openHub('packs');
        throw new Error(res?.error || 'ENSURE_PACK_FAILED');
      }
      return { vault: res.vault, created: res.created, folder: res.folder };
    }
  },
  // Declares how the host should render this app's vault tile: an icon and
  // up to 3 metrics ({ label, spine? }) the HOST computes from spine stats —
  // the app never injects queries or code, and the tile stays alive even
  // when the cartridge is closed. Ownership: trusted pluginId, own sandbox only.
  'vault.sandbox.describeTile': {
    permission: 'vault:write',
    schema: vaultSandboxDescribeTileSchema,
    handler: async ({ pluginId, payload }) => {
      const res = await window.mnemo.vault.describeSandboxTile(pluginId, payload);
      if (!res?.success) throw new Error(res?.error || 'DESCRIBE_TILE_FAILED');
      return { tile: res.tile };
    }
  },
  // Save one PICTURE into this app's own sandbox vault, so DocWatch ingests it
  // and Theia can find it later ("show me the days it snowed"). The caller
  // gives a NAME and bytes, never a path — the destination is derived from the
  // trusted pluginId, so there is no field to aim elsewhere. Main sniffs the
  // bytes against the extension, because this folder is one DocWatch reads and
  // an allowlist only answers whether a file is script-capable.
  'vault.sandbox.saveImage': {
    permission: 'vault:write',
    schema: vaultSandboxSaveImageSchema,
    handler: async ({ pluginId, payload }) => {
      const p = payload as { name?: unknown; base64?: unknown };
      const name = typeof p?.name === 'string' ? p.name : '';
      const base64 = typeof p?.base64 === 'string' ? p.base64 : '';
      if (!name || !base64) throw new Error('vault.sandbox.saveImage requires name and base64');
      return window.mnemo.vault.saveSandboxImage({ appId: pluginId, name, base64 });
    }
  },

  // ── Translator: `translator.translate` / `translator.models` live in pluginTranslatorActions.ts ──

  // ── App workspace (Muse) ──────────────────────────────────────────
  // One-click clone of a GitHub repo into the user's app space, after the
  // cartridge collected explicit user consent in its own UI. The main-side
  // handler (dialog:cloneRepo) enforces every hard guarantee: home-scoped
  // destination, https github.com only, execFile without shell, shallow
  // clone, refuses a non-empty destination, hard timeout. Same trust tier
  // as dialog.writeFile (home-scoped disk writes) → gated by dialog:open.
  'app.clone': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const repo = typeof payload?.repo === 'string' ? payload.repo.slice(0, 500) : '';
      const dest = typeof payload?.dest === 'string' ? payload.dest.slice(0, 1000) : '';
      if (!repo || !dest) throw new Error('app.clone requires repo and dest');
      return window.mnemo.dialog.cloneRepo(repo, dest);
    }
  },

  // ── Model enumeration (engine picker) ─────────────────────────────
  // Read-only visibility into which engines are available, so a cartridge can
  // offer an informed model choice; the selection is applied per call through
  // model.infer's forceMode/localModelId. Guarded by model:infer (same trust as
  // running inference). No new IPC channel — these reuse existing model:* IPC.
  'model.getStatus': {
    permission: 'model:infer',
    handler: async () => window.mnemo.model.getStatus()
  },
  'model.getInstalled': {
    permission: 'model:infer',
    handler: async () => window.mnemo.model.getInstalled()
  },
  // Preload a specific local model (spawn worker + load into memory) so a
  // cartridge can surface a load failure — e.g. a model too heavy for the
  // available RAM — BEFORE the user starts a long job. Returns the host's
  // { success, loaded?, modelId?, contextSize?, error? }.
  'model.warmLocal': {
    permission: 'model:infer',
    handler: async ({ payload }) =>
      window.mnemo.model.warmLocal(typeof payload?.id === 'string' ? payload.id : undefined)
  },
  // [DOC-214 D1, D4] The chat's loading ritual for an installed local model
  // (memory check, what holds the memory and what to unload, « load anyway »),
  // drawn by the host, answered when the person is done: `{ loaded, cancelled,
  // error }`. persist=false: the app's model config is NOT touched, the chat
  // keeps its model (the llama worker holds one, so the chat's reloads on its
  // next question). A dialog over the board needs a click in the frame.
  'model.loadRitual': {
    permission: 'model:infer',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = typeof payload?.id === 'string' ? payload.id.trim().slice(0, 200) : '';
      if (!id) throw new Error('model.loadRitual requires id');
      const installed = await withIpcTimeout(window.mnemo.model.getInstalled(), 'model:getInstalled') as
        Array<{ id?: unknown; label?: unknown; sizeBytes?: unknown }> | null;
      const entry = (installed ?? []).find(m => m?.id === id);
      if (!entry) throw new Error('MODEL_NOT_INSTALLED');
      return requestLoadRitual(localOption({
        id,
        label: typeof entry.label === 'string' ? entry.label : undefined,
        sizeBytes: typeof entry.sizeBytes === 'number' ? entry.sizeBytes : undefined,
      }));
    }
  },
  // [DOC-214 D3] What is resident in memory, and freeing it. Unloading is never
  // deleting (the weights stay on disk and come back on next use), and only
  // IDLE engines go: `runtime:unloadIdle` never forces, `runtime.unloadLlm`
  // asks without force, so a model busy answering another surface stays.
  // ⛔ The engines only. The same answer also carries the remote models the
  // person is calling right now (`cloudCalls`, for the Log viewer's map): which
  // provider, which model, when. That is the person's activity, and a cartridge
  // allowed to run inference was never asked whether it may watch it.
  'runtime.list': {
    permission: 'model:infer',
    handler: async () => {
      const answer = await window.mnemo.runtime.list();
      return answer.data ? { ...answer, data: { runtimes: answer.data.runtimes } } : answer;
    }
  },
  'runtime.unloadIdle': {
    permission: 'model:infer',
    handler: () => window.mnemo.runtime.unloadIdle()
  },
  'runtime.unloadLlm': {
    permission: 'model:infer',
    handler: () => window.mnemo.runtime.unload('llm', false)
  }
};
