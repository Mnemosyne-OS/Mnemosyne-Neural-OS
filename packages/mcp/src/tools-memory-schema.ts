/**
 * Tool JSON schemas for core memory, resonance, git, introspection, agent-awareness,
 * macOS update, cockpit, and gated erasure tools.
 *
 * Extracted from index.ts so schemas stay side-effect-free and modular.
 */

export interface McpToolDef {
  name:        string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * Build the memory, resonance, introspection, agent, cockpit, and macOS update
 * tool definitions parameterized by the deployment's vault grant.
 */
export function buildMemoryTools(defaultVault: string, declaredVaults: readonly string[]): McpToolDef[] {
  return [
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
            description: `Vault TOKEN to search, case-insensitive. A token is the folder name uppercased, with spaces and hyphens as underscores. This deployment's default is "${defaultVault}". It is also scoped for: ${declaredVaults.filter(v => v !== defaultVault).join(', ') || '(none)'}. That list is configuration rather than a census, so call mnemosyne_vault_list to see which of them exist on this machine. Anything outside the list is refused, except a demo vault (DEMO_ token, made with the vault.demoCreate action), which is readable here.`,
            default:     defaultVault,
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
            description: `Vault to reason over, case-insensitive. Default for this deployment: "${defaultVault}". A vault this server is not scoped for is refused, except a demo vault (DEMO_ token), which is readable.`,
            default:     defaultVault,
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
            description: `Target vault TOKEN: the folder name uppercased, with spaces and hyphens as underscores. Default for this deployment: "${defaultVault}". Scoped tokens, which are configuration rather than a census: ${declaredVaults.join(', ')}. Ingest is permanent, so confirm the vault exists with mnemosyne_vault_list before writing anywhere new.`,
            default:     defaultVault,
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
            description: `Vault to inspect, case-insensitive. Default for this deployment: "${defaultVault}".`,
            default:     defaultVault,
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
  ];
}

// ── Erasure tool — present only when MNEMO_FORGET=1 ───────────────────────────

export const FORGET_TOOLS: McpToolDef[] = [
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
