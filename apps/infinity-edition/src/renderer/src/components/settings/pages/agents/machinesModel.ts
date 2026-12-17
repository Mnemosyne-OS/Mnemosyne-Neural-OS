// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The pure half of « Mes machines » (doc 133 lot 5), apart from the component
 * so the component file exports only a component (Fast Refresh).
 */

/** A 6-digit code, readable at a glance: « 482 913 ». */
export function spacedCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** Codes added by the review of 2026-10-01: each one reaches the screen. */
export const SECOND_PASS_CODES = [
  'NO_PAIR', 'NOT_PAIRED', 'BAD_CERTIFICATE', 'NO_ADDRESS', 'PEER_NOT_TRUSTED', 'SEND_FAILED', 'NO_ROLES_STORE',
  'NO_IMAGE_ENGINE', 'THEIA_ENGINE_REQUIRED', 'LOCAL_ENGINE_NOT_INSTALLED', 'NO_LOCAL_MODEL',
  'RESULT_TOO_LARGE', 'RESULT_UNREADABLE', 'BAD_RESULT', 'TIMEOUT', 'UNKNOWN_REQUEST', 'UNKNOWN_TASK',
  // Pentest 2026-12, P2P-01: the other machine has not let this one drive its agents.
  'AGENTS_NOT_ALLOWED',
] as const;

/** The sentence key for a refusal main reported, or null for an unknown one. */
export function machineErrorKey(code: string): string | null {
  const bare = code.replace(/^REFUSED:\s*/, '');
  const known = ['NODE_OFFLINE', 'NOT_TRUSTED', 'ALREADY_PAIRED', 'NO_WALLET', 'NOT_CONNECTED', 'UNREACHABLE', 'NO_PROPOSAL', 'NO_MACHINES', 'STALE', 'P2P_UNAVAILABLE',
    'ROLE_NOT_OFFERED', 'MACHINE_LOST_TASK', 'BAD_PROMPT', 'BUSY', 'WRITE_FAILED',
    ...SECOND_PASS_CODES];
  return known.includes(bare) ? `agents.machineErr_${bare}` : null;
}

/** The sentence key for one task line, by its state (doc 133 lot 6). */
export function taskLineKey(state: string): string {
  switch (state) {
    case 'waiting': return 'agents.taskWaiting';
    case 'sent': return 'agents.taskSent';
    case 'running': return 'agents.taskRunning';
    case 'fetching': return 'agents.taskFetching';
    case 'done': return 'agents.taskDone';
    default: return 'agents.taskFailed';
  }
}
