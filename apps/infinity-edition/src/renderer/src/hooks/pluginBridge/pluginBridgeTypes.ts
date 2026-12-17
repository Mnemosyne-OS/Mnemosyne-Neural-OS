// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Shared types and model-id mappings for the plugin bridge action registry.
 *
 * Bridge payload is intentionally typed as `any` because it comes from
 * untrusted postMessage and each handler validates its own shape.
 * Using `unknown` here would require 50+ unsafe casts throughout
 * the registry with no real safety gain. An action with a `schema` has its
 * payload checked by the dispatcher before the handler runs (bridgePayload.ts).
 */
import type { ZodTypeAny } from 'zod';

/** Context handed to every bridge action handler. */
export interface ActionContext {
  pluginId: string;
  payload: any; // postMessage payload, validated per-handler
  /**
   * Streaming mode ONLY (present when the cartridge called `sdk.stream`): emit an
   * incremental output chunk to the cartridge, correlated to this request. A
   * plain `invoke` leaves it undefined, so a streaming-aware handler falls back
   * to buffering with `if (!ctx.sendChunk)`.
   */
  sendChunk?: (text: string) => void;
  /**
   * Streaming mode ONLY: fires when the cartridge cancels the stream (tab closed,
   * Stop pressed). A handler that owns upstream work must stop it on abort so a
   * cancelled turn never keeps spending.
   */
  signal?: AbortSignal;
  /**
   * The calling frame was the host document's active element when the request
   * arrived, i.e. the person had just clicked or typed in it. A proxy for a
   * gesture (the host cannot see a frame's user activation), read by the
   * actions that move the board. Absent = not known = treat as false.
   */
  fromFocusedFrame?: boolean;
}

/** One entry of the action registry: optional permission, optional payload schema, handler. */
export interface ActionConfig {
  permission?: string;
  /**
   * Zod schema of the payload. Checked after the permission and before the
   * handler; a mismatch is refused as `BAD_PAYLOAD: <action>: <issue>`.
   */
  schema?: ZodTypeAny;
  handler: (ctx: ActionContext) => Promise<unknown> | unknown;
}

/** Shape returned by model.getConfig() — partial, only fields we use */
export interface ModelConfig {
  mode?: string;
  local?: { activeModel?: string };
  cloud?: { apiKey?: string };
  dualEmbedding?: {
    strategy?: string;
    primary?: {
      provider?: string;
      model?: string;
      dimensions?: number;
    };
  };
  [key: string]: unknown;
}

/** Model registry entry */
export interface RegistryEntry {
  id: string;
  dimensions?: number;
  [key: string]: unknown;
}

/** Node in the vault scan tree */
export interface VaultTreeNode {
  type?: string;
  absolutePath?: string;
  docWatchTargets?: Array<{ path: string; enabled: boolean }>;
  children?: VaultTreeNode[];
  [key: string]: unknown;
}

/** Vault manifest (subset used by bridge) */
export interface VaultManifest {
  docWatchTargets?: Array<{ path: string; enabled: boolean }>;
  [key: string]: unknown;
}

/** Conversation metadata */
export interface ConvMeta {
  id: string;
  title?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/** System metrics shape */
export interface SystemMetrics {
  cpuLoad: number | null;
  memUsed: number;
  memTotal: number;
  memUsedBytes: number;
  memFreeBytes: number;
  tempCpu: number | null;
  gpuInfo?: { controllers?: Array<{ utilizationGpu?: number }> };
}

/** Model status shape */
export interface ModelStatus {
  installedModels?: string[];
  [key: string]: unknown;
}

/** Host embedding model id → Dev Edition catalog id. */
export const HOST_TO_DEVEDITION_MODEL: Record<string, string> = {
  'nomic-embed-v1.5': 'nomic-v1.5-q4',
  'multilingual-e5-base': 'bge-m3-q4',
  'bge-large-en': 'mxbai-large-q4',
  'jina-embed-v2-small': 'jina-v2-en-q4',
  'all-minilm-l6-v2': 'minilm-l6',
  'bge-base-en': 'snowflake-arctic-m',
  'openai-3-small': 'openai-3-small',
  'openai-3-large': 'openai-3-large',
  'vertex-gecko': 'vertex-gecko',
};

/** Dev Edition catalog id → host embedding model id (inverse mapping). */
export const DEVEDITION_TO_HOST_MODEL: Record<string, string> = {
  'nomic-v1.5-q4': 'nomic-embed-v1.5',
  'nomic-v1.5-q8': 'nomic-embed-v1.5',
  'bge-m3-q4': 'multilingual-e5-base',
  'mxbai-large-q4': 'bge-large-en',
  'jina-v2-en-q4': 'jina-embed-v2-small',
  'minilm-l6': 'all-minilm-l6-v2',
  'snowflake-arctic-m': 'bge-base-en',
  'openai-3-small': 'openai-3-small',
  'openai-3-large': 'openai-3-large',
  'vertex-gecko': 'vertex-gecko',
};
