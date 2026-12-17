// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * How long an icon just added to the dock keeps its ring (`.nav-just-added`,
 * globals.css): three 800 ms pulses and a margin. In its own file because
 * NavBar.tsx may export components only (React Fast Refresh).
 */
export const JUST_ADDED_MS = 2600;
