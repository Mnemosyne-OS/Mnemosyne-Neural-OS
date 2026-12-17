// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Plugin bridge action registry — maps postMessage actions from sandboxed
 * plugins to preload APIs, with per-action permission requirements.
 *
 * Submodules live in ./pluginBridge/ :
 *   - pluginBridgeTypes: shared types + model-id mappings
 *   - pluginSystemHandlers: named system/model/vault handlers
 *   - pluginCartridgeActions: MCP bridge, store, translator
 */
import type { ActionConfig } from './pluginBridge/pluginBridgeTypes';
import {
  noPayloadSchema, vaultCreateSchema, vaultDeleteSchema, vaultMemoryStatsSchema, vaultReclassifySchema,
  vaultRemoveDocWatchSchema, vaultSetDocWatchSchema, vaultSpineStatsSchema, vaultUpdateManifestSchema, workspaceIdSchema,
} from './pluginBridge/vaultPayloadSchemas';
import {
  handleCancelDownload,
  handleDownloadModel,
  handleGetActiveEmbedModel,
  handleGetGlobalConfig,
  handleGetStatus,
  handleAgentPort,
  handleGetSystemMetrics,
  handleGetWatchedFolders,
  handleMemoryStats,
  handleSaveGlobalConfig,
  handleSendPulse,
  handleSetEmbedModel,
  handleUpdateWatchedFolders,
} from './pluginBridge/pluginSystemHandlers';
import { cartridgeActions } from './pluginBridge/pluginCartridgeActions';
import { cartridgeAgendaAdd } from './pluginBridge/cartridgeAgenda';
import { recorderMusicTakes } from './pluginBridge/recorderMusicTakes';
import { createCartridgeMic, webAudioMicGraph } from './pluginBridge/cartridgeMic';
import { openMic, listMicrophones } from '../components/widgets/chat/micDevice';
import { readerActions } from './pluginBridge/pluginReaderActions';
import { forge3dActions } from './pluginBridge/pluginForge3dActions';
import { founderConsoleActions } from './pluginBridge/founderSeam';
import { readCartridgeCreditBalance, invalidateCartridgeCreditCache } from './pluginBridge/creditsBalance';
import {
  cockpitPublish, cockpitPin, cockpitUnpin, cockpitState, cockpitExportConversation,
} from '../components/canvas/cockpit/cockpitBridge';
import {
  agentKeepDestinations, agentKeepConversations, agentKeepRules, agentKeepRuleSet, agentKeepRuleRevoke, agentKeepRuleRun,
} from './pluginBridge/agentKeepBridge';
import { openNoteInApp, isOpenableInNotes, requestFileNoteWindow } from '../lib/noteDeepLink';
import { appFolderName, appFolderPath, appRelativePath } from '../lib/appFolder';
import { withIpcTimeout } from '../lib/ipcTimeout';
import { takeOpenedFiles } from '../lib/openedFiles';
import { OPTION_KEYS } from '../components/onboarding/steps/identityOptions';
import { ENTERPRISE_OPTION_KEYS } from '../components/onboarding/steps/enterpriseTrack';

export { HOST_TO_DEVEDITION_MODEL } from './pluginBridge/pluginBridgeTypes';

/**
 * The one microphone a cartridge records with (doc 249 §18), held by the host.
 * Built lazily: nothing touches Web Audio before a cartridge arms it.
 */
let cartridgeMic: ReturnType<typeof createCartridgeMic> | null = null;
function hostMic() {
  if (!cartridgeMic) {
    cartridgeMic = createCartridgeMic({
      openMic,
      openGraph: webAudioMicGraph,
      // An empty label is passed on as is: the cartridge names it in its own language.
      listDevices: async () => (await listMicrophones()).map((d) => ({ deviceId: d.deviceId, label: d.label })),
    });
  }
  return cartridgeMic;
}

