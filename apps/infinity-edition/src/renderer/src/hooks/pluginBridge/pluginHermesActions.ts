// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Hermes Agent cockpit actions (doc 80) — the CONTROL arrow.
 *
 * Mnemosyne OBSERVES and steers a local Hermes Agent install (Nous Research):
 * its status, its skills, its profiles, its gateway, its provenance inbox. The
 * INBOUND arrow — a Hermes agent reading OUR memory — goes through
 * @mnemosyne_os/mcp and never through these actions; the third arrow, serving
 * our inference to the agent, is the brain proxy (doc 81). Conflating the three
 * is the mistake doc 80 opens by warning about.
 *
 * Split out of pluginCartridgeActions purely by size — this is one family of
 * ~35 actions behind a single permission (`hermes:control`), so it reads better
 * alone than buried among the store and translator actions.
 *
 * 🪤 This file is READ AS TEXT by scripts/generate-cartridge-actions.mjs and by
 * cartridgeActionsDrift.test.ts, both of which list the registry files. An
 * action added here appears in doc 52 / AGENTS.md / llms.txt only after
 * `pnpm actions`, and the drift test fails until it is run.
 */
import type { ActionConfig } from './pluginBridgeTypes';

export const hermesActions: Record<string, ActionConfig> = {
  // ── Hermes Agent cockpit (doc 80) ────────────────────────────────────
  // Mnemosyne OBSERVES the local Hermes Agent install (Nous Research):
  // status of the install and its api_server config. The inbound arrow —
  // a Hermes agent reading OUR memory — goes through @mnemosyne_os/mcp,
  // never through these actions.
  // Report whether a local Hermes Agent is installed, whether its local
  // API server is configured (never the key itself), and whether the
  // gateway is currently answering.
  'hermes.status': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.status();
      if (!res.success) throw new Error(res.error || 'Hermes status unavailable');
      return res.data;
    }
  },
  // Read-only shelf of the local Hermes Agent's skills and tap
  // subscriptions. Removing stays a human gesture in its CLI.
  'hermes.skills': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.skills();
      if (!res.success) throw new Error(res.error || 'Hermes skills unavailable');
      return res.data;
    }
  },
  // Install a skill through Hermes' own installer (quarantine + scan +
  // trust level): the covenant skill with no identifier, or the identifier
  // the cockpit's "Advanced" fold sends (2026-09-23, doc 123 §6 on why
  // that fold is folded).
  'hermes.skillInstall': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      // The bridge hands a CONTEXT, the cartridge's object is its `payload`.
      const p = (payload && typeof payload === 'object' ? payload : {}) as { identifier?: unknown };
      const res = await window.mnemo.hermes.skillInstall(typeof p.identifier === 'string' ? { identifier: p.identifier } : undefined);
      if (!res.success) throw new Error(res.error || 'Skill install failed');
      return res.data;
    }
  },
  // Remove a hub-installed or imported skill (never a bundled one).
  'hermes.skillUninstall': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      // The bridge hands a CONTEXT, the cartridge's object is its `payload`.
      const p = (payload && typeof payload === 'object' ? payload : {}) as { name?: unknown };
      if (typeof p.name !== 'string') throw new Error('INVALID_NAME');
      const res = await window.mnemo.hermes.skillUninstall({ name: p.name });
      if (!res.success) throw new Error(res.error || 'Skill uninstall failed');
      return res.data;
    }
  },
  // The `skills.disabled` list, written whole.
  'hermes.skillsSetDisabled': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      // The bridge hands a CONTEXT, the cartridge's object is its `payload`.
      const p = (payload && typeof payload === 'object' ? payload : {}) as { disabled?: unknown };
      if (!Array.isArray(p.disabled)) throw new Error('INVALID_DISABLED');
      const res = await window.mnemo.hermes.skillsSetDisabled({ disabled: p.disabled.filter((x): x is string => typeof x === 'string') });
      if (!res.success) throw new Error(res.error || 'Skills disabled write failed');
      return res.data;
    }
  },
  // The skills folder, opened in the OS file manager (a person's own
  // skills are folders with a SKILL.md, dropped there).
  'hermes.skillsOpenFolder': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.skillsOpenFolder();
      if (!res.success) throw new Error(res.error || 'Open folder failed');
      return res.data;
    }
  },
  // OS folder picker, then a copy under skills/custom/<name>.
  'hermes.skillImport': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.skillImport();
      if (!res.success) throw new Error(res.error || 'Skill import failed');
      return res.data;
    }
  },
  // The skill install in flight (or the last one): the card polls it for
  // its clock and the installer's lines while the install call is pending.
  'hermes.skillInstallStatus': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.skillInstallStatus();
      if (!res.success) throw new Error(res.error || 'Skill install status unavailable');
      return res.data;
    }
  },
  // Brain proxy (doc 81): status of the loopback endpoint serving
  // Mnemosyne's inference to the local agent — includes the Bearer key
  // (only while enabled) for the cockpit's paste-into-Hermes block.
  'hermes.proxyStatus': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.proxyStatus();
      if (!res.success) throw new Error(res.error || 'Proxy status unavailable');
      return res.data;
    }
  },
  // Read the agent's USER.md profile — what Hermes injects into its system
  // prompt to know its human. charLimit is Hermes' own injection budget.
  'hermes.profileGet': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.profileGet();
      if (!res.success) throw new Error(res.error || 'Hermes profile unavailable');
      return res.data;
    }
  },
  // Write the reviewed profile (clamped to Hermes' budget, backup first).
  // All three cockpit modes (Mnemosyne pre-fill, questionnaire, import)
  // converge on one human-reviewed textarea before this runs.
  'hermes.profileSet': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.profileSet({
        content: typeof payload?.content === 'string' ? payload.content : '',
      });
      if (!res.success) throw new Error(res.error || 'Hermes profile write failed');
      return res.data;
    }
  },
  // Route Hermes' auxiliary tasks (vision, web summaries, compression,
  // titles, session search) to the brain proxy — Hermes' side quests think
  // with the user's OS too. Human click, both files backed up.
  'hermes.proxyApplyAux': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.proxyApplyAux();
      if (!res.success) throw new Error(res.error || 'Auxiliary routing failed');
      return res.data;
    }
  },
  // Local SearXNG liveness + whether Hermes already routes search to it.
  'hermes.searchStatus': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.searchStatus();
      if (!res.success) throw new Error(res.error || 'Search status unavailable');
      return res.data;
    }
  },
  // Route Hermes' web search to Mnemosyne's own SearXNG — the OS's third
  // engine served to the agent (brain, auxiliaries, now search). The error
  // codes name the exact obstacle; "launch Docker" is a different sentence
  // from "install Docker".
  'hermes.searchApply': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.searchApply();
      if (!res.success) throw new Error(res.error || 'Search routing failed');
      return res.data;
    }
  },
  // Messaging-platform census of the local install (.env prefix heuristic;
  // Telegram's exact documented variables). Read-only.
  'hermes.channels': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.channels();
      if (!res.success) throw new Error(res.error || 'Hermes channels unavailable');
      return res.data;
    }
  },
  // Write the Telegram bot token / allowed user ids into the install's
  // .env on the human's click — validated shapes only, backup first.
  'hermes.channelSetTelegram': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.channelSetTelegram({
        ...(typeof payload?.token === 'string' ? { token: payload.token } : {}),
        ...(typeof payload?.allowedUsers === 'string' ? { allowedUsers: payload.allowedUsers } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Telegram channel write failed');
      return res.data;
    }
  },
  // Data connectors (Apify): linked or not — never the key itself.
  'hermes.connectors': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.connectors();
      if (!res.success) throw new Error(res.error || 'Hermes connectors unavailable');
      return res.data;
    }
  },
  // Link Apify with the person's own key (their account, their bill), or
  // unlink it with `token: null`. Shape-checked in main, backup first.
  'hermes.connectorSetApify': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const token = payload?.token === null ? null : typeof payload?.token === 'string' ? payload.token : undefined;
      if (token === undefined) throw new Error('INVALID_APIFY_TOKEN');
      const res = await window.mnemo.hermes.connectorSetApify({ token });
      if (!res.success) throw new Error(res.error || 'Apify connector write failed');
      return res.data;
    }
  },
  // What answers at the Moli OS address the person typed (GET /api/health on
  // their LAN). "Refused" or "no answer" is a verdict in the data, not a throw;
  // only a malformed address throws (MOLI_ADDRESS_*). Not an agent action.
  'hermes.connectorMoliProbe': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      if (typeof payload?.address !== 'string') throw new Error('MOLI_ADDRESS_INVALID');
      const res = await window.mnemo.hermes.connectorMoliProbe({ address: payload.address });
      if (!res.success) throw new Error(res.error || 'Moli probe failed');
      return res.data;
    }
  },
  // Link Moli OS at an IP address of the person's network (`mcp_servers.moli`,
  // backup first), or unlink it with `address: null`. Checked in main: an IP
  // literal on a private range, never a name, never an Internet address.
  'hermes.connectorSetMoli': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const address = payload?.address === null ? null : typeof payload?.address === 'string' ? payload.address : undefined;
      if (address === undefined) throw new Error('MOLI_ADDRESS_INVALID');
      const res = await window.mnemo.hermes.connectorSetMoli({ address });
      if (!res.success) throw new Error(res.error || 'Moli connector write failed');
      return res.data;
    }
  },
  // Per-platform toolsets (config.yaml platform_toolsets) + the vocabulary
  // of individual toolsets, so the cockpit can render a localized editor.
  'hermes.toolsets': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.toolsets();
      if (!res.success) throw new Error(res.error || 'Hermes toolsets unavailable');
      return res.data;
    }
  },
  // Regenerate the platform_toolsets block on the human's click (backup
  // first). The block is a flat map — wholesale regeneration, idempotent.
  'hermes.toolsetsSet': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.toolsetsSet({
        platforms: (payload?.platforms && typeof payload.platforms === 'object')
          ? payload.platforms as Record<string, string[]>
          : {},
      });
      if (!res.success) throw new Error(res.error || 'Toolsets write failed');
      return res.data;
    }
  },
  // Current security posture (approvals mode, tirith stance, toolsets
  // shape) matched against the three one-click presets — read-only.
  'hermes.securityPosture': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.securityPosture();
      if (!res.success) throw new Error(res.error || 'Security posture unavailable');
      return res.data;
    }
  },
  // Apply a one-click security preset on BOTH sides of the bridge:
  // Hermes' config.yaml (toolsets, approvals.mode, security.tirith_*) and
  // the brain proxy's daily call cap. Human's click, backup first.
  'hermes.applyPreset': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const preset = payload?.preset;
      if (preset !== 'fortress' && preset !== 'balanced' && preset !== 'yolo') {
        throw new Error('Unknown preset');
      }
      const res = await window.mnemo.hermes.applyPreset({ preset });
      if (!res.success) throw new Error(res.error || 'Preset write failed');
      return res.data;
    }
  },
  // Run `hermes update` as a child of Mnemosyne (repairs the embedded
  // runtime — e.g. the SQLite the gateway warns about). Fire; the panel
  // polls updateStatus. The click IS the human gesture, zero terminal.
  'hermes.update': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.update();
      if (!res.success) throw new Error(res.error || 'Update failed to start');
      return res.data;
    }
  },
  'hermes.updateStatus': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.updateStatus();
      if (!res.success) throw new Error(res.error || 'Update status unavailable');
      return res.data;
    }
  },
  // Managed install (doc 123 §4 lot 0): the app fetches the pinned Hermes
  // release, builds its venv on the managed Python and writes the config.
  // One click for every user, no terminal. Fire; the panel polls the status.
  'hermes.managedInstall': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload ?? {}) as { force?: boolean; locale?: unknown };
      const res = await window.mnemo.hermes.managedInstall({
        force: p.force === true,
        ...(typeof p.locale === 'string' ? { locale: p.locale } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Install failed to start');
      return res.data;
    }
  },
  // Which voice answers on a channel (doc 123, 2026-09-23): what config.yaml
  // says, and whether the voice chosen in Settings › Voice can be used.
  'hermes.voiceRoute': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.voiceRoute();
      if (!res.success) throw new Error(res.error || 'Voice route read failed');
      return res.data;
    }
  },
  'hermes.voiceRouteSet': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload && typeof payload === 'object' ? payload : {}) as { route?: unknown; locale?: unknown };
      if (p.route !== 'edge' && p.route !== 'app') throw new Error('INVALID_ROUTE');
      const res = await window.mnemo.hermes.voiceRouteSet({ route: p.route, ...(typeof p.locale === 'string' ? { locale: p.locale } : {}) });
      if (!res.success) throw new Error(res.error || 'Voice route write failed');
      return res.data;
    }
  },
  'hermes.managedInstallStatus': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.managedInstallStatus();
      if (!res.success) throw new Error(res.error || 'Install status unavailable');
      return res.data;
    }
  },
  'hermes.managedInstallCancel': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.managedInstallCancel();
      if (!res.success) throw new Error(res.error || 'Install cancel failed');
      return res.data;
    }
  },
  // Tasks with approval (doc 123 lot 1): a run on the gateway's /v1/runs,
  // followed in main; the panel polls runList and answers approvals.
  'hermes.runStart': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload ?? {}) as { input?: unknown };
      if (typeof p.input !== 'string') throw new Error('INVALID_INPUT');
      const res = await window.mnemo.hermes.runStart({ input: p.input });
      if (!res.success) throw new Error(res.error || 'Run failed to start');
      return res.data;
    }
  },
  'hermes.runList': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.runList();
      if (!res.success) throw new Error(res.error || 'Run list unavailable');
      return res.data;
    }
  },
  'hermes.runApprove': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload ?? {}) as { runId?: unknown; choice?: unknown };
      const choices = ['once', 'session', 'always', 'deny'] as const;
      if (typeof p.runId !== 'string' || typeof p.choice !== 'string' || !(choices as readonly string[]).includes(p.choice)) {
        throw new Error('INVALID_INPUT');
      }
      const res = await window.mnemo.hermes.runApprove({ runId: p.runId, choice: p.choice as (typeof choices)[number] });
      if (!res.success) throw new Error(res.error || 'Approval failed');
      return res.data;
    }
  },
  'hermes.runStop': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload ?? {}) as { runId?: unknown };
      if (typeof p.runId !== 'string') throw new Error('INVALID_INPUT');
      const res = await window.mnemo.hermes.runStop({ runId: p.runId });
      if (!res.success) throw new Error(res.error || 'Stop failed');
      return res.data;
    }
  },
  // Start a Hermes gateway as a child of Mnemosyne — the human's click,
  // zero terminal. profile '' = the default agent; each profile is its own
  // process with its own bot token (Telegram rejects shared polling).
  'hermes.gatewayStart': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.gatewayStart({
        ...(typeof payload?.profile === 'string' ? { profile: payload.profile } : {}),
        // The cockpit's language rides along so a managed home's spoken
        // replies get a voice in it (doc 123); main validates the code.
        ...(typeof payload?.locale === 'string' ? { locale: payload.locale } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Gateway start failed');
      return res.data;
    }
  },
  // The gateway log ring (oldest first) — the honest answer to "I clicked
  // start and nothing happens": the process's own words, crash included.
  'hermes.gatewayLogs': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.gatewayLogs({
        ...(typeof payload?.profile === 'string' ? { profile: payload.profile } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Gateway logs unavailable');
      return res.data;
    }
  },
  // Stop a cockpit-managed gateway (kills that profile's process tree).
  'hermes.gatewayStop': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.gatewayStop({
        ...(typeof payload?.profile === 'string' ? { profile: payload.profile } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Gateway stop failed');
      return res.data;
    }
  },
  // The agent army: default agent + every Hermes profile with its env
  // facts (telegram token present, api port) and gateway-managed flag.
  'hermes.agentProfiles': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.agentProfiles();
      if (!res.success) throw new Error(res.error || 'Agent profiles unavailable');
      return res.data;
    }
  },
  // Create a full second agent via `hermes profile create <name>` — their
  // managed layer owns the scaffolding; we never imitate it.
  'hermes.agentProfileCreate': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.agentProfileCreate({
        name: typeof payload?.name === 'string' ? payload.name : '',
      });
      if (!res.success) throw new Error(res.error || 'Profile creation failed');
      return res.data;
    }
  },
  // Per-profile Telegram keys (validated shapes, backup first). BotFather
  // stays the human's flow — the cockpit guides, takes the token, never
  // pretends to automate Telegram.
  'hermes.agentProfileTelegram': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.agentProfileTelegram({
        profile: typeof payload?.profile === 'string' ? payload.profile : '',
        ...(typeof payload?.token === 'string' ? { token: payload.token } : {}),
        ...(typeof payload?.allowedUsers === 'string' ? { allowedUsers: payload.allowedUsers } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Profile Telegram write failed');
      return res.data;
    }
  },
  // Write the brain block into the local Hermes install's config.yaml —
  // the human's explicit click in the cockpit, with a timestamped backup
  // first. The covenant forbids the AGENT steering its config, not the
  // owner pressing a button.
  'hermes.proxyApplyConfig': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.proxyApplyConfig();
      if (!res.success) throw new Error(res.error || 'Apply to Hermes failed');
      return res.data;
    }
  },
  // Toggle the brain proxy or adjust its daily call cap (the anti-runaway
  // guard). The toggle is the kill switch — off by default, human-only.
  'hermes.proxySetConfig': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.proxySetConfig({
        ...(typeof payload?.enabled === 'boolean' ? { enabled: payload.enabled } : {}),
        ...(typeof payload?.dailyCallCap === 'number' ? { dailyCallCap: payload.dailyCallCap } : {}),
        ...(typeof payload?.dailyTokenCap === 'number' ? { dailyTokenCap: payload.dailyTokenCap } : {}),
        ...(typeof payload?.dailyLocalCallCap === 'number' ? { dailyLocalCallCap: payload.dailyLocalCallCap } : {}),
        ...(payload?.brain && typeof payload.brain === 'object' ? { brain: payload.brain as { kind: 'cheapest' | 'app' | 'cloud' | 'local'; model?: string } } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Proxy config update failed');
      return res.data;
    }
  },
  // Provenance inbox (doc 58 semantics): list every chronicle the agent
  // wrote through the MCP across active non-MAXIMUM vaults, with the legal
  // move targets. Listing is a read; the verdicts below mutate vaults and
  // therefore carry vault:write, NOT hermes:control — whose description
  // promises it never touches vault content.
  'hermes.inbox': {
    permission: 'vault:read',
    handler: async () => {
      const res = await window.mnemo.hermes.inbox();
      if (!res.success) throw new Error(res.error || 'Hermes inbox unavailable');
      return res.data;
    }
  },
  // The human's veto: forget an agent-written chronicle from its vault.
  'hermes.inboxReject': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.inboxReject({
        vaultId: typeof payload?.vaultId === 'string' ? payload.vaultId : '',
        chronicleId: typeof payload?.chronicleId === 'number' ? payload.chronicleId : -1,
      });
      if (!res.success) throw new Error(res.error || 'Inbox reject failed');
      return res.data;
    }
  },
  // The human kept it: recorded host-side, so every screen that judges the
  // inbox (this cartridge, the Hermes plugin's page) stops showing it.
  'hermes.inboxKeep': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.inboxKeep({
        vaultId: typeof payload?.vaultId === 'string' ? payload.vaultId : '',
        chronicleId: typeof payload?.chronicleId === 'number' ? payload.chronicleId : -1,
      });
      if (!res.success) throw new Error(res.error || 'Inbox keep failed');
      return res.data;
    }
  },
  // The human relocated it: re-ingest into the target vault, then forget
  // the source (in that order — a failed ingest never loses the chronicle).
  'hermes.inboxMove': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.inboxMove({
        vaultId: typeof payload?.vaultId === 'string' ? payload.vaultId : '',
        chronicleId: typeof payload?.chronicleId === 'number' ? payload.chronicleId : -1,
        targetVaultId: typeof payload?.targetVaultId === 'string' ? payload.targetVaultId : '',
      });
      if (!res.success) throw new Error(res.error || 'Inbox move failed');
      return res.data;
    }
  },
  // One chat turn with the local Hermes Agent through its api_server. The
  // conversation is caller-supplied and stateless host-side; auth uses the
  // key from Hermes' own config, read main-side at call time.
  'hermes.chat': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const res = await window.mnemo.hermes.chat({
        messages: Array.isArray(payload?.messages)
          ? payload.messages as Array<{ role: string; content: string }>
          : [],
        port: typeof payload?.port === 'number' ? payload.port : undefined,
      });
      if (!res.success) throw new Error(res.error || 'Hermes chat failed');
      return res.data;
    }
  },
  // The streaming twin of hermes.chat (first consumer of the sdk.stream
  // primitive): the agent's reply fills the bubble token by token instead of
  // arriving buffered. Main streams SSE deltas on `hermes:chatChunk`, correlated
  // by a fresh streamId so two concurrent turns never interleave; the same error
  // taxonomy (GATEWAY_NOT_RUNNING / AUTH_FAILED / TIMEOUT / …) is thrown, so a
  // mid-stream failure reaches the cartridge as an ERROR, never a silent truncation.
  // Called through sdk.stream (sendChunk present); a plain invoke degrades to the
  // buffered turn.
  'hermes.chatStream': {
    permission: 'hermes:control',
    handler: async ({ payload, sendChunk, signal }) => {
      const messages = Array.isArray(payload?.messages)
        ? payload.messages as Array<{ role: string; content: string }>
        : [];
      const port = typeof payload?.port === 'number' ? payload.port : undefined;

      // No streaming channel (plain invoke): fall back so the action still answers.
      if (!sendChunk) {
        const res = await window.mnemo.hermes.chat({ messages, port });
        if (!res.success) throw new Error(res.error || 'Hermes chat failed');
        return res.data;
      }

      const streamId = `hermes-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      // Forward only the deltas addressed to THIS stream to the cartridge.
      const off = window.mnemo.hermes.onChatChunk((p) => {
        if (p.streamId === streamId && typeof p.delta === 'string') sendChunk(p.delta);
      });
      // Cartridge cancelled → tell main to tear down the upstream SSE reader.
      const onAbort = () => { void window.mnemo.hermes.chatStreamCancel({ streamId }); };
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort);
      }

      try {
        const res = await window.mnemo.hermes.chatStream({ messages, port, streamId });
        if (!res.success) throw new Error(res.error || 'Hermes chat failed');
        return res.data;
      } finally {
        off();
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    }
  },

  // ── What a reply POINTS AT (doc 123, 2026-09-23, the cards around the chat) ──
  // Read one image the agent produced, by the path its `MEDIA:"<path>"` tag
  // carries, as a data URL the cockpit can draw. Images only (png/jpg/jpeg/gif/
  // webp/bmp), under the user's home, at most 12 MB of base64 — a document is
  // not an image and goes through `hermes.readDocument`. Refuses by name
  // (NOT_AN_IMAGE, TOO_LARGE, or the host's own reason).
  'hermes.readMedia': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = mediaPath(payload);
      const ext = p.split('.').pop()?.toLowerCase() ?? '';
      if (!MEDIA_IMAGE_EXT.has(ext)) throw new Error(`NOT_AN_IMAGE: .${ext}`);
      const res = await window.mnemo.dialog.readFile(p);
      if (!res.success || typeof res.content !== 'string') throw new Error(res.error || 'READ_FAILED');
      if (res.content.length > MEDIA_MAX_DATA_URL) throw new Error(`TOO_LARGE: ${Math.round(res.content.length / 1024 / 1024)} MB`);
      return { path: p, name: baseName(p), dataUrl: res.content };
    }
  },
  // Read the head of one text document the agent wrote (md, txt, html, json,
  // csv…) for a preview card: `{ path, name, text, truncated }`, text capped at
  // 20 000 characters and `truncated` saying when the cap cut it. A binary
  // document (pdf, docx, xlsx) returns `text: null` — the card offers to open it.
  'hermes.readDocument': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = mediaPath(payload);
      const ext = p.split('.').pop()?.toLowerCase() ?? '';
      if (!DOC_TEXT_EXT.has(ext)) {
        if (DOC_BINARY_EXT.has(ext)) return { path: p, name: baseName(p), text: null, truncated: false };
        throw new Error(`NOT_A_DOCUMENT: .${ext}`);
      }
      const res = await window.mnemo.dialog.readFile(p);
      if (!res.success || typeof res.content !== 'string') throw new Error(res.error || 'READ_FAILED');
      const truncated = res.content.length > DOC_PREVIEW_MAX;
      return { path: p, name: baseName(p), text: truncated ? res.content.slice(0, DOC_PREVIEW_MAX) : res.content, truncated };
    }
  },
  // Open a file the agent produced with the OS default application (the same
  // door the notes use for a pdf or a docx): under the user's home, on the
  // host's safe-extension list, or refused with the host's reason.
  'hermes.openPath': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = mediaPath(payload);
      const res = await window.mnemo.dialog.openFileExternal(p);
      if (!res.success) throw new Error(res.error || 'OPEN_FAILED');
      return { opened: true };
    }
  },
  // Nightly watches (2026-10-02): Hermes cron jobs narrowed to web search,
  // their runs priced by the proxy's tagged calls, the search engine Hermes
  // will really call, and whether the machine is held awake for them.
  'hermes.watches': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.watchesList();
      if (!res.success) throw new Error(res.error || 'Watches unavailable');
      return res.data;
    }
  },
  // Create / remove / pause / resume / run now a watch, or switch keep-awake.
  // Every field is checked again in main; this only shapes the request.
  'hermes.watchAct': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
      const op = p.op;
      let req: Parameters<typeof window.mnemo.hermes.watchesAct>[0];
      if (op === 'create') {
        req = { op, topic: String(p.topic ?? ''), hour: Number(p.hour), deliver: p.deliver === 'telegram' ? 'telegram' : 'local' };
      } else if (op === 'keepAwake') {
        req = { op, on: p.on === true };
      } else if (op === 'remove' || op === 'pause' || op === 'resume' || op === 'run') {
        req = { op, id: String(p.id ?? '') };
      } else {
        throw new Error('UNKNOWN_OP');
      }
      const res = await window.mnemo.hermes.watchesAct(req);
      if (!res.success) throw new Error(res.error || 'Watch action failed');
      return res.data ?? { ok: true };
    }
  },
  // One report's text: the latest, or the file the cockpit names.
  'hermes.watchReport': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload && typeof payload === 'object' ? payload : {}) as { id?: unknown; file?: unknown };
      const res = await window.mnemo.hermes.watchReport({
        id: String(p.id ?? ''),
        ...(typeof p.file === 'string' ? { file: p.file } : {}),
      });
      if (!res.success) throw new Error(res.error || 'Report unavailable');
      return res.data;
    }
  },
  // The free web search engine (ddgs, no key) into the install's venv.
  'hermes.searchFreeInstall': {
    permission: 'hermes:control',
    handler: async () => {
      const res = await window.mnemo.hermes.searchFreeInstall();
      if (!res.success) throw new Error(res.error || 'Free search install failed');
      return res.data;
    }
  },
  // Write or remove the person's own Brave Search key (.env, backup first).
  'hermes.searchSetBrave': {
    permission: 'hermes:control',
    handler: async ({ payload }) => {
      const p = (payload && typeof payload === 'object' ? payload : {}) as { key?: unknown };
      const res = await window.mnemo.hermes.searchSetBrave({ key: typeof p.key === 'string' ? p.key : null });
      if (!res.success) throw new Error(res.error || 'Brave key write failed');
      return res.data;
    }
  },
};

const MEDIA_IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']);
const DOC_TEXT_EXT = new Set(['md', 'mdx', 'txt', 'html', 'htm', 'json', 'csv', 'rst', 'adoc']);
const DOC_BINARY_EXT = new Set(['pdf', 'docx', 'xlsx']);
/** 12 MB of base64 ≈ 9 MB of image: past that a card is a download, not a glance. */
const MEDIA_MAX_DATA_URL = 12 * 1024 * 1024;
const DOC_PREVIEW_MAX = 20_000;

/** The `path` of a media payload: a non-empty string with no `..` climb. */
export function mediaPath(payload: unknown): string {
  const raw = payload && typeof payload === 'object' ? (payload as { path?: unknown }).path : undefined;
  const p = typeof raw === 'string' ? raw.trim().slice(0, 1000) : '';
  if (!p) throw new Error('MISSING_PATH');
  if (p.split(/[\\/]/).includes('..')) throw new Error('INVALID_PATH');
  return p;
}

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() || p;
}
