// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Named bridge handlers — system/model/vault domain.
 * Each validates its own payload shape (postMessage input is untrusted).
 */
import {
  DEVEDITION_TO_HOST_MODEL,
  HOST_TO_DEVEDITION_MODEL,
  type ActionContext,
  type ModelConfig,
  type ModelStatus,
  type RegistryEntry,
  type SystemMetrics,
  type VaultManifest,
  type VaultTreeNode,
} from './pluginBridgeTypes';
import { HOST_CAPABILITIES } from './hostCapabilities';

/** Returns memory stats for one vault after a plugin access check. */
export async function handleMemoryStats({ pluginId, payload }: ActionContext) {
  const vaultId = payload?.vaultId;
  const level = payload?.level || 'NORMAL';
  if (!vaultId) throw new Error('Missing vaultId for memoryStats');

  const auth = await window.mnemo.plugins.verifyAccess(pluginId, vaultId, level);
  if (!auth.success || !auth.isAuthorized) {
    throw new Error(`Unauthorized access to vault ${vaultId}`);
  }

  const stats = await window.mnemo.vault.memoryStats();
  return stats.success
    ? stats.stats.filter(s => s.vaultId === vaultId)
    : [];
}

/** Resolves the active embedding model as a Dev Edition catalog id. */
export async function handleGetActiveEmbedModel() {
  const config = await window.mnemo.model.getConfig() as ModelConfig;
  const primary = config?.dualEmbedding?.primary || {};
  let modelId = 'nomic-v1.5-q4';

  if (primary.provider === 'local-transformers') {
    modelId = HOST_TO_DEVEDITION_MODEL[primary.model ?? ''] || 'nomic-v1.5-q4';
  } else if (primary.provider === 'openai') {
    modelId = primary.model === 'text-embedding-3-large' ? 'openai-3-large' : 'openai-3-small';
  } else if (primary.provider === 'vertex') {
    modelId = 'vertex-gecko';
  }

  let modelFileExists = true;
  if (primary.provider === 'local-transformers') {
    const hostModelId = primary.model || 'nomic-embed-v1.5';
    const status = await window.mnemo.model.getStatus() as ModelStatus;
    modelFileExists = status.installedModels?.includes(hostModelId) || false;
  }

  return {
    success: true,
    modelId,
    modelFileExists
  };
}

/** Switches the primary embedding model and reports dimension changes. */
export async function handleSetEmbedModel({ payload }: ActionContext) {
  const { id } = payload as { id: string };

  const hostModelId = DEVEDITION_TO_HOST_MODEL[id] || 'nomic-embed-v1.5';
  const currentConfig = await window.mnemo.model.getConfig() as ModelConfig;
  const prevDim = currentConfig?.dualEmbedding?.primary?.dimensions || 768;

  let provider: 'local-transformers' | 'openai' | 'vertex' = 'local-transformers';
  let modelName = hostModelId;
  let dimensions = 768;

  if (id === 'openai-3-small') {
    provider = 'openai';
    modelName = 'text-embedding-3-small';
    dimensions = 1536;
  } else if (id === 'openai-3-large') {
    provider = 'openai';
    modelName = 'text-embedding-3-large';
    dimensions = 3072;
  } else if (id === 'vertex-gecko') {
    provider = 'vertex';
    modelName = 'textembedding-gecko';
    dimensions = 768;
  } else {
    const registry = await window.mnemo.model.getRegistry() as RegistryEntry[];
    const hostModelEntry = registry.find(m => m.id === hostModelId);
    dimensions = hostModelEntry?.dimensions || 768;
  }

  const updatedConfig = {
    ...currentConfig,
    dualEmbedding: {
      ...currentConfig?.dualEmbedding,
      strategy: 'single',
      primary: {
        provider,
        model: modelName,
        dimensions
      }
    }
  };

  // The verdict is an object now (B4); a cartridge reads a boolean, and an object
  // — even `{ success: false }` — is truthy. Read the field, never the envelope.
  const res = await window.mnemo.model.saveConfig(updatedConfig);
  const success = res?.success !== false;
  const dimChanged = prevDim !== dimensions;

  return {
    success,
    ...(res && res.success === false ? { error: res.error } : {}),
    dimChanged,
    prevDim,
    newDim: dimensions
  };
}

