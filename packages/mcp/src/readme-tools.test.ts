/**
 * Drift guard: the README must document every tool the server registers, and
 * the counts in its headings must be the real ones.
 *
 * Why this exists. On 2026-08-31 the README described 8 memory tools under a
 * heading that said 11, while the server had been registering 14 for weeks:
 * `mnemosyne_about`, `mnemosyne_dream_bridges` and `mnemosyne_spine_assignments`
 * were reachable and documented nowhere. An MCP README is not decoration, it is
 * how an agent's operator finds out a tool exists at all, so an undocumented
 * tool is an unused one. Nothing failed, nothing warned: the number was typed by
 * hand next to a list that grew without it.
 *
 * Why it reads the file as TEXT rather than importing the arrays. `index.ts`
 * constructs a server and calls `run()` at module scope, so importing it from a
 * test would start an MCP server on stdio. It also exports nothing. Parsing is
 * the cheap, side-effect-free option, and a drift guard only needs the names.
 *
 * Run: `pnpm --filter @mnemosyne_os/mcp test` (tsx + node:test).
 */

import { test }         from 'node:test';
import assert           from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path             from 'node:path';

const HERE   = path.dirname(fileURLToPath(import.meta.url));
const MEMORY_SOURCE = readFileSync(path.join(HERE, 'tools-memory-schema.ts'), 'utf8');
const APPS_SOURCE   = readFileSync(path.join(HERE, 'tools-apps-schema.ts'), 'utf8');
const README = readFileSync(path.join(HERE, '..', 'README.md'), 'utf8');

/** Tool names declared in one tool-schema block. */
function toolsIn(block: string): string[] {
  return [...block.matchAll(/name:\s*'(mnemosyne_[a-z_]+)'/g)].map((m) => m[1]!);
}

// Three decks, each behind its own gate: always-on (memory + app tools),
// VOICE_TOOLS (MNEMO_VOICE=1), FORGET_TOOLS (MNEMO_FORGET=1). Splitting on the
// two gated declarations keeps gated tools out of the always-on count.
const [memoryAlwaysOn, forgetBlock] = MEMORY_SOURCE.split('export const FORGET_TOOLS');
assert.ok(forgetBlock, 'tools-memory-schema.ts no longer declares FORGET_TOOLS — update this guard');
const [appsAlwaysOn, voiceBlock]    = APPS_SOURCE.split('export const VOICE_TOOLS');
assert.ok(voiceBlock, 'tools-apps-schema.ts no longer declares VOICE_TOOLS — update this guard');

const ALWAYS_ON = [...toolsIn(memoryAlwaysOn!), ...toolsIn(appsAlwaysOn!)];
const VOICE     = toolsIn(voiceBlock);
const FORGET    = toolsIn(forgetBlock);

/** A tool counts as documented when it has its own bolded-code mention. */
const documented = new Set(
  [...README.matchAll(/\*\*`(mnemosyne_[a-z_]+)`\*\*/g)].map((m) => m[1]!),
);

test('the deck is non-empty, so a parse failure cannot pass as a green test', () => {
  assert.ok(ALWAYS_ON.length >= 10, `parsed only ${ALWAYS_ON.length} always-on tools`);
  assert.ok(VOICE.length >= 1, `parsed only ${VOICE.length} voice tools`);
  assert.ok(FORGET.length >= 1, `parsed only ${FORGET.length} erasure tools`);
});

test('every registered tool is documented in the README', () => {
  const missing = [...ALWAYS_ON, ...VOICE, ...FORGET].filter((t) => !documented.has(t));
  assert.deepEqual(
    missing,
    [],
    `these tools are registered but appear in no README row: ${missing.join(', ')}`,
  );
});

test('the README documents no tool the server does not register', () => {
  const registered = new Set([...ALWAYS_ON, ...VOICE, ...FORGET]);
  const ghosts = [...documented].filter((t) => !registered.has(t));
  assert.deepEqual(
    ghosts,
    [],
    `documented but not registered — a reader would call these and get an error: ${ghosts.join(', ')}`,
  );
});

test('the tools heading states the always-on count', () => {
  const m = README.match(/^## The (\d+) tools your agent gets$/m);
  assert.ok(m, 'the "## The N tools your agent gets" heading is gone or was reworded');
  assert.equal(
    Number(m![1]),
    ALWAYS_ON.length,
    `heading says ${m![1]}, the server registers ${ALWAYS_ON.length} without MNEMO_VOICE`,
  );
});

test('the total quoted under that heading counts every gated tool', () => {
  const m = README.match(/for (\d+) in all/);
  assert.ok(m, 'the "for N in all" total is gone or was reworded');
  assert.equal(
    Number(m![1]),
    ALWAYS_ON.length + VOICE.length + FORGET.length,
    `total says ${m![1]}, the server registers ${ALWAYS_ON.length + VOICE.length + FORGET.length} with every gate open`,
  );
});
