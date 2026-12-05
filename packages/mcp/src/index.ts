#!/usr/bin/env node
/**
 * @mnemosyne_os/mcp — MCP Server
 *
 * Exposes Mnemosyne OS as an MCP (Model Context Protocol) server. AI agents
 * (Claude, Cursor, Copilot, …) call these tools to reach the vault memory,
 * the active resonances and the git log.
 *
 * Transport: stdio (standard MCP)
 * Connection: ws://127.0.0.1:7799 (Mnemosyne OS SDK WebSocket server)
 *
 * Configure it in claude_desktop_config.json or .cursor/mcp.json:
 * ```json
 * {
 *   "mcpServers": {
 *     "mnemosyne": {
 *       "command": "npx",
 *       "args": ["-y", "@mnemosyne_os/mcp"]
 *     }
 *   }
 * }
 * ```
 *
 * [MCP][LAYER-2][ZERO-TRUST][SOVEREIGN-AI]
 */

import { PKG_VERSION }        from './version.js';
import { Server }              from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
// [SDK-INDEPENDENT] We do NOT import `@mnemosyne_os/sdk` here. Its 1.1.0 bundle
// crashes on `node` ESM startup with `Dynamic require of "events" is not
// supported` (tsup-bundled ws calls __require2() at module load time). The MCP
// must boot under plain `node dist/index.js` because that's how Claude Desktop
// and Claude Code launch it. We talk the same wire protocol via a local client.
import { BackendRefusedError, MnemoWsClient, type VoiceJob, type VoiceScene } from './ws-client.js';
import { unwrapContent, selectResonances, toResonanceView, resonanceLine, voiceError, renderReport, sceneReport,freshnessLine, queryRefusal, searchFailure, embedStallNote, findPosition, readCoverage, formatQueryRow } from './format.js';
import { localStamp, parseStoredTime, LOCAL_TIME_NOTE } from './local-time.js';
import { renderCovenant } from './covenant.js';
import { renderVaultList } from './vault-list.js';
import { formatDreamBridges } from './dream-bridges-format.js';
import { recordCall } from './usage.js';
import { toVaultToken, resolveVaultTarget, refuseUndeclaredWriteTarget, vaultGrant, vaultForHostDefault, DEMO_READ_SCOPE } from './vault-target.js';
import { AGENT_TOOLS, handleAgentTool, sessionsRoots } from './agents.js';
import { MAC_UPDATE_TOOLS, handleMacUpdateTool } from './mac-update.js';
import { annotated } from './annotations.js';
import { handleTodoAdd } from './todo-tool.js';
import { handleReviewTool } from './review-tool.js';
import { workingTreeOf } from '@mnemosyne_os/agent-transcripts/node';
import { handleTodoApply, handleTodoList } from './todo-edit-tool.js';
import { handleAgendaList, handleAgendaRemove, handleAgendaUpdate } from './agenda-edit-tool.js';
import { handleCockpitUpdate } from './cockpit-tool.js';
import { handleAgendaAdd } from './agenda-tool.js';
import { handlePhemeRadar, handlePhemeWatch } from './pheme-tool.js';
import { handleEgressExpected, handleEgressJournal, handleEgressUnexpected } from './egress-tool.js';
import { installHint, setupHint } from './install-hint.js';
import { needsRunningApp, FILE_PATH_CAVEAT, APP_RUNNING_CAVEAT, APP_NOT_RUNNING_MESSAGE } from './app-only-tools.js';
import { spawn }         from 'node:child_process';
import { existsSync }    from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// ── App Manifest for MCP server ────────────────────────────────────────────────

// ── Configuration (env-driven, generic defaults) ──────────────────────────────
//
// The MCP ships with neutral defaults that work for any Mnemosyne OS install
// (DEV is the host's own fallback name — it is NOT guaranteed to be mounted;
// see the note below). Each deployment surfaces its own vault layout via two
// env vars set in the host's MCP config (claude_desktop_config.json, .mcp.json…):
//
//   MNEMO_DEFAULT_VAULT=DEVELOPPEMENT          ← default vault for query/ingest
//   MNEMO_VAULTS=DEVELOPPEMENT,NOTES,RECHERCHE ← the vaults this server may reach
//
// In the Infinity Edition the user creates vaults and watched folders feed them,
// so users typically list their main code/notes/research vaults here.
//
// A list, once set, is the whole grant (vaultGrant in vault-target.ts). Until
// 2.1.3 the reserved DEV / PERSONAL / SOCIAL were added to every list, so
// leaving a personal vault out did not keep it out. With no list, those three
// stay declared as before: the host still routes them specially
// (`BUILTIN_VAULT_IDS` in pulse-router.ts), and an install that relies on them
// must stay reachable. They are NOT guaranteed to exist: `devVault` /
// `personalVault` / `socialVault` are all optional on the host, and on the
// install where this was found only SOCIAL was mounted.
//
// So the three names stay ACCEPTABLE and are never ADVERTISED. A declared
// scope says "I am allowed to ask for this"; only a census says "this exists".
// Conflating the two is what handed agents two addresses that cannot answer.

const GRANT = vaultGrant({
  MNEMO_DEFAULT_VAULT: process.env['MNEMO_DEFAULT_VAULT'],
  MNEMO_VAULTS:        process.env['MNEMO_VAULTS'],
});

// Whether a human actually NAMED the default, or whether we are falling back.
// The two are not the same promise: a declared default is a place someone
// chose, the fallback is the host's "first mounted sub-vault" alias. Writes are
// allowed to rely on the first and refuse the second — see
// refuseUndeclaredWriteTarget in vault-target.ts.
const DEFAULT_VAULT_DECLARED = GRANT.defaultDeclared;
const DEFAULT_VAULT          = GRANT.defaultVault;
const DECLARED_VAULTS        = GRANT.declared;

/**
 * What the host actually exposes, once measured. `null` means nobody has
 * measured it yet — never "there are none".
 *
 * Only successes are cached. A listing that failed because the app was closing
 * must not freeze this server into "unmeasurable" for the rest of its life,
 * and the retry costs one RPC on a path that only runs when a call is already
 * being refused.
 */
let vaultCensus: readonly string[] | null = null;

async function measureVaults(client: MnemoWsClient): Promise<readonly string[] | null> {
  if (vaultCensus) return vaultCensus;
  try {
    const r = await client.vaultsList();
    if (!r.success || !Array.isArray(r.vaults)) {
      console.error(`[mnemosyne-mcp] vault census unavailable: ${r.error ?? 'no vaults in reply'}`);
      return null;
    }
    // Same derivation `mnemosyne_vault_list` prints: the host's id is a PATH, and
    // the token is its last segment. Comparing raw ids against env-style tokens
    // is the mismatch that made the ⚠️ flag fire on every vault once already.
    vaultCensus = r.vaults
      .map(v => toVaultToken(String(v.id ?? '')) || toVaultToken(String(v.name ?? '')))
      .filter(Boolean);
    return vaultCensus;
  } catch (err) {
    console.error('[mnemosyne-mcp] vault census failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * Resolves an agent-supplied vault to a token the host will accept, or returns
 * the refusal text to hand straight back. See vault-target.ts for why the id
 * printed by `mnemosyne_vault_list` could never work as a target.
 *
 * Resolved twice on purpose. The happy path pays nothing — no host round-trip,
 * same pure call as before. The census is fetched only once a refusal is
 * certain, because that is the only moment this server prints a list of
 * destinations, and a destination list nobody measured is how DEV and PERSONAL
 * came to be offered on an install that has neither.
 *
 * `intent` carries the read/write asymmetry pulse-router already settled on: a
 * read landing in the wrong vault is visible and recoverable, a write is
 * permanent. So an unnamed target on an unconfigured deployment is tolerated
 * for reads and refused for writes.
 */
async function targetVault(
  client: MnemoWsClient,
  raw:    unknown,
  intent: 'read' | 'write' = 'read',
): Promise<{ vault: string } | { refusal: string }> {
  const requested = raw === undefined || raw === null ? undefined : String(raw);

  if (intent === 'write' && !requested?.trim() && !DEFAULT_VAULT_DECLARED) {
    return { refusal: refuseUndeclaredWriteTarget(DECLARED_VAULTS, await measureVaults(client)) };
  }

  // Reads may name a demo vault outside MNEMO_VAULTS (doc 149 §21); writes never.
  const demo = { demoRead: intent === 'read' };
  const r = resolveVaultTarget(requested, DECLARED_VAULTS, DEFAULT_VAULT, undefined, demo);
  if (r.ok) return { vault: r.vault };

  const present = await measureVaults(client);
  const measured = resolveVaultTarget(requested, DECLARED_VAULTS, DEFAULT_VAULT, present, demo);
  return { refusal: measured.ok ? r.error : measured.error };
}

/**
 * Voice rendering — OFF unless the host's MCP config asks for it:
 *
 *   "env": { "MNEMO_VOICE": "1" }
 *
 * Opt-in for two reasons, and neither is timidity. Declaring `voice:speak`
 * makes the OS ask the human to authorize cloning their voice — a dialog that
 * has no business appearing for someone who installed this to search their
 * notes. And four extra tools sit in the context window of every agent that
 * connects, whether or not it will ever make audio.
 *
 * So the capability is opted into twice: once in config, once in the dialog.
 * For a thing that can produce a recording of someone saying words they never
 * said, twice is the right number.
 */
const VOICE_ENABLED = process.env['MNEMO_VOICE'] === '1';

/**
 * Erasure, off unless the human asks for it by name.
 *
 * The host has had `sdk.forget` all along — it is the GDPR erasure path. What
 * was missing was a door, and a door is exactly the thing to be careful about:
 * every other memory tool in here is additive, so this is the only one whose
 * mistake cannot be undone by writing again.
 *
 * The governance tenet is that Mnemosyne never deletes SILENTLY, and that
 * deletion is the human's to make. An env var the human sets, plus an intent
 * the host grants, is that sentence expressed twice — the same shape the voice
 * gate above uses, and for the same reason. Off by default means an agent that
 * was never told it may erase memory cannot discover the capability and use it.
 */
const FORGET_ENABLED = process.env['MNEMO_FORGET'] === '1';

/**
 * Poll a render until it settles or the caller's patience runs out.
 *
 * Returning the job either way is the point: an agent that gets a timeout
 * cannot tell a slow render from a dead one, and its natural next move — start
 * again — doubles a wait it was already inside, on an engine that can only do
 * one synthesis at a time. So a render still going comes back as a render still
 * going, with the id to poll.
 *
 * The interval widens as the wait grows: a short script is caught within a
 * second, a long one is not polled sixty times for nothing.
 */
async function waitForRender(
  client: MnemoWsClient,
  started: VoiceJob,
  waitSeconds: number,
): Promise<VoiceJob> {
  const deadline = Date.now() + waitSeconds * 1000;
  let job = started;
  let interval = 1_000;
  while (job.state === 'rendering' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, Math.min(interval, Math.max(0, deadline - Date.now()))));
    interval = Math.min(interval * 1.4, 8_000);
    const r = await client.voiceStatus(job.id);
    // A status call that fails mid-wait must not erase what we already know:
    // keep the last good snapshot and let the caller poll again.
    if (r.success && r.job) job = r.job;
    else break;
  }
  return job;
}

/** {@link waitForRender} for a scene (doc 262): same widening poll, same rule, a scene still going comes back as still going. */
async function waitForScene(
  client: MnemoWsClient,
  started: VoiceScene,
  waitSeconds: number,
): Promise<VoiceScene> {
  const deadline = Date.now() + waitSeconds * 1000;
  let scene = started;
  let interval = 1_000;
  while (scene.state === 'rendering' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, Math.min(interval, Math.max(0, deadline - Date.now()))));
    interval = Math.min(interval * 1.4, 8_000);
    const r = await client.voiceSceneStatus(scene.id);
    if (r.success && r.scene) scene = r.scene;
    else break;
  }
  return scene;
}

/**
 * The `mnemosyne-review-wait` command that ships next to this server (doc 196
 * §15), quoted for a shell, or undefined when this build has none (run from
 * source, or a bundle that left it out): a STILL WAITING answer never names a
 * command that is not there.
 */
function reviewListenCommand(): string | undefined {
  const file = join(dirname(fileURLToPath(import.meta.url)), 'review-wait.js');
  return existsSync(file) ? `node "${file}"` : undefined;
}

