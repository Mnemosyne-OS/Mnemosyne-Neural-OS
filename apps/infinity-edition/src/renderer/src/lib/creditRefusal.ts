// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creditRefusal — re-exported from shared/, where main's capture window reads
 * it too. The renderer's screens import it from here.
 *
 * @module lib/creditRefusal
 */
export { creditRefusalOf, type CreditRefusal } from '../../../shared/lib/creditRefusal';
