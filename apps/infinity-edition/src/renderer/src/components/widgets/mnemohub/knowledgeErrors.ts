// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * knowledgeErrors — the sentence for each refusal of `knowledge:setRoot`
 * (main/knowledge/knowledgeRoot.ts). Checked against the handler by the
 * coverage matrix in lib/ipcErrors.test.ts.
 *
 * @module mnemohub/knowledgeErrors
 */
import type { ErrorTable } from '../../../lib/ipcErrors';

export const KNOWLEDGE_ERROR_KEYS: ErrorTable = {
  KNOWLEDGE_ROOT_INVALID: 'hub.knowledgeRoot.err.invalid',
  KNOWLEDGE_ROOT_NOT_ABSOLUTE: 'hub.knowledgeRoot.err.invalid',
  KNOWLEDGE_ROOT_IN_USE: 'hub.knowledgeRoot.err.inUse',
  KNOWLEDGE_ROOT_INSIDE_VAULTS: 'hub.knowledgeRoot.err.insideVaults',
  KNOWLEDGE_ROOT_CONTAINS_VAULTS: 'hub.knowledgeRoot.err.containsVaults',
  KNOWLEDGE_ROOT_NOT_EMPTY: 'hub.knowledgeRoot.err.notEmpty',
  KNOWLEDGE_ROOT_NOT_WRITABLE: 'hub.knowledgeRoot.err.notWritable',
  KNOWLEDGE_ROOT_SAVE_FAILED: 'hub.knowledgeRoot.err.saveFailed',
};
