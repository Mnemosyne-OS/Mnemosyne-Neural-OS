// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Entry of the browser preview. The public interface's Vite config loads this
 * module ahead of main.tsx, so the fake bridge is in place before any module
 * reads window.mnemo. The app's own build never loads it.
 */
import { installPreviewBridge } from './previewBridge';

installPreviewBridge();