const MCP_MANIFEST = {
  // 🚨 THE ID IS THE GRANT KEY, never a display string. The host stores the
  // approved scopes against it (`sdk-ws-server`'s registry, persisted), so
  // renaming it would present this server to every existing install as an app
  // nobody has ever authorised. It stays `mnemosyne-mcp` whatever the name says.
  id:              'mnemosyne-mcp',
  // 🚨 THE "OS" IS LOAD-BEARING. This is a user-facing identity: it is what the
  // consent dialog asks about and what the arrival card prints when this server
  // writes to the human's calendar or backlog ("by Mnemosyne OS MCP"). The
  // product is Mnemosyne OS — "an operating system for memory", not an app
  // called Mnemosyne — and it is also what tells it apart from the homonyms.
  // This literal read "Mnemosyne MCP Server" and had been dropping the OS on
  // every one of those surfaces.
  name:            'Mnemosyne OS MCP',
  version:         PKG_VERSION,
  mnemosyne_sdk:   '^1.4.0',
  author:          'Mnemosyne Labs',
  description:     'MCP bridge that gives AI agents access to vault memory and resonances',
  // Scopes declared for every vault the deployment cares about. Without these,
  // the server returns SCOPE_DENIED on queries against unlisted vaults.
  scopes:          [
    ...DECLARED_VAULTS.flatMap(v => [`vault:read:${v}`, `vault:write:${v}`]),
    // Demo vaults an agent set up with vault.demoCreate (doc 149 §21): READ only,
    // whatever MNEMO_VAULTS says. The host grants a call only for a vault that
    // carries the demo marker, so this reaches no real vault.
    DEMO_READ_SCOPE,
    'monorepo:read', 'agents:read',
    // [v1.2] Read-only introspection: Dream State bridges.
    'bridge:read',
    // [v1.7] The human's To-do backlog. Its own scope: a vault write is not a
    // backlog write. Not sensitive — first-party auto-grant applies.
    'todo:write',
    // [v1.9] READING the backlog is its own act. `todo:write` lets a caller put
    // things in; it does not let it enumerate what is already there, and the
    // change tools need the ids that read hands back. Not sensitive -
    // first-party auto-grant applies, as it already did to the write.
    'todo:read',
    // [v1.8] The human's calendar. Its own scope, same reasoning as the
    // backlog above: filing a task is not filing an appointment. Not
    // sensitive — first-party auto-grant applies.
    'agenda:write',
    // [v1.9] Same split for the calendar.
    'agenda:read',
    // [v1.8] The agent's own status card on the human's canvas (doc 110 §9).
    // Presence on the shell, not a read: its own scope, first-party auto-grant.
    'cockpit:write',
    // [v1.10] Pheme, the human's reputation radar (doc 75 §14). Two scopes:
    // changing the WATCHED LISTS is not the same act as reading what the
    // radar found, and neither is a vault write or a backlog write. Not
    // sensitive — first-party auto-grant applies. There is no posting scope.
    'pheme:profile',
    'pheme:read',
    // The diagnostic port (doc 284 lot 5): the app's journal of what it sent
    // over the network. Read only. The scope alone opens nothing: the host
    // answers PORT_OFF until the PERSON opens the port in Settings.
    'egress:read',
    // Ask the human about a video and wait for their answer (doc 196). Not
    // sensitive: the file must sit in the send folders, the answer goes back
    // to the caller only, and an approval never publishes anything.
    'review:ask',
    // Push one local file to Hermes' Telegram home channel (Bot API). Not
    // sensitive — first-party auto-grant; the recipient is always the home
    // chat the person already configured, never a chat id from the caller.
    'telegram:homeSend',
    // [v1.6] Voice rendering. A SENSITIVE scope on the host: even though this
    // MCP is first-party, the human is asked for it once, by name, and the
    // dialog says what it means. Declaring it here is a REQUEST, and a denial
    // costs only the voice tools — every memory tool keeps working.
    ...(VOICE_ENABLED ? ['voice:speak'] : []),
  ],
  vaults:          DECLARED_VAULTS,
  intents:         [
    'QUERY', 'INGEST', 'GIT_LOG', 'LIST_AGENTS', 'LIST_VAULTS', 'BRIDGE_READ', 'TODO_WRITE', 'TODO_READ', 'AGENDA_WRITE', 'AGENDA_READ', 'COCKPIT_WRITE',
    'PHEME_PROFILE', 'PHEME_READ', 'EGRESS_READ', 'TELEGRAM_HOME_SEND', 'REVIEW_ASK',
    ...(VOICE_ENABLED ? ['VOICE_SPEAK'] : []),
    // [v1.11] Erasure. Declared only when the human armed MNEMO_FORGET, so a
    // default install cannot be talked into deleting anything: the host refuses
    // the call outright when the intent is absent from this manifest.
    ...(FORGET_ENABLED ? ['FORGET'] : []),
  ],
} as any;

// ── Tool definitions ───────────────────────────────────────────────────────────

