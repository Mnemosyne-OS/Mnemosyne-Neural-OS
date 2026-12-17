// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AGENT_TARGETS, agentPromptParts, codexCommand, codexToml, mcpJson, mcpLiveFrom, MCP_APP_ID } from './agentConnect';

describe('agentConnect', () => {
  it('the JSON block is the one the MCP README documents', () => {
    const parsed = JSON.parse(mcpJson());
    expect(parsed.mcpServers.mnemosyne).toEqual({
      command: 'npx',
      args: ['-y', '@mnemosyne_os/mcp'],
      env: { MNEMO_DEFAULT_VAULT: 'DEV', MNEMO_VAULTS: 'DEV,PERSONAL,SOCIAL' },
    });
  });

  it('Codex gets TOML with an env sub-table, and a command that puts the server after --', () => {
    expect(codexToml()).toContain('[mcp_servers.mnemosyne]');
    expect(codexToml()).toContain('[mcp_servers.mnemosyne.env]');
    expect(codexToml()).toContain('args = ["-y", "@mnemosyne_os/mcp"]');
    expect(codexCommand()).toMatch(/^codex mcp add mnemosyne (--env \S+ )+-- npx -y @mnemosyne_os\/mcp$/);
  });

  it('every agent has at least one snippet and a CSS-variable colour', () => {
    expect(AGENT_TARGETS.map(a => a.id)).toEqual(['claude-code', 'codex', 'antigravity', 'cursor']);
    for (const a of AGENT_TARGETS) {
      expect(a.snippets.length).toBeGreaterThan(0);
      expect(a.accent).toMatch(/^var\(--/);
    }
  });

  it('the agent prompt names a FILE, never the shell command', () => {
    const codex = AGENT_TARGETS.find(a => a.id === 'codex');
    expect(codex).toBeDefined();
    if (!codex) return;
    expect(agentPromptParts(codex)).toEqual({ file: '~/.codex/config.toml', config: codexToml() });
    for (const a of AGENT_TARGETS) expect(agentPromptParts(a).config).not.toMatch(/^codex mcp add/);
  });

  describe('the briefing, in every locale', () => {
    const root = resolve(__dirname, '../../../../../../../..');
    const src = readFileSync(resolve(root, 'packages/mnemosyne-mcp/src/index.ts'), 'utf8');
    const declared = new Set([...src.matchAll(/name:\s*'(mnemosyne_[a-z_]+)'/g)].map(m => m[1]));
    const locales = resolve(__dirname, '../../../i18n/locales');
    const bodies = ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'].map(l => {
      const j = JSON.parse(readFileSync(resolve(locales, `${l}.json`), 'utf8')) as { hub: { devSpace: { prompt: { body: string; projects: string } } } };
      return [l, j.hub.devSpace.prompt.body, j.hub.devSpace.prompt.projects] as const;
    });
    // The two briefings, each checked on its own: « start » and « large dev history ».
    const briefs = (k: 1 | 2) => bodies.map(b => [b[0], b[k]] as const);

    it('🚨 names only tools that @mnemosyne_os/mcp declares (a renamed tool breaks this)', () => {
      expect(declared.size).toBeGreaterThan(20);
      for (const [l, body] of [...briefs(1), ...briefs(2)]) {
        // Package names (@mnemosyne_os/…) are not tools; « _list » shorthands are not matched.
        const named = [...body.matchAll(/(?<!@)mnemosyne_[a-z_]+[a-z]/g)].map(m => m[0]);
        expect(named.length, l).toBeGreaterThan(5);
        for (const n of named) expect(declared, `${l}: ${n}`).toContain(n);
      }
    });

    it('🚨 the product is always « Mnemosyne OS », never « Mnemosyne » alone, in every Dev string', () => {
      for (const l of ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh']) {
        const j = JSON.parse(readFileSync(resolve(locales, `${l}.json`), 'utf8')) as { hub: { devSpace: unknown } };
        const bare = JSON.stringify(j.hub.devSpace).match(/\bMnemosyne\b(?! OS)[^"]{0,30}/g);
        expect(bare, l).toBeNull();
      }
    });

    // Pasted into the wrong agent (Claude Code's brief in Cursor), the agent
    // wrote Claude Code's file and asked to restart Claude Code. The first
    // line names the agent it is for, so another agent stops before editing.
    it('🚨 both briefings open on the agent they are written for, in every locale', () => {
      for (const k of [1, 2] as const) {
        for (const [l, body] of briefs(k)) {
          const first = body.split('\n')[0]!;
          expect(first, `${l} brief ${k}`).toContain('{{agent}}');
          expect(first, `${l} brief ${k}`).not.toContain('{{file}}');
        }
      }
    });

    it('every locale names the same tools as English in both briefings, and keeps its placeholders', () => {
      const tools = (b: string) => [...new Set(b.match(/(?<!@)mnemosyne_[a-z_]+[a-z]/g))].sort();
      for (const k of [1, 2] as const) {
        const en = tools(bodies[0]![k]);
        for (const [l, body] of briefs(k)) {
          expect(tools(body), `${l} brief ${k}`).toEqual(en);
          for (const ph of ['{{file}}', '{{config}}', '{{agent}}']) expect(body, `${l} ${ph}`).toContain(ph);
        }
      }
      // The large-history briefing names the app's buttons through placeholders, never by hand.
      // Counted, not merely present: a placeholder used twice in English and once
      // in a translation is a button the translation names by hand.
      const count = (b: string, ph: string) => b.split(ph).length - 1;
      const enProjects = bodies[0]![2];
      for (const k of [1, 2] as const) for (const [l, body] of briefs(k)) {
        const en = bodies[0]![k];
        for (const ph of ['{{agent}}', '{{file}}', '{{config}}', '{{newVault}}', '{{watched}}', '{{lexical}}', '{{overlap}}', '{{governance}}', '{{attention}}', '{{intelligence}}', '{{embedding}}']) {
          expect(count(body, ph), `${l} ${ph}`).toBe(count(en, ph));
        }
      }
      for (const ph of ['{{newVault}}', '{{watched}}', '{{lexical}}', '{{overlap}}', '{{governance}}', '{{attention}}', '{{intelligence}}', '{{embedding}}']) expect(enProjects).toContain(ph);
      // Both briefings send the person to the embedding engine.
      for (const ph of ['{{intelligence}}', '{{embedding}}']) expect(bodies[0]![1]).toContain(ph);
    });
  });

  describe('mcpLiveFrom', () => {
    it('🎭 an unreadable list is an error, never « no agent yet »', () => {
      expect(mcpLiveFrom(undefined).kind).toBe('error');
      expect(mcpLiveFrom({}).kind).toBe('error');
    });
    it('a list without the MCP row means it was never seen here', () => {
      expect(mcpLiveFrom([{ id: 'other', connections: 3 }])).toEqual({ kind: 'unseen' });
    });
    it('reads the count of the MCP row', () => {
      expect(mcpLiveFrom([{ id: MCP_APP_ID, connections: 2 }])).toEqual({ kind: 'seen', connections: 2 });
      expect(mcpLiveFrom([{ id: MCP_APP_ID, connections: 0 }])).toEqual({ kind: 'seen', connections: 0 });
    });
    it('🎭 an unreadable count is not zero', () => {
      expect(mcpLiveFrom([{ id: MCP_APP_ID }]).kind).toBe('error');
      expect(mcpLiveFrom([{ id: MCP_APP_ID, connections: Number.NaN }]).kind).toBe('error');
    });
  });
});
