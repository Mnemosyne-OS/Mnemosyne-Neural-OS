/**
 * Tool JSON schemas for Pheme, To-do, Review, Agenda, Telegram, Egress,
 * and gated Voice tools.
 *
 * Extracted from index.ts so schemas stay side-effect-free and modular.
 */

import { APP_RUNNING_CAVEAT, FILE_PATH_CAVEAT } from './app-only-tools.js';
import type { McpToolDef } from './tools-memory-schema.js';

export const APP_TOOLS: McpToolDef[] = [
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
    description: 'Read the journal Mnemosyne OS keeps of what it sent off this machine, over a time window: time, method, host, path without query values, sizes, status, the SHA-256 of the body, the declared reason, the channel and who asked (a cartridge, the mail, a feed). One line per request; per connection for mail and FTP; per run for a process the app started. Never a body, a header or a key. The app shows the user which app read through this port, and when. Use it when the user wants to check what the app sends, and compare it with a capture taken outside the app: the journal is the statement of the app itself, not a proof. The port is closed until the user opens it in Settings › Governance › Diagnostic port; you cannot open it. ' + APP_RUNNING_CAVEAT,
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
    description: 'Summarize, over a time window, the hosts in the network journal of the app that no declared reason explains, and the founder-only calls that should not happen on the machine of the user. Each host comes with its count, methods, bytes, paths and callers. Listed apart, and not findings: the addresses the user chose in the app (their mail or model server, a feed), and the requests the strict mode refused. Ask the user about an undeclared host before calling it a leak. The port is closed until the user opens it in Settings › Governance › Diagnostic port; you cannot open it. ' + APP_RUNNING_CAVEAT,
    inputSchema: {
      type: 'object',
      properties: {
        minutes: { type: 'number', description: 'How far back to read, in minutes (default 60, max 10080).', default: 60 },
      },
    },
  },
];

// ── Voice tools — present only when MNEMO_VOICE=1 ─────────────────────────────

/** Tools whose thrown host errors get the voice guidance instead of a raw code. */
export const VOICE_TOOL_NAMES = new Set([
  'mnemosyne_voice_list', 'mnemosyne_voice_speak', 'mnemosyne_voice_status',
  'mnemosyne_voice_scene', 'mnemosyne_voice_scene_status',
]);

export const VOICE_TOOLS: McpToolDef[] = [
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