const TOOLS = [
  {
    name:        'mnemosyne_mac_update_check',
    description: 'macOS only. Check whether a newer Mnemosyne OS is published and what an update would do, without writing anything. It reads the installed version in /Applications, the latest release manifest (latest-mac.yml), the macOS version, whether the app is running, and whether the key files exist (never their content). Works with the app closed. Call it before mnemosyne_mac_update_install and show its answer to the person.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name:        'mnemosyne_mac_update_install',
    description: 'macOS only. Install the latest Mnemosyne OS release in place of the one in /Applications, the way a careful person would. It downloads the dmg and checks its size and sha512 against latest-mac.yml, copies keys.enc, keys-transfer.json and model-config.json to ~/.mnemosyne/update-backups/<time>/, asks the app to quit and waits for its own shutdown (it never kills it), copies the new app beside the old one, verifies its signature, swaps them (the old app goes to the backup folder) and relaunches. It stops at the first refusal and says which. Works with the app closed. After it, macOS asks the PERSON for Keychain access: tell them to click Always Allow; never click it for them. Needs the exact version mnemosyne_mac_update_check reported and confirm: true.',
    inputSchema: {
      type: 'object',
      properties: {
        version: { type: 'string', description: 'The version mnemosyne_mac_update_check reported as the latest release, exactly.' },
        confirm: { type: 'boolean', description: 'true, once the person agreed to the update.' },
      },
      required: ['version', 'confirm'],
    },
  },
  {
    name:        'mnemosyne_about',
    description: 'Re-read the server instructions: the governance tenet, the vault protection model (NORMAL and MAXIMUM, mixableWith, isolated sandbox vaults), the spine model, and the rules for an agent working on someone else\'s memory. Most clients show this text on connect. Call it if yours did not, or to read it again.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name:        'mnemosyne_memory_query',
    description: 'Search a vault and get the matching memories back word for word: notes, code, decisions, session summaries, commit history. Nothing is rewritten, so use this when you need the source text itself, to quote it or to write documentation from it. Ranking is vector similarity fused with a local BM25 channel, weighted by spine type. To FIND something rather than quote it, prefer mnemosyne_memory_ask, even when you only want its sources. It retrieves deeper and re-ranks, so it catches rare literal terms this tool misses: proper nouns, identifiers, product names. The score is not a confidence value. A hit and a miss come back with similar numbers, so judge the text, not the number beside it.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type:        'string',
          description: 'The search query. Be specific. Examples: "why we moved off Postgres", "the retry logic in the payment worker", "notes from the March planning session".',
        },
        limit: {
          type:        'number',
          description: 'Max number of results (default: 10, max: 50)',
          default:     10,
        },
        vault: {
          type:        'string',
          description: `Vault TOKEN to search, case-insensitive. A token is the folder name uppercased, with spaces and hyphens as underscores. This deployment's default is "${DEFAULT_VAULT}". It is also scoped for: ${DECLARED_VAULTS.filter(v => v !== DEFAULT_VAULT).join(', ') || '(none)'}. That list is configuration rather than a census, so call mnemosyne_vault_list to see which of them exist on this machine. Anything outside the list is refused, except a demo vault (DEMO_ token, made with the vault.demoCreate action), which is readable here.`,
          default:     DEFAULT_VAULT,
        },
        spine_type_filter: {
          type:        'array',
          items:       { type: 'string' },
          description: 'Optional whitelist of spine types. Use ["ARCHITECTURE"] for design docs, ["GIT"] for commit history, ["BUGFIX","DEBUG"] for incident knowledge, ["SOURCE_CODE"] for code only. Omit it to get every type, with the SOURCE_CODE scope weighting deciding the ranking.',
        },
        max_content_chars: {
          type:        'number',
          description: 'Per-memory snippet size in characters (default 600). Each result is cut to this length, with a hint about its full size. Raise it past 2000 when you need whole files, and watch your context window.',
          default:     600,
        },
      },
      required: ['query'],
    },
  },
  {
    name:        'mnemosyne_memory_ask',
    description: 'Ask a question and get a prose answer grounded in the vault, plus the memories it drew on. It runs the full local RAG pipeline: deeper retrieval, lexical fusion and a re-rank. That also makes it the better retriever, so reach for it whenever you need to find something, and read the Sources list even if you ignore the prose. It is at its best on why, who and how questions that span many memories. It takes up to about 30 seconds. The prose is a model rewording of the sources, so quote the sources instead, or fetch them with mnemosyne_memory_query. Check them before you trust the answer.',
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type:        'string',
          description: 'A question in plain language, the way you would ask a colleague who knows the material. Be specific.',
        },
        vault: {
          type:        'string',
          description: `Vault to reason over, case-insensitive. Default for this deployment: "${DEFAULT_VAULT}". A vault this server is not scoped for is refused, except a demo vault (DEMO_ token), which is readable.`,
          default:     DEFAULT_VAULT,
        },
      },
      required: ['question'],
    },
  },
  {
    name:        'mnemosyne_vault_list',
    description: 'List the memory vaults this server can reach, each with its token, display name, memory count and, when the owner wrote one, a line on what it holds. Call it first when you are unsure which vault to work against, or when the user names a store you have not seen. Pass the bold token as the `vault` argument of the other tools. A vault outside this server\'s grant is never named here; the note under the list, when there is one, says how the user grants it.',
    inputSchema: {
      type:       'object',
      properties: {},
    },
  },
  {
    name:        'mnemosyne_memory_ingest',
    description: 'Write a memory into a vault: a decision, an architecture note, a debug finding, a session summary. It is stored permanently and indexed for every future agent to retrieve. Use it at the end of a meaningful work session, or whenever a decision is reached that someone will want to recall later.',
    inputSchema: {
      type: 'object',
      properties: {
        content: {
          type:        'string',
          description: 'The content to store. Markdown works. Write it self-contained, and say WHY the decision was made rather than only what was decided.',
        },
        spine_type: {
          type:        'string',
          description: 'Semantic type of the content. ARCHITECTURE is boosted heavily in code-scope queries: use it for design docs, big-picture decisions and structural choices. DECISION for narrower trade-offs. BUGFIX and DEBUG for incident learnings. SESSION for where you left off. FEATURE for new capabilities. NOTE for the rest.',
          enum:        ['DECISION', 'ARCHITECTURE', 'DEBUG', 'BUGFIX', 'FEATURE', 'NOTE', 'SESSION', 'RESONANCE', 'CUSTOM'],
          default:     'NOTE',
        },
        vault: {
          type:        'string',
          description: `Target vault TOKEN: the folder name uppercased, with spaces and hyphens as underscores. Default for this deployment: "${DEFAULT_VAULT}". Scoped tokens, which are configuration rather than a census: ${DECLARED_VAULTS.join(', ')}. Ingest is permanent, so confirm the vault exists with mnemosyne_vault_list before writing anywhere new.`,
          default:     DEFAULT_VAULT,
        },
      },
      required: ['content'],
    },
  },
  {
    name:        'mnemosyne_resonance_list',
    description: 'List the resonances recorded in the default vault. A resonance is a workspace that tracks one ongoing project. Each entry carries its id, its last phase, how many minutes ago it moved, and the id of the memory behind it. Read-only. There is no status filter, so you get every resonance the scan matched in one vault, from at most 30 candidates. An empty result is written in words and means no resonance has been recorded yet. Read one in full with mnemosyne_position_get, or write a new one with mnemosyne_position_update.',
    inputSchema: {
      type:       'object',
      properties: {},
    },
  },
  {
    name:        'mnemosyne_position_get',
    description: 'Read where one resonance was left: the phase, and the free-text note an agent or the cockpit wrote when it stopped. Read-only. It returns the resonance id, when it was saved, the spine type of the memory, and the whole note. An id nothing was ever saved under answers in plain words and points at mnemosyne_position_update, so a blank history and a failed call do not look alike. Call mnemosyne_resonance_list when you do not know the id.',
    inputSchema: {
      type: 'object',
      properties: {
        resonance_id: {
          type:        'string',
          description: 'ID of the resonance, for example "checkout-rewrite" or "v2-migration".',
        },
      },
      required: ['resonance_id'],
    },
  },
  {
    name:        'mnemosyne_position_update',
    description: 'Record where you left off on a resonance: phase, current state, next steps. Call it at the end of a session. It is stored as a DECISION memory in the vault.',
    inputSchema: {
      type: 'object',
      properties: {
        resonance_id: {
          type:        'string',
          description: 'ID of the resonance to update',
        },
        position: {
          type:        'string',
          description: 'Description of the current position / what was done / what is next',
        },
        phase: {
          type:        'string',
          description: 'Current phase label (e.g. "Phase 52", "v1.1.0 release")',
        },
      },
      required: ['resonance_id', 'position', 'phase'],
    },
  },
  {
    name:        'mnemosyne_git_log',
    description: 'Read recent commits from the git repository this Mnemosyne OS is configured to read. Read-only. Each commit carries an 8-character hash, the subject line, the author and the date, newest first. The path is set on the app side, so this cannot be pointed at another checkout, and it needs the monorepo:read scope. When either is missing the answer names what is missing, rather than returning an empty list that would read as "no commits". Use mnemosyne_memory_query for the reasoning behind a change.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type:        'number',
          description: 'Number of commits to return (default: 20)',
          default:     20,
        },
        since: {
          type:        'string',
          description: 'Time range (e.g. "7 days ago", "2024-01-01")',
          default:     '30 days ago',
        },
      },
    },
  },
  {
    name:        'mnemosyne_dream_bridges',
    description: 'List the connections the Dream State engine found between memories while the machine was idle. Each bridge links two memories, sometimes from different vaults, with a Dream Bridge Score, a raw cosine similarity, and a short excerpt of both sides. A side marked "inferred" was matched on its id and spine type in the only vault that fits (older scans did not record the vault): likely, not certain. Use it to surface associations the memory made on its own, to audit whether they are insightful or noise, or to seed creative exploration. An empty list is normal and means the engine has not produced bridges yet. It runs on idle time, when the user enables it in Settings.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type:        'number',
          description: 'Max bridges to return, strongest (highest dbs) first (default: 50, server cap: 200).',
          default:     50,
        },
        min_dbs: {
          type:        'number',
          description: 'Only bridges with a Dream Bridge Score at or above this value (0-1).',
        },
        session_id: {
          type:        'string',
          description: 'Restrict to one dream scan session.',
        },
        chronicle_id: {
          type:        'number',
          description: 'Only bridges touching this chronicle id (either endpoint).',
        },
        include_unresolved: {
          type:        'boolean',
          description: 'Also list bridges where a memory could not be found (ambiguous or missing side). Default false: they are left out and counted.',
        },
      },
    },
  },
  {
    name:        'mnemosyne_spine_assignments',
    description: 'See how Mnemosyne classified its memories. It returns the memory-to-spine assignments for one vault, newest first, and the per-spine counts for the whole vault. Use it to check whether memories landed in the right spines, to read a vault\'s composition at a glance, or to find the taxon ids to pass as spine_type_filter in mnemosyne_memory_query. Set include_taxonomy to also get the global spine tree.',
    inputSchema: {
      type: 'object',
      properties: {
        vault: {
          type:        'string',
          description: `Vault to inspect, case-insensitive. Default for this deployment: "${DEFAULT_VAULT}".`,
          default:     DEFAULT_VAULT,
        },
        spine_type: {
          type:        'string',
          description: 'Restrict the assignment page to one spine taxon id (e.g. "DOCUMENT", "GIT"). Counts stay whole-vault.',
        },
        limit: {
          type:        'number',
          description: 'Max assignments returned (default: 25 to stay context-friendly, server cap: 500).',
          default:     25,
        },
        offset: {
          type:        'number',
          description: 'Pagination offset (default: 0).',
          default:     0,
        },
        include_taxonomy: {
          type:        'boolean',
          description: 'Also return the global spine taxonomy tree (natures → sub-spines).',
          default:     false,
        },
      },
    },
  },

  // ── Agent awareness ────────────────────────────────────────────────────────
  // These read transcript FILES on disk. They do not touch the vault, do not
  // need Mnemosyne OS to be running, and do not spend a token — which is what
  // makes "check before you commit" cheap enough to actually do.
  {
    name:        'mnemosyne_agent_list',
    description: 'List the other coding-agent sessions on this machine, read from the transcript files their harnesses already write to disk. Metadata only: conversation name, project, git branch, model, last tool, how many files were touched, and when a line was last written. It reads every harness installed here, not just your own, so you can see a session from a different agent working in your repository. Use it before you touch shared state. It reports when a line was last seen and you draw the conclusion: a crashed session and an idle one fall equally silent, so nothing here can tell you an agent is working. Works with the Mnemosyne OS app closed.',
    inputSchema: {
      type: 'object',
      properties: {
        live_only: {
          type:        'boolean',
          description: 'Only sessions that wrote a line recently (see the window printed in the answer). Default false, which lists the most recent sessions whether or not they moved lately.',
          default:     false,
        },
        project: {
          type:        'string',
          description: 'Keep only sessions whose project path contains this string. Pass the repository folder name to scope the answer to the repo you are working in.',
        },
        limit: {
          type:        'number',
          description: 'How many transcripts to open PER HARNESS, newest first (default 40, max 200). Capping the merged total instead would let a chatty agent push a quiet one off the end, and the quiet one is the session you did not know about.',
          default:     40,
        },
      },
    },
  },
  {
    name:        'mnemosyne_agent_collisions',
    description: 'Check whether two agent sessions are live in the same git working tree and branch right now, across every installed harness. Call it before `git add -A`, before a commit, and before a rebase: one working tree shares one git index, so a commit from one session picks up whatever the other has staged. It answers from transcript files on disk and needs neither Mnemosyne OS nor a token. Each recorded directory is resolved to its working tree first, because one `cd` into a subfolder would make two sessions in one repository look like two projects. A clean answer covers what is readable: a session whose transcripts live elsewhere does not appear at all, and sessions whose harness records no directory are listed separately as unplaceable.',
    inputSchema: {
      type: 'object',
      properties: {
        project: {
          type:        'string',
          description: 'Restrict to one working tree, matched exactly (separators and case are normalised). Pass the output of `git rev-parse --show-toplevel`. Omit to check every project on the machine.',
        },
      },
    },
  },
  {
    name:        'mnemosyne_agent_files',
    description: 'List the files other agent sessions wrote or edited recently, newest first, with the session each one came from. Paths and timestamps only. Each entry says how it is known. `recorded` means the harness logged a file-writing tool call. `from a command` means a redirection was read out of a shell command the session ran, which may never have completed. It spans every installed harness and names the agent each line came from. Use it to see what another session has already touched before you edit the same area.',
    inputSchema: {
      type: 'object',
      properties: {
        project: {
          type:        'string',
          description: 'Keep only files from sessions whose project path contains this string.',
        },
        contains: {
          type:        'string',
          description: 'Keep only paths containing this string. A folder name works as well as a file name.',
        },
        limit: {
          type:        'number',
          description: 'Max files to return (default 40, max 200).',
          default:     40,
        },
      },
    },
  },
  {
    name:        'mnemosyne_cockpit_update',
    description: 'Update your own status card on the user\'s canvas, the cockpit. Call it when you start a task ("working", with a short title and status), when you need the user ("waiting"), when you are stuck ("blocked"), and when you finish ("done"). "waiting" and "blocked" make the card pulse and the taskbar flash. Send "waiting" IN THE SAME TURN as the question you ask the user, right before you stop: the harness only knows to say "waiting" for a permission prompt, and a question asked in the chat is otherwise just the end of a turn — the user never sees that you are waiting for them. Your "waiting" survives the harness saying the turn ended. You declare the state; the app prints it next to the time since your last call, so keep calling at real milestones or the card goes quiet. The answer carries any message the user left on your card. Read it and act on it. Needs the app window open. This is a card, so nothing is stored in memory.',
    inputSchema: {
      type: 'object',
      properties: {
        state: {
          type:        'string',
          enum:        ['working', 'waiting', 'done', 'blocked', 'closed'],
          description: '"working" = on it; "waiting" = you asked the human something and stopped; "done" = the task is finished; "blocked" = you cannot continue without them; "closed" = this conversation is over (removes the card).',
        },
        title: {
          type:        'string',
          description: 'What this conversation is about, in a few words (the card\'s title). Give it at least once; later calls may omit it.',
        },
        status: {
          type:        'string',
          description: 'One line: what you are doing right now, or what you need. 160 characters max.',
        },
        detail: {
          type:        'array',
          items:       { type: 'string' },
          description: 'Up to 4 short lines under the status (files, a branch, a count). Optional.',
        },
        desktop: {
          type:        'string',
          description: 'The desktop this session should put its cards on, by name, exactly as the human wrote it. Send it once when they tell you; the card stays there for the rest of the conversation without you repeating it. The match is exact apart from case, and an unknown or duplicated name is reported back with the names that exist rather than guessed at. Leave it out and the card goes to whichever desktop answers for this project, which is what most sessions want.',
        },
        attention: {
          type:        'boolean',
          description: 'Ask for the human\'s eye even in "working"/"done" (the card pulses, the taskbar flashes). "waiting" and "blocked" ask on their own.',
          default:     false,
        },
        session: {
          type:        'string',
          description: 'Only when the harness publishes no CLAUDE_CODE_SESSION_ID: a stable id for this conversation, reused on every call.',
        },
      },
      required: ['state'],
    },
  },
  {
    name:        'mnemosyne_pheme_watch',
    description: 'Add a subreddit, a Hacker News search query or a topic to the user\'s Pheme radar, or take one off. Pheme is their reputation cartridge: it finds fresh threads worth a genuine reply. The lists belong to them. An operation that would empty one is refused. Every operation reports its own outcome: done, already there, not there, refused. The user gets a receipt in Pheme naming this agent and what changed. Use it when a conversation finds a community worth watching. It scans nothing and posts nothing; the user posts. Needs the app running, though Pheme itself can be closed.',
    inputSchema: {
      type: 'object',
      properties: {
        ops: {
          type:        'array',
          description: 'The changes, in order. Up to 50.',
          items: {
            type: 'object',
            properties: {
              op:    { type: 'string', enum: ['add', 'remove'] },
              kind:  { type: 'string', enum: ['sub', 'topic', 'hnQuery'], description: '"sub" = a subreddit (with or without r/); "topic" = an expertise topic that scores every network\'s radar; "hnQuery" = a Hacker News search query.' },
              value: { type: 'string', description: 'The subreddit name, topic or query. 120 characters max.' },
            },
            required: ['op', 'kind', 'value'],
          },
        },
      },
      required: ['ops'],
    },
  },
  {
    name:        'mnemosyne_pheme_radar',
    description: 'Read what the user\'s Pheme radar last found: fresh threads in the subreddits and Hacker News queries they watch. Each thread carries a topic score, and a tier once they have run the Mnemosyne pass. The tier says how much substance they can bring to that thread. The answer leads with when the scan ran, because it is only as fresh as the last time they opened Pheme and pressed Scan. Use it to find threads to draft a reply for; the user posts it. "No radar" means no scan has been projected yet, so ask them to open Pheme and scan. Needs the app running, though Pheme itself can be closed.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'How many threads at most (default 30, max 100).', default: 30 },
        tier:  { type: 'string', enum: ['high', 'mid', 'low'], description: 'Only threads of this tier. Omit for all (unranked ones included, last).' },
      },
    },
  },
  {
    name:        'mnemosyne_todo_add',
    description: 'Put tasks into the user\'s To-do backlog, the To-do widget on their canvas, in order and optionally under named steps. Use it when a conversation has settled what to do. Name the destination list in "list": call once without it to get the existing lists back on a LIST_NOT_FOUND answer, or pass create_list: true to make a new one. Always name a list, and file one plan into ONE list, its steps as "group". Write each text as a short title a person can say aloud (about 80 characters); the detail goes in "description". A rule, a trap or a decision is not something to do: file it with kind "note", so it stays as context and counts in no total. On a recent app your tasks wait in « To triage » until the human keeps them, and each gets a number (#42) shown by mnemosyne_todo_list. The app routes the write through the widget\'s own store, so what you file is what the user sees. ' + FILE_PATH_CAVEAT + ' To read the backlog back or change what is in it, see mnemosyne_todo_list, mnemosyne_todo_update and mnemosyne_todo_categories.',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type:        'array',
          description: 'The tasks, in execution order. Each item is a string, or an object: "text" (a short title), "group" (the STEP it belongs to, e.g. "Step 1 · Mockup"; tasks with the same group are shown under one header), "description" (the detail, 4000 max), "kind" ("note" for context that is not a thing to do), "status" ("doing", "waiting" or "someday"), "priority" ("high" or "low"), "attachments" (absolute paths of files or folders the task is about, or {"path", "kind": "file"|"dir", "label"}). 300 characters max per text; a longer text is filed shortened and the answer says so.',
          items: {
            anyOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  group: { type: 'string' },
                  description: { type: 'string' },
                  kind: { type: 'string', enum: ['note'] },
                  status: { type: 'string', enum: ['doing', 'waiting', 'someday'] },
                  priority: { type: 'string', enum: ['high', 'low'] },
                  attachments: {
                    type: 'array',
                    items: {
                      anyOf: [
                        { type: 'string' },
                        { type: 'object', properties: { path: { type: 'string' }, kind: { type: 'string', enum: ['file', 'dir'] }, label: { type: 'string' } }, required: ['path'] },
                      ],
                    },
                  },
                },
                required: ['text'],
              },
            ],
          },
        },
        list: {
          type:        'string',
          description: 'Displayed name of the destination list, case-insensitive: "Today", "WIP", or a list the user created. Omitted, it goes to the first original list. An unknown name with create_list false is refused, and the answer gives the names that exist.',
        },
        create_list: {
          type:        'boolean',
          description: 'Create the list named in "list" when it does not exist. Default false, so an agent does not invent lists in someone\'s backlog without saying so.',
          default:     false,
        },
        color: {
          type:        'string',
          description: 'Hex colour (#rrggbb) for a list being created. Optional; the host picks the next swatch otherwise.',
        },
      },
      required: ['tasks'],
    },
  },
  {
    name:        'mnemosyne_todo_list',
    description: 'Read the user\'s To-do backlog back: the lists that exist (the person may call a list a category or a project) and the tasks in them, each with the id (and the short number, #42) you need to change it, its status, priority, whether it is a note or waits in triage, and the names of its attached files. Call this before mnemosyne_todo_update, which names tasks by id or number. A phrase like "delete the task about the invoice" reads perfectly and can still match the wrong task. This is also the way to answer "what is on my plate", or to check whether something is already filed before you add a duplicate. Without list, the answer opens with the tasks that need attention (overdue, due within 7 days, high priority, in progress), each with its reason: answer from those first. ' + FILE_PATH_CAVEAT + ' Scope todo:read.',
    inputSchema: {
      type: 'object',
      properties: {
        list: {
          type:        'string',
          description: 'Only this list, by displayed name (case-insensitive) or by the key shown in brackets. « The Cursor category » or « my Vitrine Studio tasks » name a list: pass it here. Omitted = every list. A name that matches nothing returns NO tasks rather than silently widening to all of them.',
        },
        include_done: {
          type:        'boolean',
          description: 'Include tasks already checked off. Default false: the open ones are what almost every question is actually about. Tasks moved to the ARCHIVE are never listed, only counted.',
          default:     false,
        },
        limit: {
          type:        'number',
          description: 'Maximum tasks returned (default and ceiling: 300). The answer always says how many matched and how many were cut.',
        },
        include_paths: {
          type:        'boolean',
          description: 'Also print the full path of each attached file or folder, not only its name. Default false. A folder\'s content is never listed here.',
          default:     false,
        },
      },
    },
  },
  {
    name:        'mnemosyne_todo_update',
    description: 'Change the user\'s To-do backlog: edit a task, tick it off, move it to another list, or take it out. Every operation names a task by the id from mnemosyne_todo_list, so call that first. Removing a task archives it by default, and it can be restored. Pass permanent: true only when the user asked for it to be deleted outright. The whole batch is applied in order as one save, and each operation reports its own outcome, so a stale id does not sink the ones around it. ' + FILE_PATH_CAVEAT + ' Scope todo:write.',
    inputSchema: {
      type: 'object',
      properties: {
        ops: {
          type:        'array',
          description: 'The changes, applied in order. Up to 100 per call.',
          items: {
            type: 'object',
            properties: {
              op: {
                type:        'string',
                enum:        ['edit', 'complete', 'move', 'remove', 'attach', 'detach'],
                description: 'edit = rewrite text/description/colour/step/due date/status/priority, or turn it into a note. complete = tick or un-tick (a note cannot be ticked). move = send to another list. remove = archive it (dropped: true marks it « not planned »), or delete it with permanent: true. attach = attach a file or folder by absolute path. detach = take an attachment off by its path.',
              },
              task: { type: 'string', description: 'The task id, exactly as mnemosyne_todo_list printed it in brackets, or its number (#42).' },
              status: { type: ['string', 'null'], enum: ['doing', 'waiting', 'someday', null], description: 'edit: where its work stands. null puts it back to « to do ».' },
              priority: { type: ['string', 'null'], enum: ['high', 'low', null], description: 'edit: high or low. null is normal.' },
              kind: { type: 'string', enum: ['note', 'task'], description: 'edit: "note" turns a task into context (not ticked, counted nowhere); "task" turns it back.' },
              path: { type: 'string', description: 'attach / detach: the ABSOLUTE path of the file or folder. Nothing is read: only the path is stored.' },
              label: { type: 'string', description: 'attach: a name to show instead of the file name.' },
              dropped: { type: 'boolean', description: 'remove: archive it as « not planned » rather than as tidied away.', default: false },
              text: { type: 'string', description: 'edit: the new text. Omit to leave it alone; it can never be emptied.' },
              description: { type: ['string', 'null'], description: 'edit: new notes. null clears them; omitting leaves them alone.' },
              group: { type: ['string', 'null'], description: 'edit: the STEP heading this task sits under. null removes it.' },
              dueAt: { type: ['number', 'null'], description: 'edit: due date as epoch milliseconds. null clears it.' },
              color: { type: ['string', 'null'], description: 'edit: hex colour, or null to clear.' },
              done: { type: 'boolean', description: 'complete: true ticks it, false re-opens it. Ticking records the human\'s streak; un-ticking never takes it back.' },
              list: { type: 'string', description: 'move: the destination list, by displayed name or key.' },
              permanent: {
                type:        'boolean',
                description: 'remove: true DELETES the task outright, and it is not in the archive afterwards. Default false = archived, recoverable. Only pass true when the human asked to delete rather than to tidy away.',
                default:     false,
              },
            },
            required: ['op', 'task'],
          },
        },
      },
      required: ['ops'],
    },
  },
  {
    name:        'mnemosyne_todo_categories',
    description: 'Manage the lists of the user\'s To-do backlog: create one, rename or recolour one, remove an empty one. It is separate from mnemosyne_todo_update because these change the shape of a workspace rather than the work in it. Two refusals are worth knowing before you call. A list that still holds tasks is never removed, and you are told how many are in the way: move them first, since the app will not pick a destination on someone\'s behalf. The three original lists can be renamed, never removed, because their contents are what make the file readable. ' + FILE_PATH_CAVEAT + ' Scope todo:write.',
    inputSchema: {
      type: 'object',
      properties: {
        ops: {
          type:        'array',
          description: 'The changes, applied in order - so you can create a list and rename another in one call.',
          items: {
            type: 'object',
            properties: {
              op: {
                type:        'string',
                enum:        ['list.create', 'list.edit', 'list.remove'],
                description: 'list.create = a new empty list. list.edit = rename and/or recolour. list.remove = delete an EMPTY, non-original list.',
              },
              name: { type: 'string', description: 'list.create: the name. list.edit: the new name; passing an empty string on one of the three ORIGINAL lists gives it back its localised default name.' },
              color: { type: 'string', description: 'Hex colour (#rrggbb). Optional; the host picks the next swatch for a new list.' },
              list: { type: 'string', description: 'list.edit / list.remove: which list, by displayed name or key.' },
            },
            required: ['op'],
          },
        },
      },
      required: ['ops'],
    },
  },
  // The review door (doc 196): ask the human about a video, wait for THAT answer.
  {
    name:        'mnemosyne_review_open',
    description: 'Ask the human to review a video or image you produced. It shows in the review panel of Mnemosyne OS and, when the human paired the review bot, on their phone (Telegram) with Approve / Change / Reject buttons. Returns the review id: pass it to mnemosyne_review_wait. The file must be an absolute path inside ~/.mnemosyne/generations, ~/.mnemosyne/voiceovers or ~/.mnemosyne/outbox (copy a render there first); anything else is refused with OUTSIDE_SEND_FOLDERS. For a retake of a review, pass its id as parentId: the panel shows the versions side by side. ' + APP_RUNNING_CAVEAT + ' Scope review:ask.',
    inputSchema: {
      type: 'object',
      properties: {
        path:     { type: 'string', description: 'Absolute path of the video or image (.mp4 .mov .webm .png .jpg .webp .gif).' },
        title:    { type: 'string', description: 'Short title the human sees, e.g. "Alberto birthday v2" (max 120 characters).' },
        question: { type: 'string', description: 'Optional: what you want them to look at (max 600 characters).' },
        parentId: { type: 'string', description: 'Optional: the review this one is a retake of.' },
        fps:      { type: 'number', description: 'Optional: the video frame rate (e.g. 30, from the render settings). The panel steps frame by frame at this rate and the notes of the human come back with exact frame numbers. Without it the panel assumes 30 and the human can change it.' },
        project:  { type: 'string', description: 'Optional: the film project id this render belongs to (the Films window of Mnemosyne OS, e.g. "stop-aux-gadgets"; `avatar-film status <film>` prints it). The review then shows on the board of that film. A retake (parentId) keeps the project of its parent.' },
        film:     { type: 'string', description: 'Optional but recommended: a key for the film this video is one version of, lowercase letters, digits and dashes (e.g. "vectorisation-768d"). Give the SAME key to every language and every shape (16:9, Short) of one film: the review window shows them as one film with a tab per video. A retake keeps the key of its parent.' },
        lang:     { type: 'string', description: 'Optional but recommended: the language the video speaks, two letters ("fr", "en", "es"). Without it the window guesses from the file name. A retake keeps the language of its parent.' },
        format:   { type: 'string', enum: ['landscape', 'portrait', 'square'], description: 'Optional: the picture\'s shape (landscape = 16:9, portrait = 9:16 Short, square = 1:1).' },
        thumbnailOf: { type: 'string', description: 'Optional: when this file is a THUMBNAIL picture (png, jpg, webp) you made for a video, the review id of that video. It then shows as a proposed thumbnail of that video, never as a video of its own. The human asks for one from the review window.' },
        transcript: { type: 'string', description: 'Optional but recommended for a video that speaks: absolute path of its subtitles or script in the home folder (.srt, .vtt or .txt, at most 1 MB), in the video\'s language. The review window proposes the public title, the description and thumbnail ideas from these words; without it the human has to transcribe the video with Whisper first. A retake does not keep the transcript of its parent: pass it again.' },
      },
      required: ['path', 'title'],
    },
  },
  {
    name:        'mnemosyne_review_wait',
    description: 'Wait for the human\'s answers to ONE review (from mnemosyne_review_open), from the app or from their phone. Returns every answer given after `after`, oldest first: verdict approve / changes / reject, or null for a plain comment (the human can send frame notes alone, without a verdict), plus the text (a voice note arrives transcribed) and the second of the video it points at when they gave one. From the app an answer can carry frame notes: exact frame numbers (counted at the fps shown), each with what to fix there. Pass `after` (the createdAt of the review, or the `after` the last result told you) so an answer given before you started waiting is not missed. ONE CALL WAITS AT MOST ~45 s, so it never outlives your client\'s own tool timeout. When it returns STILL WAITING, nothing was decided: call it again with the same id and the same after, in a loop, for as long as you mean to listen. The human sees in the panel whether an agent is listening. ' + APP_RUNNING_CAVEAT + ' Scope review:ask.',
    inputSchema: {
      type: 'object',
      properties: {
        id:              { type: 'string', description: 'The review id.' },
        after:           { type: 'number', description: 'Epoch ms: only answers strictly after this count. Default: now.' },
        timeout_seconds: { type: 'number', description: 'How long this one call waits, default and max 45 (raised only by MNEMO_REVIEW_WAIT_MAX_S for a client known to wait longer). To listen longer, call again on STILL WAITING.' },
      },
      required: ['id'],
    },
  },
  {
    name:        'mnemosyne_review_get',
    description: 'Read one review as it stands: its state (waiting / approved / changes / rejected), every answer so far, and its publishing state. Does not wait. ' + APP_RUNNING_CAVEAT + ' Scope review:ask.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The review id.' } },
      required: ['id'],
    },
  },
  {
    name:        'mnemosyne_agenda_list',
    description: 'Read the user\'s calendar back: the appointments in a time window, each with the id you need to change or remove it. Call this before mnemosyne_agenda_update and mnemosyne_agenda_remove, which both name appointments by id. The calendar has no archive and a removal cannot be undone. A repeating event appears once, with its cadence and the date of its next occurrence. Times in the answer are the user\'s machine local time. ' + FILE_PATH_CAVEAT + ' Scope agenda:read.',
    inputSchema: {
      type: 'object',
      properties: {
        from: {
          type:        'string',
          description: 'ISO 8601 date-time (or epoch ms). Only appointments with an occurrence at or after this. Omitted = now.',
        },
        to: {
          type:        'string',
          description: 'ISO 8601 date-time (or epoch ms). Only appointments with an occurrence at or before this. Omitted = no upper bound, which for a repeating event means it always counts.',
        },
        include_past: {
          type:        'boolean',
          description: 'Include appointments with no occurrence left. Default false. Those ones come back with no "next" date rather than with their original start dressed up as a future one.',
          default:     false,
        },
        limit: { type: 'number', description: 'Maximum appointments returned (default and ceiling: 200).' },
      },
    },
  },
  {
    name:        'mnemosyne_agenda_update',
    description: 'Change an appointment already in the user\'s calendar: move it, rename it, add or drop a reminder, start or stop it repeating. It names appointments by the id from mnemosyne_agenda_list, so call that first. A field you leave out is left alone, and passing null clears it. A start or end time that cannot be read refuses the change rather than leaving the old one quietly in place. A cadence outside daily, weekly, monthly and yearly is refused rather than turned into a one-off. ' + FILE_PATH_CAVEAT + ' Scope agenda:write.',
    inputSchema: {
      type: 'object',
      properties: {
        changes: {
          type:        'array',
          description: 'One entry per appointment. Up to 50 per call.',
          items: {
            type: 'object',
            properties: {
              event_id: { type: 'string', description: 'The appointment id, exactly as mnemosyne_agenda_list printed it in brackets.' },
              title: { type: 'string', description: 'New title. Cannot be emptied.' },
              start: { type: 'string', description: 'New start, ISO 8601. No timezone offset = the HUMAN\'S OWN machine local time, never UTC.' },
              end: { type: ['string', 'null'], description: 'New end, ISO 8601. null makes it a point in time rather than a block.' },
              all_day: { type: 'boolean', description: 'Day marker with no specific time.' },
              location: { type: ['string', 'null'], description: 'null clears it.' },
              description: { type: ['string', 'null'], description: 'null clears it.' },
              recurrence: {
                type:        ['string', 'null'],
                description: 'daily / weekly / monthly / yearly, or null to STOP repeating (which also drops the series end date, since it would describe a series that no longer exists).',
              },
              alarm_minutes_before: {
                type:        ['number', 'null'],
                description: 'Minutes before the start a reminder rings; null removes the reminder. Changing only this keeps the existing ring sound and volume.',
              },
            },
            required: ['event_id'],
          },
        },
      },
      required: ['changes'],
    },
  },
  {
    name:        'mnemosyne_agenda_remove',
    description: 'Remove appointments from the user\'s calendar. Read them with mnemosyne_agenda_list first and pass the ids. This tool matches by id only, because "remove my meetings on Thursday" is how an agent removes the wrong Thursday. There is no archive: unlike a To-do task, a removed appointment is gone, so the answer names each one it removed by title and start time for the user to check. A repeating appointment is removed as a whole series, since the calendar cannot cancel a single occurrence. ' + FILE_PATH_CAVEAT + ' Scope agenda:write.',
    inputSchema: {
      type: 'object',
      properties: {
        event_ids: {
          type:        'array',
          items:       { type: 'string' },
          description: 'The appointment ids to remove, exactly as mnemosyne_agenda_list printed them in brackets. Up to 50.',
        },
      },
      required: ['event_ids'],
    },
  },
  {
    name:        'mnemosyne_agenda_add',
    description: 'Put appointments or deadlines into the user\'s calendar, the Agenda widget on their canvas. Use it when a conversation names a date and time to remember: a meeting, a deadline, "add this to my calendar". The app routes the write through the widget\'s own store, so what you file is what the user sees. ' + FILE_PATH_CAVEAT + ' To read the calendar back, change or remove an appointment, see mnemosyne_agenda_list, mnemosyne_agenda_update and mnemosyne_agenda_remove.',
    inputSchema: {
      type: 'object',
      properties: {
        events: {
          type:        'array',
          description: 'One or more appointments to add.',
          items: {
            type: 'object',
            properties: {
              title: {
                type:        'string',
                description: 'What the appointment is, e.g. "Dentist" or "Ship the report".',
              },
              start: {
                type:        'string',
                description: 'ISO 8601 date-time, e.g. "2026-09-10T14:00:00". No timezone offset = read as the HUMAN\'S OWN machine local time, never UTC. Do not add a "Z" unless you mean UTC.',
              },
              end: {
                type:        'string',
                description: 'ISO 8601 date-time the appointment ends. Optional; omit for a point-in-time reminder or deadline rather than a block of time.',
              },
              all_day: {
                type:        'boolean',
                description: 'True for a day marker with no specific time (a deadline\'s date, a holiday). Default false.',
              },
              location: { type: 'string', description: 'Optional.' },
              description: { type: 'string', description: 'Optional notes.' },
              recurrence: {
                type:        'string',
                enum:        ['daily', 'weekly', 'monthly', 'yearly'],
                description: 'Omit for a one-off appointment. A recurring event keeps its day-of-month/weekday from "start".',
              },
              alarm_minutes_before: {
                type:        'number',
                description: 'Minutes before "start" a reminder rings in the app. Omit for no reminder. 0 = at the time; 1440 = a day before.',
              },
            },
            required: ['title', 'start'],
          },
        },
      },
      required: ['events'],
    },
  },
  {
    name:        'mnemosyne_telegram_send',
    description:
      'Send one local file (video, photo, audio, pdf) to the user\'s Telegram home chat — the same Hermes bot channel they already configured. '
      + 'Use it when a render or export finished on disk and the user is not at the machine: pass the absolute path, optionally a short caption. '
      + 'The recipient is NEVER chosen by you: only TELEGRAM_HOME_CHANNEL from the assistant .env. '
      + 'Caps: 48 MB, allow-listed types (mp4/mov/webm/mkv, jpg/png/webp/gif, wav/mp3/ogg, pdf). '
      + APP_RUNNING_CAVEAT
      + ' Refusals: NO_TELEGRAM (bot or home chat missing), TOO_LARGE, BAD_TYPE, NOT_A_FILE, BAD_REQUEST.',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type:        'string',
          description: 'Absolute path of the file on this machine (e.g. a finished MP4). Relative paths are refused.',
        },
        caption: {
          type:        'string',
          description: 'Optional caption shown under the media (max 1024 characters).',
        },
      },
      required: ['path'],
    },
  },
  // ── The diagnostic port (doc 284 lot 5): what the app sent over the network ──
  {
    name:        'mnemosyne_egress_journal',
    description: 'Read the journal Mnemosyne OS keeps of every request it sent off this machine, over a time window: time, method, host, path without query values, sizes, status, the SHA-256 of the body and the declared reason. Never a body, a header or a key. Use it when the user wants to check what the app sends, and compare it with a capture taken outside the app: the journal is the statement of the app itself, not a proof. The port is closed until the user opens it in Settings › Governance › Diagnostic port; you cannot open it. ' + APP_RUNNING_CAVEAT,
    inputSchema: {
      type: 'object',
      properties: {
        minutes: { type: 'number', description: 'How far back to read, in minutes (default 60, max 10080, a week).', default: 60 },
        host:    { type: 'string', description: 'Only requests to this host.' },
        limit:   { type: 'number', description: 'Most recent lines at most (default 200, max 1000).', default: 200 },
      },
    },
  },
  {
    name:        'mnemosyne_egress_expected',
    description: 'List the destinations Mnemosyne OS declares it may contact: for each reason, its hosts, what triggers it, what data leaves, and where the user turns it off. Compare a capture or the journal against it. The port is closed until the user opens it in Settings › Governance › Diagnostic port; you cannot open it. ' + APP_RUNNING_CAVEAT,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name:        'mnemosyne_egress_unexpected',
    description: 'Summarize, over a time window, the hosts in the network journal of the app that no declared reason explains, and the founder-only calls that should not happen on the machine of the user. Each host comes with its count, methods, bytes, paths and callers. An undeclared host may be an address the user configured (their mail or model server): ask them before calling it a leak. The port is closed until the user opens it in Settings › Governance › Diagnostic port; you cannot open it. ' + APP_RUNNING_CAVEAT,
    inputSchema: {
      type: 'object',
      properties: {
        minutes: { type: 'number', description: 'How far back to read, in minutes (default 60, max 10080).', default: 60 },
      },
    },
  },
];

