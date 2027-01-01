/**
 * Backend tool dispatch and vault target resolution for the MCP server.
 *
 * Extracted from index.ts so the server entry point stays focused on
 * configuration, connection lifecycle, and stdio transport wiring.
 */

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { MnemoWsClient } from './ws-client.js';
import {
  selectResonances,
  toResonanceView,
  resonanceLine,
  searchFailure,
  findPosition,
  renderQueryAnswer,
  renderAskAnswer,
} from './format.js';
import { localStamp, parseStoredTime, LOCAL_TIME_NOTE } from './local-time.js';
import { renderCovenant } from './covenant.js';
import { renderVaultList } from './vault-list.js';
import { formatDreamBridges } from './dream-bridges-format.js';
import {
  toVaultToken,
  resolveVaultTarget,
  refuseUndeclaredWriteTarget,
  vaultForHostDefault,
  type VaultGrant,
} from './vault-target.js';
import { sessionsRoots } from './agents.js';
import { handleTodoAdd } from './todo-tool.js';
import { handleReviewTool } from './review-tool.js';
import { workingTreeOf } from '@mnemosyne_os/agent-transcripts/node';
import { handleTodoApply, handleTodoList } from './todo-edit-tool.js';
import { handleAgendaList, handleAgendaRemove, handleAgendaUpdate } from './agenda-edit-tool.js';
import { handleCockpitUpdate } from './cockpit-tool.js';
import { handleAgendaAdd } from './agenda-tool.js';
import { handlePhemeRadar, handlePhemeWatch } from './pheme-tool.js';
import { handleEgressExpected, handleEgressJournal, handleEgressUnexpected } from './egress-tool.js';
import { handleVoiceTool } from './voice-dispatch.js';