/** The folder the OS gives `pluginId` (doc 177 §12), from the profile and the manifest. NO_VAULT_ROOT otherwise. */
async function resolveAppFolder(pluginId: string): Promise<string> {
  const [profile, installed] = await Promise.all([
    withIpcTimeout(window.mnemo.profile.get(), 'profile.get'),
    withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled'),
  ]);
  const manifest = ((installed?.plugins ?? []) as Array<{ id: string; manifest?: Record<string, unknown> }>).find((p) => p.id === pluginId)?.manifest;
  const folder = appFolderPath((profile as { vaultRootPath?: unknown } | null)?.vaultRootPath, appFolderName(manifest?.displayName, pluginId));
  if (!folder) throw new Error('NO_VAULT_ROOT');
  return folder;
}

/** The app folder per app, a minute: a drag cannot wait for the profile and the install list (`ui.dragOutFile`). */
const appFolderCache = new Map<string, { folder: string; at: number }>();
const APP_FOLDER_TTL_MS = 60_000;
async function rememberedAppFolder(pluginId: string): Promise<string> {
  const hit = appFolderCache.get(pluginId);
  if (hit && Date.now() - hit.at < APP_FOLDER_TTL_MS) return hit.folder;
  const folder = await resolveAppFolder(pluginId);
  appFolderCache.set(pluginId, { folder, at: Date.now() });
  return folder;
}

/** The role ids the install screens offer (both tracks): the only words of the profile a cartridge may read. */
const PROFILE_ROLES: ReadonlySet<string> = new Set<string>([...OPTION_KEYS, ...ENTERPRISE_OPTION_KEYS]);

/** Printing waits for every picture to decode, then prints: main allows 30 s per stage. */
const APP_PDF_TIMEOUT_MS = 100_000;
const APP_BYTES_TIMEOUT_MS = 30_000;

