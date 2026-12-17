// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * explorerTypes.ts — the explorer's answers from main, named once.
 *
 * Derived from the preload contract (`window.mnemo.explorer`), never declared a
 * second time: a type written by hand next to the contract drifts from it.
 *
 * @module components/widgets/explorer/explorerTypes
 */
type Api = Window['mnemo']['explorer'];

export type ExplorerPlaces = NonNullable<Awaited<ReturnType<Api['places']>>['data']>;
export type ExplorerListing = NonNullable<Awaited<ReturnType<Api['list']>>['data']>;
