// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Zod schemas of the `vault.*` bridge actions (doc 52 §« Payload schemas »).
 *
 * Written from what the cartridges in `apps/*` and `cartridge-sdk` actually
 * send and what main tolerates, not from the preload types alone: the SDK's
 * `setDocWatch` sends `{ path, enabled }` without `extensions`, Research
 * Edition sends `vault.rescan` a bare string. A schema stricter than its
 * callers breaks a cartridge; one looser than main lets a bad shape travel
 * to the IPC handler, where it fails with a less useful error.
 *
 * Objects keep Zod's default mode: unknown keys are neither refused nor
 * forwarded by the schema (the handler gets the original payload). Content
 * rules (a tile's emoji, an image's bytes, a path inside home) stay main's.
 */
import { z } from 'zod';

/** A non-empty string (an id, a name, a path on disk). */
const text = z.string().min(1);

/**
 * The payload of an action that takes none: absent, null or `{}`. Any key is
 * refused, so a cartridge that tries to NAME the app or the vault (say
 * `{ appId }` on `vault.sandbox.ensure`) hears that the field does not exist,
 * instead of silently getting its own.
 */
export const noPayloadSchema = z.object({}).strict().nullish();

/** `vault.memoryStats`: the vault and the access level the cartridge asks for. */
export const vaultMemoryStatsSchema = z.object({
  vaultId: text,
  level: z.enum(['OPEN', 'NORMAL', 'MAXIMUM']).optional(),
});

/** `vault.rescan`: the vault's workspace id, a bare string. */
export const workspaceIdSchema = text;

/**
 * `vault.spineStats`: the workspace id, bare (Research Edition) or as
 * `{ workspaceId, days }` (Sovereign BI). Main reads the id alone; `days`
 * is accepted and not used.
 */
export const vaultSpineStatsSchema = z.union([
  text,
  z.object({ workspaceId: text, days: z.number().optional() }),
]);

/** `vault.create`: the folder and the name are required; main fills the rest. */
export const vaultCreateSchema = z.object({
  parentDir: text,
  displayName: text,
  type: z.string().optional(),
  color: z.string().optional(),
  icon: z.string().optional(),
  description: z.string().optional(),
  parentId: z.string().nullable().optional(),
  provisional: z.boolean().optional(),
  spineMotors: z.array(z.string()).optional(),
  lexicalOnly: z.boolean().optional(),
});

/** `vault.delete`: the vault folder; `deleteDocs` removes the documents too. */
export const vaultDeleteSchema = z.object({
  path: text,
  deleteDocs: z.boolean().optional(),
});

/** `vault.reclassify`: the vault's workspace id and optional folder → spine rules. */
export const vaultReclassifySchema = z.object({
  path: text,
  rules: z.record(z.string()).optional(),
});

/**
 * One DocWatch target as a cartridge sends it. Only `path` is required: the
 * SDK's `setDocWatch` sends `{ path, enabled, recursive? }`, and main applies
 * the defaults of a full `DocWatchTarget`.
 */
const docWatchConfigSchema = z.object({
  path: text,
  enabled: z.boolean().optional(),
  extensions: z.array(z.string()).optional(),
  ignore: z.array(z.string()).optional(),
  depth: z.number().int().optional(),
  lastSyncAt: z.string().nullable().optional(),
  description: z.string().optional(),
  customSpine: z.string().optional(),
  spineMotor: z.string().optional(),
  autoApprove: z.object({
    patterns: z.array(z.string()),
    quarantineHours: z.number().optional(),
  }).optional(),
  gitOnly: z.boolean().optional(),
});

/** `vault.setDocWatch`: the vault folder and the target to add or edit. */
export const vaultSetDocWatchSchema = z.object({
  path: text,
  config: docWatchConfigSchema,
});

/** `vault.removeDocWatch`: the vault folder and the watched folder to drop. */
export const vaultRemoveDocWatchSchema = z.object({
  path: text,
  watchPath: text,
});

/**
 * `vault.updateManifest`: the vault folder and the patch. Main writes only
 * the fields it declares (`pickManifestPatch`); `permissions` passes whole
 * under decision C9, so its inner shape is main's to judge.
 */
export const vaultUpdateManifestSchema = z.object({
  path: text,
  updates: z.object({
    displayName: z.string().optional(),
    color: z.string().optional(),
    icon: z.string().optional(),
    description: z.string().optional(),
    permissions: z.record(z.unknown()).optional(),
    lexicalOnly: z.boolean().optional(),
    dreamExcluded: z.boolean().optional(),
  }),
});

/**
 * `vault.sandbox.forget`: chronicle ids of the app's own sandbox, positive
 * integers, at least one. A list holding anything else is refused whole;
 * before the schema the handler dropped the bad entries and went on.
 */
export const vaultSandboxForgetSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1),
});

/** `vault.pack.ensure`: the pack name; the app id is the bridge's, never the payload's. */
export const vaultPackEnsureSchema = z.object({
  pack: text,
  lexicalOnly: z.boolean().optional(),
});

/**
 * `vault.sandbox.describeTile`: the shape only. Main trims the icon, cuts the
 * labels and keeps the first three metrics, so no length is checked here.
 */
export const vaultSandboxDescribeTileSchema = z.object({
  icon: z.string().optional(),
  metrics: z.array(z.object({
    label: z.string(),
    spine: z.string().optional(),
  })).optional(),
});

/** `vault.sandbox.saveImage`: a file name and the bytes in base64; main sniffs both. */
export const vaultSandboxSaveImageSchema = z.object({
  name: text,
  base64: text,
});
