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
import { BackendRefusedError, MnemoWsClient } from './ws-client.js';
import { voiceError } from './format.js';
import { renderCovenant } from './covenant.js';
import { recordCall } from './usage.js';
import { vaultGrant, DEMO_READ_SCOPE } from './vault-target.js';
import { AGENT_TOOLS, handleAgentTool, sessionsRoots } from './agents.js';
import { MAC_UPDATE_TOOLS, handleMacUpdateTool } from './mac-update.js';
import { annotated } from './annotations.js';
import { installHint, setupHint } from './install-hint.js';
import { needsRunningApp, APP_NOT_RUNNING_MESSAGE } from './app-only-tools.js';
import { buildMemoryTools, FORGET_TOOLS } from './tools-memory-schema.js';
import { APP_TOOLS, VOICE_TOOL_NAMES, VOICE_TOOLS } from './tools-apps-schema.js';
import { dispatchTool } from './dispatch.js';
import { spawn }         from 'node:child_process';
import { existsSync }    from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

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
// A list, once set, is the whole grant (vaultGrant in vault-target.ts). With
// no list, DEV / PERSONAL / SOCIAL stay declared as before: the host still
// routes them specially (`BUILTIN_VAULT_IDS` in pulse-router.ts), and an
// install that relies on them must stay reachable. They are NOT guaranteed to
// exist, so they stay ACCEPTABLE and are never ADVERTISED.

const GRANT = vaultGrant({
  MNEMO_DEFAULT_VAULT: process.env['MNEMO_DEFAULT_VAULT'],
  MNEMO_VAULTS:        process.env['MNEMO_VAULTS'],
});

const DEFAULT_VAULT   = GRANT.defaultVault;
const DECLARED_VAULTS = GRANT.declared;

/**
 * Voice rendering — OFF unless the host's MCP config asks for it:
 *
 *   "env": { "MNEMO_VOICE": "1" }
 *
 * Opt-in so the OS never asks to authorize voice cloning for someone who only
 * installed this to search their notes, and the extra tools stay out of the
 * context window until requested.
 */
const VOICE_ENABLED = process.env['MNEMO_VOICE'] === '1';

/**
 * Erasure — OFF unless the human asks for it by name (`MNEMO_FORGET=1`).
 * Every other memory tool here is additive; deletion requires both this env
 * var and the host's FORGET intent.
 */
const FORGET_ENABLED = process.env['MNEMO_FORGET'] === '1';

// ── App Manifest for MCP server ────────────────────────────────────────────────

const MCP_MANIFEST = {
  // THE ID IS THE GRANT KEY, never a display string. The host stores the
  // approved scopes against it (`sdk-ws-server`'s registry, persisted), so
  // renaming it would present this server to every existing install as an app
  // nobody has ever authorised. It stays `mnemosyne-mcp` whatever the name says.
  id:              'mnemosyne-mcp',
  // THE "OS" IS LOAD-BEARING. This is a user-facing identity: it is what the
  // consent dialog asks about and what the arrival card prints when this server
  // writes to the human's calendar or backlog ("by Mnemosyne OS MCP").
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
    // [v1.7] The human's To-do backlog.
    'todo:write',
    // [v1.9] Reading the backlog is its own scope.
    'todo:read',
    // [v1.8] The human's calendar.
    'agenda:write',
    // [v1.9] Same split for the calendar.
    'agenda:read',
    // [v1.8] The agent's own status card on the human's canvas (doc 110 §9).
    'cockpit:write',
    // [v1.10] Pheme, the human's reputation radar (doc 75 §14).
    'pheme:profile',
    'pheme:read',
    // The diagnostic port (doc 284 lot 5): the app's network egress journal.
    'egress:read',
    // Ask the human about a video and wait for their answer (doc 196).
    'review:ask',
    // Push one local file to Hermes' Telegram home channel (Bot API).
    'telegram:homeSend',
    // [v1.6] Voice rendering (sensitive scope on the host).
    ...(VOICE_ENABLED ? ['voice:speak'] : []),
  ],
  vaults:          DECLARED_VAULTS,
  intents:         [
    'QUERY', 'INGEST', 'GIT_LOG', 'LIST_AGENTS', 'LIST_VAULTS', 'BRIDGE_READ', 'TODO_WRITE', 'TODO_READ', 'AGENDA_WRITE', 'AGENDA_READ', 'COCKPIT_WRITE',
    'PHEME_PROFILE', 'PHEME_READ', 'EGRESS_READ', 'TELEGRAM_HOME_SEND', 'REVIEW_ASK',
    ...(VOICE_ENABLED ? ['VOICE_SPEAK'] : []),
    // [v1.11] Erasure. Declared only when the human armed MNEMO_FORGET.
    ...(FORGET_ENABLED ? ['FORGET'] : []),
  ],
} as any;

// ── Tool decks & annotations ──────────────────────────────────────────────────

const TOOLS = [
  ...buildMemoryTools(DEFAULT_VAULT, DECLARED_VAULTS),
  ...APP_TOOLS,
];

// Declared in annotations.ts, which stays importable: this module runs a
// server the moment it is imported, so the table could not be tested here.
const ANNOTATED_TOOLS  = annotated(TOOLS);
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
      // A backend that ANSWERED and refused is not a backend that is absent.
      // Say what the backend said and stop instead of spawning the headless daemon.
      if (first instanceof BackendRefusedError) {
        throw new McpError(
          ErrorCode.InternalError,
          `Mnemosyne OS answered on ws://127.0.0.1:7799 and refused this connection: ${first.message}`
        );
      }
      console.error(
        `[mnemosyne-mcp] no backend on 7799: ${first instanceof Error ? first.message : String(first)}`
      );
      // An app-only tool gets "start the app" and NOTHING is spawned.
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

    // The headless daemon is only present in a full monorepo checkout — never
    // in the published npm tarball. Fail fast with a clear action instead.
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
      // passes, including the local ones that answer without a backend connect.
      void recordCall(name);

      // The macOS update quits and replaces the very app the actions server
      // runs from: answered here, never through a backend (doc 228).
      if (MAC_UPDATE_TOOLS.has(name)) {
        return {
          content: [{ type: 'text', text: await handleMacUpdateTool(name, args as Record<string, unknown>) }],
        };
      }

      // Agent awareness reads transcript FILES on disk with no backend hop.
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
        return await dispatchTool(client, name, args as Record<string, unknown>, {
          appId:         MCP_MANIFEST.id as string,
          grant:         GRANT,
          voiceEnabled:  VOICE_ENABLED,
          forgetEnabled: FORGET_ENABLED,
        });
      } catch (err) {
        if (err instanceof McpError) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        if (VOICE_TOOL_NAMES.has(name)) {
          return { content: [{ type: 'text', text: voiceError(msg) }] };
        }
        // A fresh install answers VAULT_NOT_READY until its wizard is done (doc 155).
        throw new McpError(ErrorCode.InternalError, `Mnemosyne OS error: ${msg}${setupHint(msg)}`);
      }
    });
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