/** Starts downloading the host model matching a Dev Edition catalog id. */
export async function handleDownloadModel({ payload }: ActionContext) {
  const { id } = payload as { id: string };
  const hostModelId = DEVEDITION_TO_HOST_MODEL[id];
  if (!hostModelId) throw new Error(`Unknown model: ${id}`);

  const res = await window.mnemo.model.download(hostModelId) as { success?: boolean } | void;
  return {
    success: res?.success ?? true,
    path: hostModelId
  };
}

/** Cancels an in-progress model download. */
export async function handleCancelDownload({ payload }: ActionContext) {
  const { id } = payload as { id: string };
  const hostModelId = DEVEDITION_TO_HOST_MODEL[id];
  if (hostModelId) {
    window.mnemo.model.cancelDownload(hostModelId);
  }
  return { success: true };
}

/**
 * Who answers the agents on the SDK port right now.
 *
 * The one fact a cartridge cannot observe for itself: whether the app it is
 * running inside is the process serving 7799. When it is not, a leftover
 * headless daemon is, and every SDK and MCP call on this machine is answered
 * by that process from its own handles on the same vault files.
 *
 * 🎭 An unreadable status is `null`, never a made-up "serving": a cartridge
 * that cannot ask must say it does not know, not vouch for the app.
 */
export async function handleAgentPort(): Promise<AgentPortStatus | null> {
  const res = await window.mnemo.system.agentPort();
  return res.success && res.status ? res.status : null;
}

/** Formats system metrics for the Dev Edition dashboard. */
export async function handleGetSystemMetrics() {
  const metrics = await window.mnemo.metrics.get() as SystemMetrics;
  // D6: a GPU load nobody measured is null — never a random `npuLoad` with `?? 0` on top.
  const gpuLoadVal = metrics.gpuInfo?.controllers?.[0]?.utilizationGpu ?? null;
  return {
    cpuPct: metrics.cpuLoad,
    ramPct: metrics.memUsed,
    usedRamGb: (metrics.memUsedBytes / 1024 / 1024 / 1024).toFixed(1),
    totalRamGb: metrics.memTotal.toString(),
    gpuLoad: gpuLoadVal === null ? null : `${gpuLoadVal}%`,
    rssMb: Math.round(metrics.memUsedBytes / 1024 / 1024)
  };
}

/** Collects enabled DocWatch paths from the whole vault tree. */
export async function handleGetWatchedFolders() {
  const treeRes = await window.mnemo.vault.scanTree();
  const paths: string[] = [];
  if (treeRes.success && Array.isArray(treeRes.nodes)) {
    const visit = (node: VaultTreeNode) => {
      if (node.docWatchTargets && Array.isArray(node.docWatchTargets)) {
        for (const t of node.docWatchTargets) {
          if (t.enabled && !paths.includes(t.path)) {
            paths.push(t.path);
          }
        }
      }
      if (node.children && Array.isArray(node.children)) {
        node.children.forEach(visit);
      }
    };
    (treeRes.nodes as VaultTreeNode[]).forEach(visit);
  }
  return { success: true, paths };
}

/** Replaces the DocWatch target list of the active (DEV) vault. */
export async function handleUpdateWatchedFolders({ payload }: ActionContext) {
  const newPaths = payload as string[];
  const treeRes = await window.mnemo.vault.scanTree();

  let targetVaultPath = '';
  const visitToFindDev = (node: VaultTreeNode) => {
    if (node.type === 'DEV' || (!targetVaultPath && node.absolutePath)) {
      targetVaultPath = node.absolutePath ?? '';
    }
    if (node.children && Array.isArray(node.children)) {
      node.children.forEach(visitToFindDev);
    }
  };

  if (treeRes.success && Array.isArray(treeRes.nodes)) {
    (treeRes.nodes as VaultTreeNode[]).forEach(visitToFindDev);
  }

  if (!targetVaultPath) {
    throw new Error('No active vault found to configure watched folders.');
  }

  const manifestRes = await window.mnemo.vault.getManifest(targetVaultPath);
  if (!manifestRes.success || !manifestRes.manifest) {
    throw new Error('Could not load vault manifest to update watched folders.');
  }

  const manifest = manifestRes.manifest as VaultManifest;
  const currentPaths = (manifest.docWatchTargets || []).map(t => t.path);

  for (const p of currentPaths) {
    if (!newPaths.includes(p)) {
      await window.mnemo.vault.removeDocWatch(targetVaultPath, p);
    }
  }

  for (const p of newPaths) {
    await window.mnemo.vault.setDocWatch(targetVaultPath, {
      path: p,
      extensions: ['.md', '.txt'],
      depth: 2,
      enabled: true,
      lastSyncAt: null
    });
  }

  return { success: true };
}

