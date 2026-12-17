// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agentConnect — how each coding agent plugs into Mnemosyne's memory through
 * `@mnemosyne_os/mcp`, as data. Pure module (no React): the Dev section of the
 * Hub renders it, and a test pins the formats.
 *
 * Sources: the MCP README (Claude Code, Cursor), the Codex CLI docs
 * (`[mcp_servers.<name>]` in `~/.codex/config.toml`, `codex mcp add … -- cmd`),
 * and `apps/muse/src/handoff.ts` MCP_TARGETS for Antigravity (path confirmed
 * by Tony on Windows; the docs disagree on it, so the in-app route comes first).
 *
 * 🚨 Nothing here says an agent IS connected: the host only measures that SOME
 * MCP client is open on the SDK door, never which one.
 *
 * @module widgets/mnemohub/agentConnect
 */

/** The agents the Dev section knows how to plug in. */
export type AgentId = 'claude-code' | 'codex' | 'antigravity' | 'cursor';

/** One block to copy: a file to paste into, or a command to run. */
export interface AgentSnippet {
  /** `file`: paste into the file named by `where`; `command`: run in a terminal. */
  kind: 'file' | 'command';
  /** The file the snippet goes into, or the shell the command runs in. */
  where: string;
  text: string;
}

/** One agent as the Dev section shows it: name, colour, blocks, next step. */
export interface AgentTarget {
  id: AgentId;
  name: string;
  icon: string;
  /** A CSS colour token, never a raw colour (rule 12). */
  accent: string;
  /** i18n key of the step that follows the paste. */
  afterKey: string;
  snippets: AgentSnippet[];
}

/** The package and the vaults the README recommends as a first setup. */
export const MCP_PACKAGE = '@mnemosyne_os/mcp';
export const DEFAULT_VAULT = 'DEV';
export const DEFAULT_VAULTS = 'DEV,PERSONAL,SOCIAL';

/** The app id the MCP server registers on the SDK door (packages/mnemosyne-mcp/src/index.ts). */
export const MCP_APP_ID = 'mnemosyne-mcp';

/** The `mcpServers` JSON shared by Claude Code, Cursor and Antigravity. */
export function mcpJson(): string {
  return JSON.stringify({
    mcpServers: {
      mnemosyne: {
        command: 'npx',
        args: ['-y', MCP_PACKAGE],
        env: { MNEMO_DEFAULT_VAULT: DEFAULT_VAULT, MNEMO_VAULTS: DEFAULT_VAULTS },
      },
    },
  }, null, 2);
}

/** Codex reads TOML: one table per server, env as a sub-table. */
export function codexToml(): string {
  return [
    '[mcp_servers.mnemosyne]',
    'command = "npx"',
    `args = ["-y", "${MCP_PACKAGE}"]`,
    '',
    '[mcp_servers.mnemosyne.env]',
    `MNEMO_DEFAULT_VAULT = "${DEFAULT_VAULT}"`,
    `MNEMO_VAULTS = "${DEFAULT_VAULTS}"`,
  ].join('\n');
}

/** `codex mcp add` writes the same table for you. */
export function codexCommand(): string {
  return `codex mcp add mnemosyne --env MNEMO_DEFAULT_VAULT=${DEFAULT_VAULT} --env MNEMO_VAULTS=${DEFAULT_VAULTS} -- npx -y ${MCP_PACKAGE}`;
}

/** The first agent offered, and the fallback for an id that is no longer listed. */
export const DEFAULT_AGENT: AgentTarget = {
  id: 'claude-code', name: 'Claude Code', icon: '✳️', accent: 'var(--hub-orange)',
  afterKey: 'hub.devSpace.after.claudeCode',
  snippets: [{ kind: 'file', where: '.mcp.json', text: mcpJson() }],
};

/** Every agent offered, in display order; the first is DEFAULT_AGENT. */
export const AGENT_TARGETS: readonly AgentTarget[] = [
  DEFAULT_AGENT,
  {
    id: 'codex', name: 'Codex', icon: '◎', accent: 'var(--hub-green)',
    afterKey: 'hub.devSpace.after.codex',
    snippets: [
      { kind: 'command', where: 'terminal', text: codexCommand() },
      { kind: 'file', where: '~/.codex/config.toml', text: codexToml() },
    ],
  },
  {
    id: 'antigravity', name: 'Antigravity', icon: '🪐', accent: 'var(--hub-sky)',
    afterKey: 'hub.devSpace.after.antigravity',
    snippets: [{ kind: 'file', where: '~/.gemini/config/mcp_config.json', text: mcpJson() }],
  },
  {
    id: 'cursor', name: 'Cursor', icon: '▲', accent: 'var(--hub-pink)',
    afterKey: 'hub.devSpace.after.cursor',
    snippets: [{ kind: 'file', where: '.cursor/mcp.json', text: mcpJson() }],
  },
];

/**
 * The file and the block the « let your agent do it » message names: the
 * first FILE snippet, never the shell command (an agent asked to edit a file
 * keeps the other servers; a command it cannot run gets pasted back to you).
 */
export function agentPromptParts(target: AgentTarget): { file: string; config: string } {
  const file = target.snippets.find(s => s.kind === 'file') ?? target.snippets[0];
  return { file: file?.where ?? '', config: file?.text ?? '' };
}

/** What the host measured about the MCP server on the SDK door. */
export type McpLiveState =
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  /** Never registered on this install: no agent has used it yet. */
  | { kind: 'unseen' }
  | { kind: 'seen'; connections: number };

/** Reads the MCP's line out of `sdkApps.list`. An unreadable list is an error, never « unseen ». */
export function mcpLiveFrom(apps: unknown): McpLiveState {
  if (!Array.isArray(apps)) return { kind: 'error', error: 'NO_DATA' };
  const row = apps.find((a): a is { id: string; connections?: unknown } =>
    !!a && typeof a === 'object' && (a as { id?: unknown }).id === MCP_APP_ID);
  if (!row) return { kind: 'unseen' };
  const n = typeof row.connections === 'number' && Number.isFinite(row.connections) ? row.connections : null;
  // 🎭 An unreadable count is not zero.
  if (n === null) return { kind: 'error', error: 'NO_COUNT' };
  return { kind: 'seen', connections: n };
}
