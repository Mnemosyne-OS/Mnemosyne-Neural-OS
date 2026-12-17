// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devDiagnosticsTypes — what the host hands back, named once.
 */
export type LoadedRuntime = NonNullable<
  Awaited<ReturnType<typeof window.mnemo.runtime.list>>['data']
>['runtimes'][number];

export type PurgeTarget = NonNullable<
  Awaited<ReturnType<typeof window.mnemo.storage.usage>>['data']
>['targets'][number];