export const actionRegistry: Record<string, ActionConfig> = {
  'vault.memoryStats': {
    schema: vaultMemoryStatsSchema,
    handler: handleMemoryStats
  },
  'vault.getScannedPapers': {
    permission: 'vault:read',
    schema: noPayloadSchema,
    handler: () => window.mnemo.vault.getScannedPapers()
  },
  // An inference may have spent cloud credits, so the cached balance is dropped
  // afterwards (win or fail — a failed call can still have been metered).
  // With `reportCost: true` the answer carries `cost`: one line per call counted
  // for this turn, a kind and an amount in USD or null (doc 198 §18.8).
  'model.infer': {
    permission: 'model:infer',
    handler: async ({ payload }) => {
      try {
        return await window.mnemo.model.infer(payload);
      } finally {
        invalidateCartridgeCreditCache();
      }
    }
  },
  'metrics.get': {
    permission: 'metrics:read',
    handler: () => window.mnemo.metrics.get()
  },
  // Remaining cloud credits, so a cartridge can show what the user has BEFORE
  // spending it. Read-only aggregate: a number and a timestamp, never the wallet
  // address, its history or a token (doc 66 §1).
  'credits.balance': {
    permission: 'wallet:read',
    handler: () => readCartridgeCreditBalance()
  },
  'conversation.list': {
    permission: 'vault:read',
    handler: () => window.mnemo.conversation.list()
  },
  'conversation.get': {
    permission: 'vault:read',
    handler: ({ payload }) => window.mnemo.conversation.get(payload?.id ?? payload)
  },
  // C9 (accepted 2026-09-05): a `vault:write` cartridge may delete or
  // vectorize ANY of the human's conversations, not only its own. The manifest
  // scope is the consent; the cloud-embed-into-MAXIMUM refusal (C5) still
  // applies main-side. Reopen C9 in QUALITY_SWEEP_DECISIONS.md before
  // narrowing this to the app sandbox.
  'conversation.delete': {
    permission: 'vault:write',
    handler: ({ payload }) => window.mnemo.conversation.delete(payload?.id ?? payload)
  },
  'conversation.save': {
    permission: 'vault:write',
    handler: ({ payload }) => window.mnemo.conversation.save(payload)
  },
  'conversation.vectorize': {
    permission: 'vault:write',
    handler: ({ payload }) => {
      const { convId, vaultId } = payload;
      const targetVault = vaultId === 'QUANTUM' ? 'DEV' : (vaultId || 'DEV');
      return window.mnemo.conversation.vectorize(convId, targetVault);
    }
  },
  'scout.start': {
    permission: 'scout:run',
    handler: ({ payload }) => window.mnemo.agent.startScout(payload.query, payload.source)
  },
  'scout.stop': {
    permission: 'scout:run',
    handler: () => window.mnemo.agent.stopScout()
  },
  'model.getConfig': {
    permission: 'model:infer',
    handler: () => window.mnemo.model.getConfig()
  },
  'vault.scanTree': {
    permission: 'vault:read',
    schema: noPayloadSchema,
    handler: () => window.mnemo.vault.scanTree()
  },
  'vault.getConfig': {
    permission: 'vault:read',
    schema: noPayloadSchema,
    handler: () => window.mnemo.vault.getConfig()
  },
  'vault.create': {
    permission: 'vault:write',
    schema: vaultCreateSchema,
    handler: ({ payload }) => window.mnemo.vault.create(payload)
  },
  // Destroy a vault's memory (and, with deleteDocs, its folder). Symmetric with
  // vault.create — a benchmark/sandbox cartridge (MnemoArena) uses it to wipe
  // its own isolated vault for a clean re-run. Powerful: destroys the DB at the
  // given path, so the user consents to it via the manifest's vault:write scope.
  // C9 (accepted 2026-09-05): this reaches a HUMAN vault too, with
  // `deleteDocs: true`; main's floor (only a folder carrying vault-meta.json or
  // occupied by a mounted vault) is the one guard. Same for `vault.updateManifest`
  // below (`permissions` writable, MAXIMUM→NORMAL included) and `vault.setDocWatch`
  // (a free `path`). Not narrowed to the app sandbox: reopen C9 first.
  'vault.delete': {
    permission: 'vault:write',
    schema: vaultDeleteSchema,
    handler: ({ payload }) => window.mnemo.vault.delete(payload)
  },
  'vault.spineStats': {
    permission: 'vault:read',
    schema: vaultSpineStatsSchema,
    // The id comes bare or as `{ workspaceId, days }` (Sovereign BI); main reads the id alone.
    handler: ({ payload }) => window.mnemo.vault.spineStats(typeof payload === 'string' ? payload : payload.workspaceId)
  },
  // Start the LLM spine classifier (Spine Sense) on one vault's unsorted bucket:
  // batched excerpts → the Settings model → existing-taxon assignment or governed
  // creation of llm-origin sub-spines. One job at a time; poll status for progress.
  'spine.llmScan.start': {
    permission: 'vault:write',
    handler: ({ payload }) => window.mnemo.spineStudio.llmScanStart({
      vault: typeof payload?.vault === 'string' ? payload.vault : '',
      batchSize: typeof payload?.batchSize === 'number' ? payload.batchSize : undefined,
      limit: typeof payload?.limit === 'number' ? payload.limit : undefined,
    })
  },
  // Progress snapshot of the running (or last finished) spine scan job.
  'spine.llmScan.status': {
    permission: 'vault:read',
    handler: () => window.mnemo.spineStudio.llmScanStatus()
  },
  // Ask the running spine scan to stop after the current batch (resumable later).
  'spine.llmScan.stop': {
    permission: 'vault:write',
    handler: () => window.mnemo.spineStudio.llmScanStop()
  },
  'vault.reclassify': {
    permission: 'vault:write',
    schema: vaultReclassifySchema,
    handler: ({ payload }) => window.mnemo.vault.reclassify(payload.path, payload.rules)
  },
  'vault.rescan': {
    permission: 'vault:write',
    schema: workspaceIdSchema,
    handler: ({ payload }) => window.mnemo.vault.rescan(payload)
  },
  'vault.setDocWatch': {
    permission: 'vault:write',
    schema: vaultSetDocWatchSchema,
    handler: ({ payload }) => window.mnemo.vault.setDocWatch(payload.path, payload.config)
  },
  'vault.removeDocWatch': {
    permission: 'vault:write',
    schema: vaultRemoveDocWatchSchema,
    handler: ({ payload }) => window.mnemo.vault.removeDocWatch(payload.path, payload.watchPath)
  },
  'vault.updateManifest': {
    permission: 'vault:write',
    schema: vaultUpdateManifestSchema,
    handler: ({ payload }) => window.mnemo.vault.updateManifest(payload.path, payload.updates)
  },
  // `startIn` is a HOME-RELATIVE hint: it decides where the picker opens, and
  // is resolved main-side. The cartridge never receives a path from it — only
  // what the human then selects (see resolveStartIn in displayHandlers).
  'dialog.selectFolder': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.selectFolder(
      payload?.startIn ? { startIn: String(payload.startIn) } : undefined,
    )
  },
  'dialog.selectFile': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.selectFile(
      payload?.filters,
      payload?.startIn ? { startIn: String(payload.startIn) } : undefined,
    )
  },
  'dialog.readFile': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.readFile(payload?.filePath)
  },
  // A film or a sound by byte ranges (main/explorer/mediaGrants.ts): readFile
  // stops at 50 MB. The URL opens that one file, never the explorer's key.
  'dialog.mediaUrl': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.mediaUrl(payload?.filePath)
  },
  // Music takes of the Recorder (doc 249 §6), newest first, 50 at most: path, name, seconds,
  // sampleRate, channels, startedAt. Play one with dialog.mediaUrl.
  'recorder.musicTakes': {
    permission: 'dialog:open',
    handler: () => recorderMusicTakes()
  },
  // Open the host's microphone for this cartridge (doc 249 §18). A STREAM: level chunks of JSON lines {type:'armed'|'level'|'ceiling'} until mic.disarm or cancel; payload {deviceId?, monitor?}.
  'mic.arm': {
    permission: 'mic:record',
    handler: ({ pluginId, payload, sendChunk, signal }) => {
      if (!sendChunk) throw new Error('STREAM_REQUIRED: call mic.arm with sdk.stream');
      const deviceId = typeof payload?.deviceId === 'string' && payload.deviceId ? payload.deviceId.slice(0, 256) : undefined;
      return hostMic().arm(pluginId, { deviceId, monitor: payload?.monitor === true }, sendChunk, signal);
    }
  },
  // Close this cartridge's microphone; its mic.arm stream ends with reason 'disarmed'.
  'mic.disarm': {
    permission: 'mic:record',
    handler: ({ pluginId }) => hostMic().disarm(pluginId)
  },
  // Start a take on the armed microphone (MAX_TAKE_SECONDS ceiling, 300 s).
  'mic.recordStart': {
    permission: 'mic:record',
    handler: ({ pluginId }) => hostMic().recordStart(pluginId)
  },
  // End the take: { channels: Float32Array[], sampleRate, seconds, ceilingHit }, raw, at the device's rate.
  'mic.recordStop': {
    permission: 'mic:record',
    handler: ({ pluginId }) => hostMic().recordStop(pluginId)
  },
  // Route the armed microphone to the speakers (headphone monitoring) or not; payload {on}.
  'mic.monitor': {
    permission: 'mic:record',
    handler: ({ pluginId, payload }) => hostMic().setMonitor(pluginId, payload?.on === true)
  },
  // Audio inputs the host sees: [{ deviceId, label }].
  'mic.devices': {
    permission: 'mic:record',
    handler: () => hostMic().devices()
  },
  'dialog.writeFile': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.writeFile(payload?.filePath, payload?.content)
  },
  'dialog.mkdir': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.mkdir(payload?.dirPath)
  },
  // The folder the OS gives this app for its own files (doc 177 §12):
  // `<parent of the vault root>/Mnemosyne Apps/<app name>`, so every app's
  // files sit together and no app has to ask the person for a folder. The
  // path is handed back on purpose (the app shows it before creating it), as
  // vault.pack.ensure hands back its folder. `create: true` makes it.
  // NO_VAULT_ROOT: the onboarding is not finished, the app falls back to its picker.
  'dialog.appFolder': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const folder = await resolveAppFolder(pluginId);
      // Warms the drag's cache: the first drag after an export costs one IPC, not three (doc 177 §27.6).
      appFolderCache.set(pluginId, { folder, at: Date.now() });
      if ((payload as { create?: unknown } | undefined)?.create === true) {
        const made = await withIpcTimeout(window.mnemo.dialog.mkdir(folder), 'dialog.mkdir');
        if (!made?.success) throw new Error(made?.error || 'MKDIR_FAILED');
      }
      return { folder };
    }
  },
  // The roles chosen at the install (developer, business…), so an app can order what it offers
  // (MnemoBudget's subscriptions list, doc 177 §18). ONLY the role ids the install offers, in the
  // person's order: never the profile object, which also holds the vault root and feeds a key.
  // `vault:read`: a fact about the person, read by an app that already reads their data.
  'profile.roles': {
    permission: 'vault:read',
    handler: async () => {
      const profile = await withIpcTimeout(window.mnemo.profile.get(), 'profile.get');
      const raw = (profile as { identity?: unknown } | null)?.identity;
      const roles = Array.isArray(raw) ? [...new Set(raw.filter((r): r is string => typeof r === 'string' && PROFILE_ROLES.has(r)))] : [];
      return { roles };
    }
  },
  // Bytes into the app's OWN folder (doc 179 §12): a PDF, a picture, by a path
  // relative to that folder, never over an existing file. The folder comes
  // from the profile and the manifest, never from the cartridge; main checks
  // its shape, the path and the extension again (ipc/appFileBytes).
  'dialog.writeAppBytes': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { rel?: unknown; base64?: unknown };
      const folder = await resolveAppFolder(pluginId);
      const res = await withIpcTimeout(
        window.mnemo.dialog.writeAppBytes({ folder, rel: typeof p.rel === 'string' ? p.rel : '', base64: typeof p.base64 === 'string' ? p.base64 : '' }),
        'dialog.writeAppBytes', APP_BYTES_TIMEOUT_MS,
      );
      if (!res?.success || !res.data) throw new Error(res?.error || 'WRITE_FAILED');
      return res.data;
    }
  },
  // An HTML page printed to PDF in the app's own folder (doc 179 §12): the same
  // print as a board's (studio:exportPdf: waits for every picture, A4 unless a
  // size is given), but only to a `.pdf` path relative to the app folder, and
  // never over an existing file.
  'dialog.printAppPdf': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { rel?: unknown; html?: unknown; widthMm?: unknown; heightMm?: unknown };
      const html = typeof p.html === 'string' ? p.html : '';
      if (!html) throw new Error('NOTHING_TO_PRINT');
      const folder = await resolveAppFolder(pluginId);
      const filePath = appRelativePath(folder, p.rel, ['pdf']);
      if (!filePath) throw new Error('BAD_PATH');
      const cut = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
      const parent = filePath.slice(0, cut);
      const made = await withIpcTimeout(window.mnemo.dialog.mkdir(parent), 'dialog.mkdir');
      if (!made?.success) throw new Error(made?.error || 'MKDIR_FAILED');
      const listed = await withIpcTimeout(window.mnemo.dialog.readDir(parent), 'dialog.readDir');
      const name = filePath.slice(cut + 1).toLowerCase();
      if (listed?.files?.some((f) => f.name.toLowerCase() === name)) throw new Error('EXISTS');
      const size = typeof p.widthMm === 'number' && typeof p.heightMm === 'number' ? { widthMm: p.widthMm, heightMm: p.heightMm } : {};
      const res = await withIpcTimeout(window.mnemo.dialog.exportBoardPdf({ html, filePath, ...size }), 'dialog.printAppPdf', APP_PDF_TIMEOUT_MS);
      if (!res?.success || !res.data) throw new Error(res?.error || 'PRINT_FAILED');
      return { path: res.data.path, bytes: res.data.bytes };
    }
  },
  'dialog.readDir': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.readDir(payload?.dirPath)
  },
  // Single-file delete, home-scoped and file-only host-side (dialog:deleteFile
  // refuses directories). Cartridges use it for their own artifacts — e.g. BMAD
  // deleting a project draft after the user confirms.
  'dialog.deleteFile': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.deleteFile(payload?.filePath)
  },
  'dialog.openInOS': {
    permission: 'dialog:open',
    handler: ({ payload }) => window.mnemo.dialog.openInOS(payload?.filePath)
  },
  // Open a URL in the OS browser. Sandboxed cartridge iframes have no
  // 'allow-popups', so target="_blank" is blocked — they route external links
  // here instead. The host's openExternal is urlGuard-protected.
  'shell.openExternal': {
    handler: ({ payload }) => window.mnemo.openExternal(payload?.url)
  },
  'getActiveEmbedModel': {
    permission: 'model:infer',
    handler: handleGetActiveEmbedModel
  },
  'setEmbedModel': {
    permission: 'model:infer',
    handler: handleSetEmbedModel
  },
  'downloadModel': {
    permission: 'model:infer',
    handler: handleDownloadModel
  },
  'cancelDownload': {
    permission: 'model:infer',
    handler: handleCancelDownload
  },
  'browseModelFile': {
    permission: 'dialog:open',
    handler: async () => {
      const filePath = await window.mnemo.dialog.selectFile([
        { name: 'Model Files', extensions: ['gguf', 'onnx', 'bin'] }
      ]);
      return { success: !!filePath, path: filePath };
    }
  },
  'irinaHealthCheck': {
    handler: () => ({
      success: true,
      active: true,
      projectId: 'xpace-irina',
      latencyMs: 12
    })
  },
  'getSystemMetrics': {
    permission: 'metrics:read',
    handler: handleGetSystemMetrics
  },
  // Same family as the metrics above — a reading about the machine, not about
  // the memory — so it rides the same permission rather than inventing one.
  // NOT ungated like `cockpit.state`: that one returns what the cartridge
  // itself published, this one is a fact about the host.
  'system.agentPort': {
    permission: 'metrics:read',
    handler: handleAgentPort
  },
  'getWatchedFolders': {
    permission: 'vault:read',
    handler: handleGetWatchedFolders
  },
  'updateWatchedFolders': {
    permission: 'vault:write',
    handler: handleUpdateWatchedFolders
  },
  'getTopologyMap': {
    permission: 'vault:read',
    handler: ({ payload }) => window.mnemo.neural.getTopologyMap(payload)
  },
  'sendPulse': {
    handler: handleSendPulse
  },
  'getGlobalConfig': {
    permission: 'settings:read',
    handler: handleGetGlobalConfig
  },
  'saveGlobalConfig': {
    permission: 'settings:write',
    handler: handleSaveGlobalConfig
  },
  'openDirectoryDialog': {
    permission: 'dialog:open',
    handler: async () => {
      const path = await window.mnemo.dialog.selectFolder();
      return { success: !!path, path };
    }
  },
  'getStatus': {
    handler: handleGetStatus
  },

  // The Founders Console's actions (license:admin): src/renderer/src/founder/,
  // spread here so they keep their old place in the precedence order.
  ...founderConsoleActions,

  // Cockpit (doc 110): small status cards a module publishes about something
  // alive elsewhere (an agent session, a job), which the human pins on the
  // canvas — on screen (follows nothing) or on the plane (pans and zooms).
  // Publish the FULL snapshot of this cartridge's cards; it replaces the last
  // one. Pins are untouched. Returns the ids currently pinned, so the cartridge
  // can draw its pin toggles from the host's truth instead of its own copy.
  'cockpit.publish': {
    permission: 'cockpit:pin',
    handler: ({ pluginId, payload }) => cockpitPublish(pluginId, payload)
  },
  // Pin one card (a human gesture in the cartridge). `card` may carry the card
  // itself so it appears in the same frame; `level` defaults to 'hud'.
  'cockpit.pin': {
    permission: 'cockpit:pin',
    handler: ({ pluginId, payload }) => cockpitPin(pluginId, payload)
  },
  'cockpit.unpin': {
    permission: 'cockpit:pin',
    handler: ({ pluginId, payload }) => cockpitUnpin(pluginId, payload)
  },
  // Which of THIS cartridge's card ids are pinned. Ungated on purpose: it reads
  // only what the cartridge itself published, and a cartridge must be able to
  // ask at boot without raising the permission dialog on nobody's gesture.
  'cockpit.state': {
    handler: ({ pluginId }) => cockpitState(pluginId)
  },
  // The only cockpit-family action that writes to the disk, so it carries its
  // own permission instead of riding `cockpit:pin` — which is about presence
  // on the canvas and reads nothing. Not scoped by `pluginId` either: its
  // subject is a transcript on disk, and the floor that protects it lives in
  // main (an existing `.jsonl` under a known harness root, output confined to
  // that session's own folder).
  'agent.exportConversation': {
    permission: 'agent:export',
    handler: ({ payload }) => cockpitExportConversation(payload)
  },
  // Keep agent sessions in memory (doc 132 lot 1). The list rides `vault:read`
  // (it names vaults, like `mnemosyne.status`); the keep rides `vault:write`,
  // because writing into memory is what it does. The floor is in main: a
  // Claude Code `.jsonl` only, a vault that watches Markdown only.
  'agent.keepDestinations': {
    permission: 'vault:read',
    handler: () => agentKeepDestinations()
  },
  'agent.keepConversations': {
    permission: 'vault:write',
    handler: ({ payload }) => agentKeepConversations(payload)
  },
  // The standing rule (doc 132 lot 2). Asking for one rides `vault:write`, but
  // only a yes in the HOST's native dialog creates it: a cartridge alone never
  // sets a rule that writes into memory without a press.
  'agent.keepRules': {
    permission: 'vault:read',
    handler: () => agentKeepRules()
  },
  'agent.keepRuleSet': {
    permission: 'vault:write',
    handler: ({ payload }) => agentKeepRuleSet(payload)
  },
  'agent.keepRuleRevoke': {
    permission: 'vault:write',
    handler: ({ payload }) => agentKeepRuleRevoke(payload)
  },
  'agent.keepRuleRun': {
    permission: 'vault:write',
    handler: () => agentKeepRuleRun()
  },
  // A cartridge puts an appointment in the host calendar, so it rings on the
  // canvas even with the cartridge closed (doc 124 §3.3). Its own permission:
  // it WRITES into the human's week, which nothing in `vault:write` or
  // `cockpit:pin` says. Add-only, through the agent door's exact path
  // (validation, one write, the arrival card that names what landed).
  'agenda.add': {
    permission: 'agenda:write',
    handler: ({ pluginId, payload }) => cartridgeAgendaAdd(pluginId, payload)
  },
  /**
   * Open a document in the host's Notes app — its reader, its toolbar, its
   * properties panel — instead of the cartridge re-implementing them or
   * handing the file to the OS.
   *
   * Rides `dialog:open` rather than inventing a permission: it grants no
   * access the cartridge does not already have. `dialog:open` is what governs
   * reaching that file, and this displays a file the cartridge could already
   * read through `dialog.readFile` — in a better window.
   *
   * 🚨 Refuses anything the Notes editor cannot render. Without that floor,
   * asking for a `.pdf` makes the app hand it to the OS default application,
   * which is exactly what this exists to avoid.
   */
  'ui.openInNotes': {
    permission: 'dialog:open',
    handler: ({ payload }) => {
      const p = (payload ?? {}) as { path?: unknown; title?: unknown; detached?: unknown };
      const path = typeof p.path === 'string' ? p.path.trim() : '';
      if (!path) return { success: false, error: 'ui.openInNotes: "path" is required' };
      if (!isOpenableInNotes(path)) {
        return { success: false, error: 'ui.openInNotes: NOT_A_DOCUMENT' };
      }
      // A window of its own unless the cartridge asks for a tab. `detached`
      // is only honoured as an explicit `false`: anything else a payload can
      // carry is not a decision to embed.
      const title = typeof p.title === 'string' ? p.title : undefined;
      return openNoteInApp(path, { title, detached: p.detached !== false })
        ? { success: true }
        : { success: false, error: 'ui.openInNotes: NOT_A_DOCUMENT' };
    }
  },

  /**
   * A PDF of the app's own folder opened in the OS's PDF reader (doc 248 §3 rule 4), where it is
   * annotated and shared, instead of the OS default application. Only a `.pdf` path RELATIVE to
   * the app's folder (as `dialog.printAppPdf` writes it); main re-checks the folder and grants
   * that exact file, nothing around it. An older host answers « not supported »: the cartridge
   * then hands the file to the OS as before.
   */
  'ui.openPdf': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const p = (payload ?? {}) as { rel?: unknown; title?: unknown };
      const folder = await resolveAppFolder(pluginId);
      if (!appRelativePath(folder, p.rel, ['pdf'])) throw new Error('BAD_PATH');
      const res = await withIpcTimeout(window.mnemo.explorer.grantAppPdf({ folder, rel: p.rel as string }), 'explorer.grantAppPdf');
      if (!res?.success || !res.data) throw new Error(res?.error || 'NOT_GRANTED');
      const path = res.data.path;
      const name = typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 200) : (path.split(/[\\/]/).pop() ?? path);
      requestFileNoteWindow(path, name);
      return { path };
    }
  },

  /**
   * A file of the app's own folder dragged out of its window, into a mail, WhatsApp, a folder
   * (doc 177 §27.6: a MnemoBudget project exported as `.json`, or a report). The cartridge calls it
   * from its `dragstart`, after `preventDefault`: `startDrag` must come while the button is still
   * down, so the app folder is remembered a minute per app and this costs one IPC, not three.
   * Only `.json` and `.pdf` RELATIVE to the app folder; main re-checks the folder.
   */
  'ui.dragOutFile': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const rel = (payload as { rel?: unknown } | undefined)?.rel;
      const folder = await rememberedAppFolder(pluginId);
      if (!appRelativePath(folder, rel, ['json', 'pdf'])) throw new Error('BAD_PATH');
      const res = await withIpcTimeout(window.mnemo.explorer.dragOutAppFile({ folder, rel: rel as string }), 'explorer.dragOutAppFile');
      if (!res?.success) throw new Error(res?.error || 'DRAG_FAILED');
      return { dragged: true };
    }
  },

  /**
   * The files dropped on the board for THIS app (doc 251), emptied as they are handed over: the
   * text and the name, never the path. The app calls it at start and when told a file waits
   * (`MNEMO_FILE_WAITING`); the trusted pluginId decides whose files, never the payload.
   */
  'file.takeOpened': {
    permission: 'dialog:open',
    handler: async ({ pluginId }) => ({ files: takeOpenedFiles(pluginId) }),
  },

  ...cartridgeActions,
  ...readerActions,
  // Forge 3D's model, status + streamed generation (doc 235); the download stays in Settings › Video.
  ...forge3dActions,
};