export interface DispatchContext {
  appId:          string;
  grant:          VaultGrant;
  voiceEnabled:   boolean;
  forgetEnabled:  boolean;
}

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
  grant:  VaultGrant,
  raw:    unknown,
  intent: 'read' | 'write' = 'read',
): Promise<{ vault: string } | { refusal: string }> {
  const requested = raw === undefined || raw === null ? undefined : String(raw);

  if (intent === 'write' && !requested?.trim() && !grant.defaultDeclared) {
    return { refusal: refuseUndeclaredWriteTarget(grant.declared, await measureVaults(client)) };
  }

  // Reads may name a demo vault outside MNEMO_VAULTS (doc 149 §21); writes never.
  const demo = { demoRead: intent === 'read' };
  const r = resolveVaultTarget(requested, grant.declared, grant.defaultVault, undefined, demo);
  if (r.ok) return { vault: r.vault };

  const present = await measureVaults(client);
  const measured = resolveVaultTarget(requested, grant.declared, grant.defaultVault, present, demo);
  return { refusal: measured.ok ? r.error : measured.error };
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

export async function dispatchTool(
  client: MnemoWsClient,
  tool:   string,
  args:   Record<string, unknown>,
  ctx:    DispatchContext,
): Promise<{ content: Array<{ type: string; text: string }> }> {
  const text = (s: string) => ({ content: [{ type: 'text', text: s }] });
  const { appId, grant, voiceEnabled, forgetEnabled } = ctx;
  const defaultVault = grant.defaultVault;
  const declaredVaults = grant.declared;

  switch (tool) {

      // ── mnemosyne_memory_query ──────────────────────────────────────────────────────
      case 'mnemosyne_memory_query': {
        const query           = String(args['query'] ?? '');
        const limit           = Number(args['limit'] ?? 10);
        const target          = await targetVault(client, grant, args['vault']);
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
        return text(renderQueryAnswer(result, { query, vault, maxContentChars, ...(spineTypeFilter ? { spineTypeFilter } : {}) }));
      }

      // ── mnemosyne_memory_ask ────────────────────────────────────────────────────────
      case 'mnemosyne_memory_ask': {
        const question = String(args['question'] ?? '');
        const target   = await targetVault(client, grant, args['vault']);
        if ('refusal' in target) return text(target.refusal);
        const vault    = target.vault;
        if (!question.trim()) return text('Ask what? Provide a `question`.');

        const result = await client.ask(question, { vault });
        if (!result.success) {
          return text(`Mnemosyne could not answer: ${result.error ?? 'unknown error'}`);
        }
        return text(renderAskAnswer(result, question, vault));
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
        let vault: string | undefined = vaultForHostDefault(grant);
        if (args['vault'] !== undefined) {
          const target = await targetVault(client, grant, args['vault']);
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
        return text(renderCovenant({ defaultVault, declaredVaults, voice: voiceEnabled, agentsRoots: sessionsRoots() }));
      }

      // ── mnemosyne_vault_list ─────────────────────────────────────────────────────
      case 'mnemosyne_vault_list': {
        const result = await client.vaultsList();
        if (!result.success) {
          return text(`Could not list vaults: ${result.error ?? 'unknown error'}`);
        }
        return text(renderVaultList(result.vaults ?? [], declaredVaults));
      }

      // ── mnemosyne_memory_ingest ─────────────────────────────────────────────────────
      case 'mnemosyne_memory_ingest': {
        const content   = String(args['content'] ?? '');
        const spineType = String(args['spine_type'] ?? 'NOTE') as 'NOTE';
        // Ingest is PERMANENT: an unresolvable target must stop here, never be
        // quietly retargeted at the default vault.
        const target    = await targetVault(client, grant, args['vault'], 'write');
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
        if (!forgetEnabled) {
          return text('Erasure is not enabled for this MCP. It needs MNEMO_FORGET=1 in the MCP config, and the host grants the FORGET intent on top of it. Nothing was deleted.');
        }
        const chronicleId = String(args['chronicle_id'] ?? '').trim();
        if (!chronicleId) {
          return text('Refused: chronicle_id is required. Get it from mnemosyne_memory_query — erasing by anything other than an id would mean guessing which chronicle the human meant.');
        }
        // Same resolution as ingest, and for a stronger reason: an unresolvable
        // target must never fall back to the default vault when the operation
        // is a permanent delete.
        const target = await targetVault(client, grant, args['vault'], 'write');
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
        return text(await handleTodoAdd(client, appId, args));
      }

      // ── mnemosyne_cockpit_update ─────────────────────────────────────────────
      case 'mnemosyne_cockpit_update': {
        return text(await handleCockpitUpdate(client, appId, args));
      }

      // ── mnemosyne_pheme_watch / mnemosyne_pheme_radar (doc 75 §14) ──────────
      case 'mnemosyne_pheme_watch': {
        return text(await handlePhemeWatch(client, appId, args));
      }
      case 'mnemosyne_pheme_radar': {
        return text(await handlePhemeRadar(client, appId, args));
      }

      // ── the diagnostic port (doc 284 lot 5) ──────────────────────────────────
      case 'mnemosyne_egress_journal': {
        return text(await handleEgressJournal(client, appId, args));
      }
      case 'mnemosyne_egress_expected': {
        return text(await handleEgressExpected(client, appId));
      }
      case 'mnemosyne_egress_unexpected': {
        return text(await handleEgressUnexpected(client, appId, args));
      }

      // ── mnemosyne_agenda_add ─────────────────────────────────────────────────
      case 'mnemosyne_agenda_add': {
        return text(await handleAgendaAdd(client, appId, args));
      }

      // ── reading and changing what is already there ───────────────────────────
      // Each read hands back the ids its sibling write needs. That pairing is
      // the whole safety property: a change names an id, never a title.
      case 'mnemosyne_todo_list': {
        return text(await handleTodoList(client, appId, args));
      }
      case 'mnemosyne_todo_update':
      case 'mnemosyne_todo_categories': {
        return text(await handleTodoApply(client, appId, args));
      }
      case 'mnemosyne_review_open':
      case 'mnemosyne_review_wait':
      case 'mnemosyne_review_get': {
        return text(await handleReviewTool(client, appId, tool, args, { listenCommand: reviewListenCommand(), treeOf: workingTreeOf }));
      }
      case 'mnemosyne_agenda_list': {
        return text(await handleAgendaList(client, appId, args));
      }
      case 'mnemosyne_agenda_update': {
        return text(await handleAgendaUpdate(client, appId, args));
      }
      case 'mnemosyne_agenda_remove': {
        return text(await handleAgendaRemove(client, appId, args));
      }

      // ── mnemosyne_resonance_list ─────────────────────────────────────────────────
      case 'mnemosyne_resonance_list': {
        // Pull candidates, then identify resonances STRUCTURALLY (see format.ts):
        // either spineType === 'RESONANCE', or a position chronicle whose body
        // STARTS with the "[RESUME_SESSION] [RESONANCE:<id>]" marker. The old
        // loose `content.includes('[RESONANCE:')` matched the MCP's own source
        // code and dumped a ~189KB blob — fixed here.
        const result     = await client.query('RESONANCE resume session position phase', { limit: 30, vault: defaultVault });
        // A failed search or a fallback to recent memories is not "no resonance yet".
        const failure    = searchFailure(result, defaultVault);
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
          limit: 5, vault: defaultVault,
        });

        const failure = searchFailure(result, defaultVault);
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

        const result = await client.ingest({ content, spineType: 'DECISION', vault: defaultVault });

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

      // ── mnemosyne_telegram_send ──────────────────────────────────────────────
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

      default: {
        const voiceReply = await handleVoiceTool(client, tool, args);
        if (voiceReply !== null) return text(voiceReply);
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${tool}`);
      }
  }
}