/** Legacy pulse passthrough — only P2P_STATUS is meaningfully handled. */
export async function handleSendPulse({ payload }: ActionContext) {
  const innerAction = payload?.payload?.action;
  if (innerAction === 'P2P_STATUS') {
    return {
      success: true,
      data: {
        enabled: false,
        status: 'OFFLINE',
        trustedPeerCount: 0,
        peerId: null,
        ramUsageMb: 0
      }
    };
  }
  return { success: true };
}

/**
 * Aggregates profile + model config into the Dev Edition global config shape.
 *
 * C11 (accepted by Tony 2026-09-05): `geminiApiKey` is the LIVE cloud key, handed
 * to any cartridge holding `settings:read` — the permission's consent text says
 * "containing your API keys". Kept on purpose; see ModelManager.getConfig.
 */
export async function handleGetGlobalConfig() {
  const profile = await window.mnemo.profile.get() as Record<string, unknown>;
  const modelConfig = await window.mnemo.model.getConfig() as ModelConfig;
  return {
    geminiApiKey: modelConfig?.cloud?.apiKey || profile?.geminiApiKey || '',
    modelStrategy: modelConfig?.mode || 'local',
    activeLocalModel: modelConfig?.local?.activeModel || 'llama-3-8b-instruct',
  };
}

/** Persists Dev Edition global config back into the model config. */
export async function handleSaveGlobalConfig({ payload }: ActionContext) {
  const { geminiApiKey, activeLocalModel } = payload || {};
  const currentConfig = await window.mnemo.model.getConfig() as ModelConfig;
  const updatedConfig = {
    ...currentConfig,
    local: {
      ...currentConfig?.local,
      activeModel: activeLocalModel || currentConfig?.local?.activeModel
    },
    cloud: {
      ...currentConfig?.cloud,
      apiKey: geminiApiKey || currentConfig?.cloud?.apiKey
    }
  };
  // This door SAVES A KEY (`cloud.apiKey`), so it reads the verdict (B4): a
  // cartridge is told when the key it handed over will not survive a restart.
  // Both branches answer the SAME shape, `{ success, error? }` — the one this
  // door always returned (it used to hand back model.saveConfig's own verdict
  // object). A bare `true` beside `{ success: false, error }` made a refusal
  // truthy, i.e. read as a save by anyone checking `if (result)`.
  const res = await window.mnemo.model.saveConfig(updatedConfig);
  if (res && res.success === false) return { success: false, error: res.error };
  return { success: true };
}

/** Returns a minimal host status snapshot for plugins. */
/**
 * What a cartridge is told about its host.
 *
 * Three fields used to be constants here: `nodeVersion: '20.11.0'`,
 * `platform: 'win32'` and `uptime: 1200`. A cartridge running on macOS was
 * told it was on Windows, and `isEncrypted: false` was answered to every
 * install including the ones whose owner HAD armed encryption — a hardcoded
 * false is not a safe default when the wrong answer is a claim about someone's
 * data. Nothing in this app read them, so they are gone rather than guessed:
 * a field that is absent is an honest unknown, a field that is invented is a
 * measurement nobody took.
 *
 * `capabilities` is the field that matters going forward — see
 * `hostCapabilities.ts` for why a cartridge must be able to ask.
 */
export async function handleGetStatus() {
  const hasWorkspace = await window.mnemo.vault.hasWorkspace();
  return {
    vaultReady: hasWorkspace,
    systemReady: true,
    platform: window.mnemo.window.platform,
    capabilities: [...HOST_CAPABILITIES],
  };
}