// ── Voice tools — present only when MNEMO_VOICE=1 (see VOICE_ENABLED) ─────────

/** Tools whose thrown host errors get the voice guidance instead of a raw code. */
const VOICE_TOOL_NAMES = new Set([
  'mnemosyne_voice_list', 'mnemosyne_voice_speak', 'mnemosyne_voice_status',
  'mnemosyne_voice_scene', 'mnemosyne_voice_scene_status',
]);

const VOICE_TOOLS = [
  {
    name:        'mnemosyne_voice_list',
    description: 'List what can speak on this machine: the local TTS engines, installed or not, the reference voices available for cloning, and where rendered files are written. Call it before mnemosyne_voice_speak. It tells you which engine to ask for and which clone names exist, and it warns when a reference clip is too short or not mono to clone well. A clone name that does not exist is refused rather than substituted. Requires the Mnemosyne OS app to be running: the voice engines are Python sidecars inside it, and the headless daemon cannot speak.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name:        'mnemosyne_voice_speak',
    description: 'Render a written script to a WAV file with a local voice, including the user\'s own cloned voice. It is made for voice-overs: TikTok, YouTube, podcast, narration. The audio is written to disk and the path comes back, ready to drop on a video timeline. It runs offline on the local engines and sends nothing to a cloud service.\n\nThis is a job rather than an instant call. Synthesis runs at roughly real time, so a 3-minute script takes 3 to 4 minutes. The tool waits a while and returns a job id if the render is still going. Poll it with mnemosyne_voice_status. Long scripts are split at sentence boundaries and re-assembled into one file, with nothing truncated.\n\nThe voice belongs to a person. Only produce audio the user asked for, tell them the file path and what was said, and never use a cloned voice to make someone appear to say something they did not. A clone name that does not exist is refused: report the error instead of retrying with another voice.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type:        'string',
          description: 'The script to speak, as it should be read aloud. Write it for the EAR: expand abbreviations, spell out numbers and symbols, and use punctuation for pacing, because a piece with no grammatical end makes an autoregressive engine ramble. Markdown, bullets and emoji are read literally: strip them first.',
        },
        clone: {
          type:        'string',
          description: 'Reference voice name from mnemosyne_voice_list ("default" is the sample the user recorded in the app). Omit for the default. A name that does not exist is refused. Do NOT guess one.',
        },
        engine: {
          type:        'string',
          description: 'Local engine: "qwen3" and "chatterbox" clone a voice, "zonos" adds an emotion vector, "piper" is fast with fixed voices and CANNOT clone. "xtts" was retired from the app and is refused. Omit to let the host pick the best installed one.',
        },
        language: {
          type:        'string',
          description: 'Short code for the cloning engines ("fr", "en", "es"…), or a Piper voice id (e.g. "fr_FR-siwis-medium") when engine is "piper". Default: "fr".',
        },
        title: {
          type:        'string',
          description: 'Short label used to name the output file, so a human recognises it a week later, for example "Episode 12, opening narration".',
        },
        speed: {
          type:        'number',
          description: 'Pacing multiplier, 1 = natural. On Chatterbox this is the engine\'s own delivery control, so faster also reads as more animated.',
        },
        wait_seconds: {
          type:        'number',
          description: 'How long to wait for the render before returning a job id to poll (default: 60, max: 240). Raise it for a short script you expect to finish quickly.',
          default:     60,
        },
      },
      required: ['text'],
    },
  },
  {
    name:        'mnemosyne_voice_status',
    description: 'Check a voice render started by mnemosyne_voice_speak: how many segments are done, the time left, and, once it is finished, the path of the WAV file. Call it with no job id to list every render of this session. A render can also be stopped here. It halts at the next segment boundary and leaves no file.',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: {
          type:        'string',
          description: 'The job id returned by mnemosyne_voice_speak. Omit to list every render.',
        },
        cancel: {
          type:        'boolean',
          description: 'Stop this render instead of reporting on it.',
          default:     false,
        },
      },
    },
  },
  {
    name:        'mnemosyne_voice_scene',
    description: 'Render a scene with several characters, each in its own local voice: a dialogue, a sketch, a radio drama. Write the script with one tag per line, the way Fish Audio Drama 3 reads it: "<|speaker:0|> Bonjour. <|speaker:1|> Salut !" (speakers 0 to 15). Give `cast`, which maps every speaker number to a clone name from mnemosyne_voice_list. A speaker with no voice is refused, never given the default. The host writes one WAV per line, scene.json and the assembled scene.wav, and returns the paths.\n\nStage directions such as [laughs] or [sighs] are REMOVED and reported, never spoken: no local engine plays them. Tell the user which ones were dropped.\n\nTo say ONE line again, call this tool with `scene_id` and `line` (1-based), plus `text` to change its words. The other lines are not re-rendered. Same voice as before; the same tone is not guaranteed.\n\nThis is a job like mnemosyne_voice_speak: it waits up to wait_seconds, then returns a scene id to poll with mnemosyne_voice_scene_status. Never start a scene over.',
    inputSchema: {
      type: 'object',
      properties: {
        script: {
          type:        'string',
          description: 'The scene, every line opening with <|speaker:N|>. Written for the EAR, like mnemosyne_voice_speak. Required to start a scene; omit for a retake.',
        },
        cast: {
          type:        'object',
          description: 'Speaker number → clone name, e.g. {"0": "default", "1": "narrateur"}. Every speaker of the script needs one. Ask the user who plays whom; do NOT guess.',
          additionalProperties: { type: 'string' },
        },
        engine: {
          type:        'string',
          description: 'A cloning engine: "qwen3", "chatterbox" or "zonos". Omit to let the host pick. "piper" is refused (it cannot clone).',
        },
        language: {
          type:        'string',
          description: 'Short language code ("fr", "en", "es"…). Default: "fr".',
        },
        title: {
          type:        'string',
          description: 'Short label for the scene folder, so a human recognises it later.',
        },
        scene_id: {
          type:        'string',
          description: 'Retake: the scene id of a finished scene.',
        },
        line: {
          type:        'number',
          description: 'Retake: the 1-based number of the line to say again.',
        },
        text: {
          type:        'string',
          description: 'Retake: new words for that line. Omit to say the same words again.',
        },
        wait_seconds: {
          type:        'number',
          description: 'How long to wait before returning a scene id to poll (default: 60, max: 240).',
          default:     60,
        },
      },
    },
  },
  {
    name:        'mnemosyne_voice_scene_status',
    description: 'Check a scene started by mnemosyne_voice_scene: lines done and, once finished, the folder, every line file and scene.wav. Call it with no scene id to list the scenes of this session. A scene can also be stopped here, at the next line boundary, and then no scene.wav is written.',
    inputSchema: {
      type: 'object',
      properties: {
        scene_id: {
          type:        'string',
          description: 'The scene id returned by mnemosyne_voice_scene. Omit to list every scene.',
        },
        cancel: {
          type:        'boolean',
          description: 'Stop this scene instead of reporting on it.',
          default:     false,
        },
      },
    },
  },
];

