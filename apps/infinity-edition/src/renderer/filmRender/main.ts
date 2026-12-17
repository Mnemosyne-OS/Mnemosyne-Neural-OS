// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The film page: the engine and the hand-over hook first, then the film CLI's
 * own scene scripts, unchanged (packages/avatar/film/runtime). One scene for
 * the films made by hand and the films an agent asks for.
 *
 * @module filmRender/main
 */
import './boot';
import '../../../../../packages/avatar/film/runtime/overlays.js';
import '../../../../../packages/avatar/film/runtime/gaze.js';
import '../../../../../packages/avatar/film/runtime/scene.js';
