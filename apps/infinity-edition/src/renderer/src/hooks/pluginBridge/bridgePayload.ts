// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Payload gate of the cartridge bridge (doc 52 §« Payload schemas »).
 *
 * A request from a cartridge frame passes three gates, in this order:
 *   1. the action is in the registry (otherwise "not supported");
 *   2. the cartridge holds the action's declared permission ("Unauthorized");
 *   3. the payload matches the action's Zod schema, when it has one.
 * Only then does the handler run. The permission comes first so a cartridge
 * without the right learns nothing about the payload the action expects.
 *
 * The handler still receives the ORIGINAL payload, not Zod's parsed copy:
 * several handlers forward the whole object to main, and Zod's default
 * strip mode would silently drop a field main reads. The schema decides
 * accept or refuse; main stays the authority on what each field means.
 */
import type { ZodIssue, ZodTypeAny } from 'zod';

/** The code a refused payload carries, first word of the error string. */
export const BAD_PAYLOAD = 'BAD_PAYLOAD';

/**
 * Names one Zod issue by its path and kind, never by the value it saw: a
 * payload may carry a path on disk or the person's text, and this string
 * goes back to the cartridge and into the console.
 */
function describeIssue(issue: ZodIssue): string {
  const where = issue.path.length ? issue.path.join('.') : '(payload)';
  if (issue.code === 'invalid_type') return `${where}: expected ${issue.expected}, received ${issue.received}`;
  return `${where}: ${issue.code}`;
}

/**
 * Throws `BAD_PAYLOAD: <action>: <first issue>` when `payload` does not match
 * `schema`. No schema = nothing checked (the action still validates by hand,
 * or not at all: doc 52 lists which).
 */
export function checkBridgePayload(action: string, schema: ZodTypeAny | undefined, payload: unknown): void {
  if (!schema) return;
  const parsed = schema.safeParse(payload);
  if (parsed.success) return;
  const first = parsed.error.issues[0];
  throw new Error(`${BAD_PAYLOAD}: ${action}: ${first ? describeIssue(first) : 'rejected'}`);
}