// ── Erasure tool — present only when MNEMO_FORGET=1 (see FORGET_ENABLED) ─────

const FORGET_TOOLS = [
  {
    name:        'mnemosyne_memory_forget',
    description: 'Permanently erase one memory from a vault, by id. This cannot be undone: there is no trash and no copy kept, and the memory is gone from every future retrieval. Call it only when the user asked for that specific thing to be erased in this conversation. Never to tidy up, and never to correct yourself, since memory is meant to accumulate and writing a new memory is the right fix. Never on a MAXIMUM-protection vault unless they named it. Get the id from mnemosyne_memory_query, which returns one per result. Ids are not stable across vaults, so pass the vault the id came from. This tool is present only when the user set MNEMO_FORGET=1, and the app also refuses it without the FORGET intent, so its absence means erasure was not granted.',
    inputSchema: {
      type:       'object',
      properties: {
        chronicle_id: {
          type:        'string',
          description: 'The id of the chronicle to erase, exactly as mnemosyne_memory_query returned it.',
        },
        vault: {
          type:        'string',
          description: 'Vault token the chronicle lives in (as shown by mnemosyne_vault_list). Defaults to the configured default vault.',
        },
      },
      required: ['chronicle_id'],
    },
  },
];

// ── Tool annotations ─────────────────────────────────────────────────────────────────

// Declared in annotations.ts, which stays importable: this module runs a
// server the moment it is imported, so the table could not be tested here.
const ANNOTATED_TOOLS = annotated(TOOLS);
const ANNOTATED_VOICE  = annotated(VOICE_TOOLS);
const ANNOTATED_FORGET = annotated(FORGET_TOOLS);

// ── MCP Server ─────────────────────────────────────────────────────────────────

class MnemoMcpServer {
  private server: Server;
  private client: MnemoWsClient | null = null;

  constructor() {
    this.server = new Server(
      { name: 'mnemosyne-os', version: PKG_VERSION },
      {
        capabilities: { tools: {} },
        // Agent-facing covenant: MCP clients surface `instructions` on connect,
        // so every agent learns what Mnemosyne is + the governance rules it must
        // honor BEFORE touching any vault. Re-readable via `mnemosyne_about`.
        instructions: renderCovenant({ defaultVault: DEFAULT_VAULT, declaredVaults: DECLARED_VAULTS, voice: VOICE_ENABLED, agentsRoots: sessionsRoots() }),
      }
    );

    this._registerHandlers();
  }

  // ── Connect to Mnemosyne OS ──────────────────────────────────────────────────

  private async _connect(tool?: string): Promise<MnemoWsClient> {
    if (this.client?.isConnected) return this.client;

    // First attempt — connect to a backend already listening on 7799
    // (the Infinity app, or a daemon a previous agent spawned).
    try {
      return await this._tryConnect();
    } catch (first) {
      // 🚨 A backend that ANSWERED and refused is not a backend that is absent.
      // The registration reaching `sdk.register` and coming back CONSENT_DENIED
      // (the human pressed Deny, or revoked this app in Settings) used to land
      // here indistinguishable from ECONNREFUSED — so the MCP spawned the
      // headless daemon, which prompts nobody, and that daemon then held 7799
      // for the session: the human's refusal undone, and the app next to it
      // unable to bind its own port. Say what the backend said and stop.
      if (first instanceof BackendRefusedError) {
        throw new McpError(
          ErrorCode.InternalError,
          `Mnemosyne OS answered on ws://127.0.0.1:7799 and refused this connection: ${first.message}`
        );
      }
      // Nothing answered. Said out loud rather than swallowed: the reason the
      // socket would not open is the first thing anyone debugging this needs,
      // and it used to be dropped by a bare `catch {}`.
      console.error(
        `[mnemosyne-mcp] no backend on 7799: ${first instanceof Error ? first.message : String(first)}`
      );
      // 🚨 An app-only tool (To-do, calendar, cockpit) gets "start the app" and
      // NOTHING is spawned: the daemon does not know those methods, so it would
      // answer UNKNOWN_METHOD and then hold 7799 for the rest of this session
      // (this socket stays open, its idle exit never fires) — and the app,
      // started afterwards, could not bind its own port (2026-09-06).
      if (needsRunningApp(tool)) {
        throw new McpError(ErrorCode.InternalError, `${APP_NOT_RUNNING_MESSAGE} ${installHint()}`);
      }
      // No backend yet. Unless disabled, boot the headless daemon once and retry.
      if (process.env['MNEMO_AUTOLAUNCH'] === '0') {
        throw new McpError(
          ErrorCode.InternalError,
          `Nothing is listening on ws://127.0.0.1:7799, and auto-launch is off. ${installHint()}`
        );
      }
    }

    // The headless daemon is only present in a full monorepo checkout — it is
    // NOT in the published npm tarball (it imports the private core-engine). For
    // an external `npx @mnemosyne_os/mcp` user, spawning a non-existent daemon
    // and then polling for 60s just delays the inevitable. Fail fast with a clear
    // action instead.
    if (!this._spawnDaemon()) {
      throw new McpError(
        ErrorCode.InternalError,
        `Nothing is listening on ws://127.0.0.1:7799. ${installHint()}`
      );
    }

    // Poll for the daemon to come up — embedding model load can take a while.
    const deadline = Date.now() + 60_000;
    let lastErr: unknown;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1_000));
      try {
        return await this._tryConnect();
      } catch (e) {
        // Something is serving the port now and it said no. Polling for another
        // minute cannot change an answer; report it instead of timing out on a
        // backend that is up.
        if (e instanceof BackendRefusedError) {
          throw new McpError(
            ErrorCode.InternalError,
            `A Mnemosyne backend is listening on ws://127.0.0.1:7799 but refused this connection: ${e.message}`
          );
        }
        lastErr = e;
      }
    }

    throw new McpError(
      ErrorCode.InternalError,
      `Mnemosyne backend did not come up within 60s. Last error: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
    );
  }

  private async _tryConnect(): Promise<MnemoWsClient> {
    const client = new MnemoWsClient(MCP_MANIFEST as any, 7799, 10_000);
    await client.connect();
    client.on('disconnected', () => { this.client = null; });
    this.client = client;
    return client;
  }

  /**
   * Spawns the headless daemon (dist/daemon.js) detached so it outlives this
   * MCP process and can be shared by other agents. Idempotent in practice:
   * if a daemon is already bound to 7799, the new one fails to bind and exits,
   * leaving the original serving.
   */
  private _spawnDaemon(): boolean {
    const here       = dirname(fileURLToPath(import.meta.url));
    const daemonPath = join(here, 'daemon.js');
    // Only present in a monorepo checkout — never in the published tarball.
    if (!existsSync(daemonPath)) {
      console.error('[mnemosyne-mcp] No backend on 7799 and no bundled daemon. Start the Mnemosyne OS app.');
      return false;
    }
    console.error(`[mnemosyne-mcp] No backend on 7799, launching headless daemon: ${daemonPath}`);
    const child = spawn(process.execPath, [daemonPath], {
      detached: true,
      stdio:    'ignore',
      env:      process.env,
    });
    child.unref();
    return true;
  }

  // ── Tool handlers ────────────────────────────────────────────────────────────

  private _registerHandlers(): void {

    // List tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        ...ANNOTATED_TOOLS,
        ...(VOICE_ENABLED ? ANNOTATED_VOICE : []),
        ...(FORGET_ENABLED ? ANNOTATED_FORGET : []),
      ],
    }));

    // Call tool
    this.server.setRequestHandler(CallToolRequestSchema, async (req) => {
      const { name, arguments: args = {} } = req.params;

      // Counted here rather than per branch: this is the one place every call
      // passes, including the two that answer without a backend connect.
      // Deliberately not awaited — the count is an observation of the work, not
      // part of it, and a disk write has no business adding latency to an
      // agent's question. Safe as a floating promise because `recordCall`
      // resolves on every path and never rejects.
      void recordCall(name);

      // Agent awareness reads transcript FILES on disk. Answered BEFORE the
      // connect on purpose: the whole value of "is another session live on my
      // branch" is that it costs nothing and works with the app closed. A
      // backend hop here would make the cheapest question the slowest one.
      // The macOS update quits and replaces the very app the actions server
      // runs from: answered here, never through a backend (doc 228).
      if (MAC_UPDATE_TOOLS.has(name)) {
        return {
          content: [{ type: 'text', text: await handleMacUpdateTool(name, args as Record<string, unknown>) }],
        };
      }

      if (AGENT_TOOLS.has(name)) {
        return {
          content: [{
            type: 'text',
            text: await handleAgentTool(name, args as Record<string, unknown>),
          }],
        };
      }

      // mnemosyne_about is pure local text: answer it WITHOUT a backend connect,
      // so an agent can read the covenant even before the OS app is running.
      if (name === 'mnemosyne_about') {
        return {
          content: [{
            type: 'text',
            text: renderCovenant({ defaultVault: DEFAULT_VAULT, declaredVaults: DECLARED_VAULTS, voice: VOICE_ENABLED, agentsRoots: sessionsRoots() }),
          }],
        };
      }

      try {
        const client = await this._connect(name);
        return await this._dispatch(client, name, args as Record<string, unknown>);
      } catch (err) {
        if (err instanceof McpError) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        // The host THROWS on a denied scope, a missing intent and an unlicensed
        // feature — the same convention every other SDK handler follows. Left as
        // a transport error, those reach the agent as "Mnemosyne OS error:
        // SCOPE_DENIED", which says what happened and nothing about what to do,
        // and the guidance written for exactly these codes would never be seen.
        if (VOICE_TOOL_NAMES.has(name)) {
          return { content: [{ type: 'text', text: voiceError(msg) }] };
        }
        // A fresh install answers VAULT_NOT_READY until its wizard is done (doc 155).
        throw new McpError(ErrorCode.InternalError, `Mnemosyne OS error: ${msg}${setupHint(msg)}`);
      }
    });
  }

  private async _dispatch(
    client: MnemoWsClient,
    tool:   string,
    args:   Record<string, unknown>
  ): Promise<{ content: Array<{ type: string; text: string }> }> {

    const text = (s: string) => ({ content: [{ type: 'text', text: s }] });

    switch (tool) {

      // ── mnemosyne_memory_query ──────────────────────────────────────────────────────
      case 'mnemosyne_memory_query': {
        const query           = String(args['query'] ?? '');
        const limit           = Number(args['limit'] ?? 10);
        const target          = await targetVault(client, args['vault']);
        if ('refusal' in target) return text(target.refusal);
        const vault           = target.vault;
        const maxContentChars = Math.max(80, Number(args['max_content_chars'] ?? 600));
        const spineTypeFilter = Array.isArray(args['spine_type_filter'])
          ? (args['spine_type_filter'] as unknown[]).map(String).filter(Boolean)
          : undefined;

        // MnemoWsClient.query() sends `semantic:true` by default — opts into
        // the [SDK-SEMANTIC] branch in pulse-router for SOURCE_CODE-weighted
        // ranking (ARCHITECTURE/GIT/API boosted, tie-break by raw cosine).
        const result = await client.query(query, { limit, vault, semantic: true, spineTypeFilter });

        // A failed search, a fallback to recent memories and a real empty
        // match are three different answers (queryRefusal, format.ts).
        const filterHint = spineTypeFilter?.length ? ` (filter: ${spineTypeFilter.join(',')})` : '';
        const refusal = queryRefusal(result, vault, filterHint);
        if (refusal !== null) return text(refusal);

        // A words-only vault's own verdict on its rows (absent elsewhere).
        const coverage = readCoverage(result);
        const formatted = result.chronicles.map((c, i) => formatQueryRow(c, i, { maxContentChars, notAdmitted: coverage?.notAdmitted[i] === true }))
          .join('\n\n---\n\n');

        const filterLine = spineTypeFilter?.length
          ? `\nFilter: spineType ∈ {${spineTypeFilter.join(', ')}}` : '';
        const coverageLine = coverage ? `\n${coverage.summary}` : '';
        // [EMBED-STALL] Ranked by their words alone: say it above the rows.
        const stall = embedStallNote(result);
        const stallLine = stall ? `\n⚠️ ${stall}` : '';
        return text(`# Mnemosyne Query: "${query}"\n\n${result.chronicles.length} result(s) · snippet=${maxContentChars}c${filterLine}${coverageLine}${stallLine}\n${LOCAL_TIME_NOTE}\n\n${formatted}`);
      }

      // ── mnemosyne_memory_ask ────────────────────────────────────────────────────────
      case 'mnemosyne_memory_ask': {
        const question = String(args['question'] ?? '');
        const target   = await targetVault(client, args['vault']);
        if ('refusal' in target) return text(target.refusal);
        const vault    = target.vault;
        if (!question.trim()) return text('Ask what? Provide a `question`.');

        const result = await client.ask(question, { vault });
        if (!result.success) {
          return text(`Mnemosyne could not answer: ${result.error ?? 'unknown error'}`);
        }
        if (!result.answer.trim()) {
          return text(`Mnemosyne has no answer grounded in vault:${vault} for this. Try mnemosyne_memory_query for raw chronicles, or rephrase.`);
        }

        const sources = (result.sources ?? []).slice(0, 6).map((c, i) => {
          const raw     = unwrapContent(c.content ?? '');
          const snippet = raw.length > 200 ? raw.slice(0, 200).trimEnd() + '…' : raw;
          const stale   = freshnessLine(c.freshness);
          return `- [${i + 1}] ${c.spineType} · ${c.id}${snippet ? `: ${snippet}` : ''}${stale ? `
  ${stale}` : ''}`;
        }).join('\n');

        const sourcesBlock = sources
          ? `\n\n---\n**Sources (${result.sources.length}), verify before trusting:**\n${sources}`
          : '\n\n_(no sources returned; treat with caution.)_';

        return text(`# Mnemosyne, "${question}" (vault:${vault})\n\n${result.answer}${sourcesBlock}`);
      }

      // ── mnemosyne_dream_bridges ──────────────────────────────────────────────
      case 'mnemosyne_dream_bridges': {
        const limit       = Number(args['limit'] ?? 50);
        const minDbs      = args['min_dbs']      !== undefined ? Number(args['min_dbs'])       : undefined;
        const sessionId   = args['session_id']   !== undefined ? String(args['session_id'])    : undefined;
        const chronicleId = args['chronicle_id'] !== undefined ? Number(args['chronicle_id'])  : undefined;
        const includeUnresolved = args['include_unresolved'] === true;

        const result = await client.dreamBridges({ limit, minDbs, sessionId, chronicleId, includeUnresolved });
        if (!result.success) {
          return text(`Could not read dream bridges: ${result.error ?? 'unknown error'}`);
        }
        return text(formatDreamBridges(result));
      }

      // ── mnemosyne_spine_assignments ──────────────────────────────────────────
      case 'mnemosyne_spine_assignments': {
        // Absent stays absent — the host picks its own default here, and forcing
        // ours would silently narrow a deliberately unscoped listing. Except on
        // a grant without DEV, where that host default can only be refused.
        let vault: string | undefined = vaultForHostDefault(GRANT);
        if (args['vault'] !== undefined) {
          const target = await targetVault(client, args['vault']);
          if ('refusal' in target) return text(target.refusal);
          vault = target.vault;
        }
        const spineType       = args['spine_type'] !== undefined ? String(args['spine_type']) : undefined;
        const limit           = Number(args['limit'] ?? 25);
        const offset          = Number(args['offset'] ?? 0);
        const includeTaxonomy = args['include_taxonomy'] === true;

        const result = await client.spineAssignments({ vault, spineType, limit, offset, includeTaxonomy });
        if (!result.success) {
          return text(`Could not read spine assignments: ${result.error ?? 'unknown error'}`);
        }

        const counts = (result.counts ?? [])
          .map((c) => `- **${c.spineType}**: ${c.count}`)
          .join('\n') || '_(empty vault)_';

        const rows = (result.assignments ?? [])
          .map((a) => `- [${a.chronicleId}] **${a.spineType}** · ${a.createdAt}${a.excerpt ? `: ${a.excerpt}` : ''}`)
          .join('\n') || '_(no assignments on this page)_';

        const taxonomyBlock = result.taxonomy
          ? '\n\n## Taxonomy (natures → sub-spines)\n' + result.taxonomy
              .map((n) => `- **${n.id}** (${n.label})${n.children?.length ? `: ${n.children.map((c) => c.id).join(', ')}` : ''}`)
              .join('\n')
          : '';

        const filterLine = spineType ? ` · filter: ${spineType}` : '';
        const embedLine  = typeof result.unvectorized === 'number' && result.unvectorized > 0
          ? `\n⚠️ ${result.unvectorized} chronicle(s) have NO embedding yet, invisible to semantic retrieval until vectorized.`
          : '';
        const pageLine   = `page ${offset}–${offset + (result.assignments?.length ?? 0)} of ${result.total}`;
        return text(`# Spine assignments, vault:${result.vault}\n\n${pageLine}${filterLine}${embedLine}\n\n## Per-spine counts (whole vault)\n${counts}\n\n## Assignments (newest first)\n${rows}${taxonomyBlock}`);
      }

      // ── mnemosyne_about ──────────────────────────────────────────────────────
      case 'mnemosyne_about': {
        // Pure, local, no backend call — the covenant is self-contained so an
        // agent can read the rules even when the OS backend is unreachable.
        return text(renderCovenant({ defaultVault: DEFAULT_VAULT, declaredVaults: DECLARED_VAULTS, voice: VOICE_ENABLED, agentsRoots: sessionsRoots() }));
      }

      // ── mnemosyne_vault_list ─────────────────────────────────────────────────────
      case 'mnemosyne_vault_list': {
        const result = await client.vaultsList();
        if (!result.success) {
          return text(`Could not list vaults: ${result.error ?? 'unknown error'}`);
        }
        return text(renderVaultList(result.vaults ?? [], DECLARED_VAULTS));
      }

      // ── mnemosyne_memory_ingest ─────────────────────────────────────────────────────
      case 'mnemosyne_memory_ingest': {
        const content   = String(args['content'] ?? '');
        const spineType = String(args['spine_type'] ?? 'NOTE') as 'NOTE';
        // Ingest is PERMANENT: an unresolvable target must stop here, never be
        // quietly retargeted at the default vault.
        const target    = await targetVault(client, args['vault'], 'write');
        if ('refusal' in target) return text(target.refusal);
        const vault     = target.vault as 'DEV';

        const result = await client.ingest({ content, spineType, vault });

        if (!result.success) {
          return text(`Ingest failed: ${result.error ?? 'unknown error'}`);
        }
        return text(`Chronicle ingested successfully.\nID: ${result.chronicleId ?? 'n/a'}\nType: ${spineType} → vault:${vault}`);
      }

      // ── mnemosyne_memory_forget ──────────────────────────────────────────────
      case 'mnemosyne_memory_forget': {
        // The tool is absent from tools/list when the gate is down, but absent
        // from a list is not the same as refused when called: a client that
        // remembers the name from an earlier session would otherwise reach the
        // host and be turned away there, with a scope error that reads like a
        // bug rather than a decision.
        if (!FORGET_ENABLED) {
          return text('Erasure is not enabled for this MCP. It needs MNEMO_FORGET=1 in the MCP config, and the host grants the FORGET intent on top of it. Nothing was deleted.');
        }
        const chronicleId = String(args['chronicle_id'] ?? '').trim();
        if (!chronicleId) {
          return text('Refused: chronicle_id is required. Get it from mnemosyne_memory_query — erasing by anything other than an id would mean guessing which chronicle the human meant.');
        }
        // Same resolution as ingest, and for a stronger reason: an unresolvable
        // target must never fall back to the default vault when the operation
        // is a permanent delete.
        const target = await targetVault(client, args['vault'], 'write');
        if ('refusal' in target) return text(target.refusal);
        const vault  = target.vault as 'DEV';

        const result = await client.forget({ chronicleId, vault });

        if (!result.success) {
          return text(`Erasure failed: ${result.error ?? 'unknown error'}\nNothing was deleted from vault:${vault}.`);
        }
        return text(`Chronicle erased permanently.\nID: ${result.deletedId ?? chronicleId} → vault:${vault}\nThis cannot be undone.`);
      }

      // ── mnemosyne_todo_add ───────────────────────────────────────────────────
      case 'mnemosyne_todo_add': {
        return text(await handleTodoAdd(client, MCP_MANIFEST.id as string, args));
      }

      // ── mnemosyne_cockpit_update ─────────────────────────────────────────────
      case 'mnemosyne_cockpit_update': {
        return text(await handleCockpitUpdate(client, MCP_MANIFEST.id as string, args));
      }

      // ── mnemosyne_pheme_watch / mnemosyne_pheme_radar (doc 75 §14) ──────────
      case 'mnemosyne_pheme_watch': {
        return text(await handlePhemeWatch(client, MCP_MANIFEST.id as string, args));
      }
      case 'mnemosyne_pheme_radar': {
        return text(await handlePhemeRadar(client, MCP_MANIFEST.id as string, args));
      }

      // ── the diagnostic port (doc 284 lot 5) ──────────────────────────────────
      case 'mnemosyne_egress_journal': {
        return text(await handleEgressJournal(client, MCP_MANIFEST.id as string, args));
      }
      case 'mnemosyne_egress_expected': {
        return text(await handleEgressExpected(client, MCP_MANIFEST.id as string));
      }
      case 'mnemosyne_egress_unexpected': {
        return text(await handleEgressUnexpected(client, MCP_MANIFEST.id as string, args));
      }

      // ── mnemosyne_agenda_add ─────────────────────────────────────────────────
      case 'mnemosyne_agenda_add': {
        return text(await handleAgendaAdd(client, MCP_MANIFEST.id as string, args));
      }

      // ── reading and changing what is already there ───────────────────────────
      // Each read hands back the ids its sibling write needs. That pairing is
      // the whole safety property: a change names an id, never a title.
      case 'mnemosyne_todo_list': {
        return text(await handleTodoList(client, MCP_MANIFEST.id as string, args));
      }
      case 'mnemosyne_todo_update':
      case 'mnemosyne_todo_categories': {
        return text(await handleTodoApply(client, MCP_MANIFEST.id as string, args));
      }
      case 'mnemosyne_review_open':
      case 'mnemosyne_review_wait':
      case 'mnemosyne_review_get': {
        return text(await handleReviewTool(client, MCP_MANIFEST.id as string, tool, args, { listenCommand: reviewListenCommand(), treeOf: workingTreeOf }));
      }
      case 'mnemosyne_agenda_list': {
        return text(await handleAgendaList(client, MCP_MANIFEST.id as string, args));
      }
      case 'mnemosyne_agenda_update': {
        return text(await handleAgendaUpdate(client, MCP_MANIFEST.id as string, args));
      }
      case 'mnemosyne_agenda_remove': {
        return text(await handleAgendaRemove(client, MCP_MANIFEST.id as string, args));
      }

      // ── mnemosyne_resonance_list ─────────────────────────────────────────────────
      case 'mnemosyne_resonance_list': {
        // Pull candidates, then identify resonances STRUCTURALLY (see format.ts):
        // either spineType === 'RESONANCE', or a position chronicle whose body
        // STARTS with the "[RESUME_SESSION] [RESONANCE:<id>]" marker. The old
        // loose `content.includes('[RESONANCE:')` matched the MCP's own source
        // code and dumped a ~189KB blob — fixed here.
        const result     = await client.query('RESONANCE resume session position phase', { limit: 30, vault: DEFAULT_VAULT });
        // A failed search or a fallback to recent memories is not "no resonance yet".
        const failure    = searchFailure(result, DEFAULT_VAULT);
        if (failure !== null) return text(failure);
        const resonances = selectResonances(result.chronicles);

        if (resonances.length === 0) {
          return text('No resonances found yet.\nCreate one via the Agent Cockpit, or call mnemosyne_position_update to record where you left off.');
        }

        const now   = Date.now();
        const lines = resonances.map(c => resonanceLine(toResonanceView(c, now))).join('\n');

        return text(`# Active Resonances (${resonances.length})\n\n${lines}\n\n> Use \`mnemosyne_position_get\` with a resonance ID to see its full position.`);
      }

      // ── mnemosyne_position_get ───────────────────────────────────────────────
      case 'mnemosyne_position_get': {
        const resonanceId = String(args['resonance_id'] ?? '');
        const result = await client.query(`RESUME_SESSION RESONANCE ${resonanceId} position phase`, {
          limit: 5, vault: DEFAULT_VAULT,
        });

        const failure = searchFailure(result, DEFAULT_VAULT);
        if (failure !== null) return text(failure);
        // The nearest row of the search is any document; only this id's marker is its position.
        const latest = findPosition(result.chronicles, resonanceId);
        if (latest === null) {
          return text(`No position found for resonance "${resonanceId}".\nTip: Use mnemosyne_position_update to save your current position.`);
        }
        const content = latest.content ?? '';
        const savedAt = parseStoredTime(latest.timestamp);
        return text([
          `# Position: ${resonanceId}`,
          ...(savedAt !== null ? [`**Last saved:** ${localStamp(savedAt)}`, LOCAL_TIME_NOTE] : []),
          `**Type:** ${latest.spineType}`,
          '',
          '## Content',
          content,
        ].join('\n'));
      }

      // ── mnemosyne_position_update ────────────────────────────────────────────
      case 'mnemosyne_position_update': {
        const resonanceId = String(args['resonance_id'] ?? '');
        const position    = String(args['position'] ?? '');
        const phase       = String(args['phase'] ?? '');

        const content = [
          `[RESUME_SESSION] [RESONANCE:${resonanceId}]`,
          `${phase} — ${new Date().toISOString()}`,
          '',
          position,
        ].join('\n');

        const result = await client.ingest({ content, spineType: 'DECISION', vault: DEFAULT_VAULT });

        if (!result.success) {
          return text(`Failed to update position: ${result.error}`);
        }
        return text(`Position updated for "${resonanceId}".\nPhase: ${phase}\n\n${position}`);
      }

      // ── mnemosyne_git_log ────────────────────────────────────────────────────
      case 'mnemosyne_git_log': {
        const limit = Number(args['limit'] ?? 20);
        const since = String(args['since'] ?? '30 days ago');

        // Call the real sdk.git.log RPC exposed by the OS (repo path is hardcoded
        // server-side for Zero-Trust). Requires monorepo:read scope + GIT_LOG intent.
        const result = await client.gitLog({ limit, since });

        if (!result.success || result.commits.length === 0) {
          return text(`No git commits found (since ${since}).\nNote: git log requires the monorepo:read scope and the OS to have a configured repo path.`);
        }

        const lines = result.commits.map((c) => {
          const date = c.ts ? new Date(c.ts).toLocaleDateString() : '';
          return `- \`${c.hash}\` ${c.message}  _(${c.author}${date ? `, ${date}` : ''})_`;
        }).join('\n');

        return text(`# Git Log (${result.commits.length} commits, since ${since})\n\n${lines}`);
      }

      // ── Voice rendering ───────────────────────────────────────────────────────

      case 'mnemosyne_telegram_send': {
        const filePath = String(args['path'] ?? '').trim();
        if (!filePath) return text('Nothing to send: `path` is empty. Pass an absolute path to a local file.');
        const caption = args['caption'] !== undefined ? String(args['caption']) : undefined;
        try {
          const r = await client.telegramSendHomeFile({ path: filePath, caption });
          return text(
            `Sent to your Telegram home chat as **${r.method}**: \`${r.filename}\` (${r.bytes} bytes).`
          );
        } catch (err) {
          const code = err instanceof Error ? err.message : String(err);
          if (code === 'NO_TELEGRAM') {
            return text('Telegram home is not ready: set the Hermes bot token and TELEGRAM_HOME_CHANNEL in the assistant, then retry.');
          }
          if (code === 'TOO_LARGE') {
            return text('File is over 48 MB (Telegram bot upload limit). Compress or split it, then retry.');
          }
          if (code === 'BAD_TYPE') {
            return text('File type not allowed. Use mp4/mov/webm/mkv, jpg/png/webp/gif, wav/mp3/ogg, or pdf.');
          }
          if (code === 'NOT_A_FILE' || code === 'BAD_REQUEST') {
            return text(`Cannot send that path (${code}): need an absolute path to an existing file.`);
          }
          return text(`Telegram send refused: ${code}`);
        }
      }

      case 'mnemosyne_voice_list': {
        const r = await client.voiceEngines();
        if (!r.success) return text(voiceError(r.error));

        const engines = (r.engines ?? []).map((e) =>
          `- **${e.id}**: ${e.installed ? 'installed' : 'NOT installed'}${e.clones ? ', can clone a voice' : ', fixed voices only (cannot clone)'}`
        ).join('\n');

        // A missing default sample is stated, not omitted: "no voice recorded"
        // and "a voice is there" must not render the same way.
        const clones = (r.clones ?? []).length
          ? (r.clones ?? []).map((c) => {
              const len = c.seconds === null ? 'length unreadable' : `${c.seconds}s reference`;
              const warn = c.warning ? `, ⚠ ${c.warning}` : '';
              return `- **${c.name}**${c.isDefault ? ' _(the sample recorded in the app)_' : ''}: ${len}${warn}`;
            }).join('\n')
          : '_No reference voice on this machine. The user records one in the app: Settings → Voice. You cannot create one._';

        const piper = (r.piperVoices ?? []).length ? `\n\n**Piper voices installed:** ${(r.piperVoices ?? []).join(', ')}` : '';
        return text(
          `# Voices available\n\n## Engines\n${engines}\n\n## Reference voices (for cloning)\n${clones}${piper}\n\n`
          + `Rendered files are written to \`${r.outputDir ?? '(unknown)'}\`. Max ${r.maxScriptChars ?? 20000} characters per render. `
          + `split a longer script into scenes.\n\n`
          + `⚠ A clone name not in the list above is REFUSED, never substituted. Do not guess one.`
        );
      }

      case 'mnemosyne_voice_speak': {
        const script = String(args['text'] ?? '');
        if (!script.trim()) return text('Nothing to speak: `text` is empty.');
        const waitSeconds = Math.min(240, Math.max(0, Number(args['wait_seconds'] ?? 60)));

        const started = await client.voiceSpeak({
          text:     script,
          clone:    args['clone']    !== undefined ? String(args['clone'])    : undefined,
          engine:   args['engine']   !== undefined ? String(args['engine'])   : undefined,
          language: args['language'] !== undefined ? String(args['language']) : undefined,
          title:    args['title']    !== undefined ? String(args['title'])    : undefined,
          speed:    args['speed']    !== undefined ? Number(args['speed'])    : undefined,
        });
        if (!started.success || !started.job) return text(voiceError(started.error));

        // Wait, but never silently: whichever way this returns, the agent is
        // told what state the render is actually in and what to do next.
        const job = await waitForRender(client, started.job, waitSeconds);
        return text(renderReport(job, waitSeconds));
      }

      case 'mnemosyne_voice_status': {
        const jobId = args['job_id'] !== undefined ? String(args['job_id']) : '';
        if (args['cancel'] === true) {
          if (!jobId) return text('Give a `job_id` to cancel.');
          const r = await client.voiceCancel(jobId);
          if (!r.success) return text(voiceError(r.error));
          return text(r.stopped
            ? `Render \`${jobId}\` will stop at the next segment boundary (up to ~2s). No file will be written.`
            : `Render \`${jobId}\` was not running, nothing to stop.`);
        }
        const r = await client.voiceStatus(jobId || undefined);
        if (!r.success) return text(voiceError(r.error));
        if (r.job) return text(renderReport(r.job, 0));
        const jobs = r.jobs ?? [];
        if (!jobs.length) return text('No voice render in this session.');
        return text(`# Voice renders (${jobs.length})\n\n` + jobs.map((j) =>
          `- \`${j.id}\`: **${j.state}** · ${j.segmentsDone}/${j.segments} segments · ${j.path ?? 'no file'}`
        ).join('\n'));
      }

      case 'mnemosyne_voice_scene': {
        const waitSeconds = Math.min(240, Math.max(0, Number(args['wait_seconds'] ?? 60)));
        const sceneId = args['scene_id'] !== undefined ? String(args['scene_id']) : '';
        if (sceneId) {
          // A retake: one line said again, the rest of the scene untouched.
          const line = Number(args['line']);
          if (!Number.isInteger(line) || line < 1) return text('A retake needs `line`, the 1-based number of the line to say again.');
          const r = await client.voiceSceneRetake(sceneId, line, args['text'] !== undefined ? String(args['text']) : undefined);
          if (!r.success || !r.scene) return text(voiceError(r.error));
          return text(sceneReport(await waitForScene(client, r.scene, waitSeconds), waitSeconds));
        }
        const script = String(args['script'] ?? '');
        if (!script.trim()) return text('Nothing to speak: `script` is empty. To retake a line, give `scene_id` and `line`.');
        const cast = args['cast'];
        if (!cast || typeof cast !== 'object' || Array.isArray(cast)) {
          return text(voiceError('MISSING_CAST: give `cast`, e.g. {"0": "default", "1": "narrateur"}'));
        }
        const started = await client.voiceSceneStart({
          script,
          cast:     cast as Record<string, string>,
          engine:   args['engine']   !== undefined ? String(args['engine'])   : undefined,
          language: args['language'] !== undefined ? String(args['language']) : undefined,
          title:    args['title']    !== undefined ? String(args['title'])    : undefined,
        });
        if (!started.success || !started.scene) return text(voiceError(started.error));
        return text(sceneReport(await waitForScene(client, started.scene, waitSeconds), waitSeconds));
      }

      case 'mnemosyne_voice_scene_status': {
        const sceneId = args['scene_id'] !== undefined ? String(args['scene_id']) : '';
        if (args['cancel'] === true) {
          if (!sceneId) return text('Give a `scene_id` to cancel.');
          const r = await client.voiceSceneCancel(sceneId);
          if (!r.success) return text(voiceError(r.error));
          return text(r.stopped
            ? `Scene \`${sceneId}\` will stop at the next line boundary. No scene.wav will be written.`
            : `Scene \`${sceneId}\` was not running, nothing to stop.`);
        }
        const r = await client.voiceSceneStatus(sceneId || undefined);
        if (!r.success) return text(voiceError(r.error));
        if (r.scene) return text(sceneReport(r.scene, 0));
        const scenes = r.scenes ?? [];
        if (!scenes.length) return text('No voice scene in this session.');
        return text(`# Voice scenes (${scenes.length})\n\n` + scenes.map((s) =>
          `- \`${s.id}\`: **${s.state}** · ${s.linesDone}/${s.lines.length} lines · ${s.path ?? 'no scene.wav'}`
        ).join('\n'));
      }

      default:
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${tool}`);
    }
  }

  // ── Start ────────────────────────────────────────────────────────────────────

  async run(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    // stderr only — stdout is reserved for MCP JSON-RPC
    console.error('[mnemosyne-mcp] Server started on stdio, waiting for Mnemosyne OS connection...');
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────

const mcpServer = new MnemoMcpServer();
mcpServer.run().catch((err) => {
  console.error('[mnemosyne-mcp] Fatal error:', err);
  process.exit(1);
});
