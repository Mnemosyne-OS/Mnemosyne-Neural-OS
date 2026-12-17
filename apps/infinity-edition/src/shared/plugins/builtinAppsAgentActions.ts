// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * builtinAppsAgentActions — the To-do, the Agenda, Notes and the IDE Timeline
 * on the agent door (doc 149 §11, §19; doc 158 §23), so the orb drives them by
 * voice like a cartridge.
 *
 * Tony, 2026-10-13: the cartridges became drivable by voice, the three windows
 * a person uses every day did not. Same shape as the board
 * (boardAgentActions): a built-in declaration here, served by the primary
 * window's canvas (components/canvas/BuiltinAppsAgentActions.tsx) through the
 * stores those windows already write with — so it works with the window
 * closed, and the catalog, the argument check and the gate are the door's.
 *
 * Three built-ins rather than one: each has its own words that bring it into
 * the planner's scope (DOMAIN_WORDS), its own card beside its own window, its
 * own guide. One block per domain keeps the planner's prompt short.
 *
 * ⛔ Never by voice: deleting a task, an event or a note, emptying the
 *    archive, anything that leaves the machine. Not declared, so not runnable.
 *    Two Agenda actions touch the network and stay on the right side of that
 *    line (doc 153): `joinMeeting` opens the video link the APPOINTMENT already
 *    carries (never a URL from the spoken words) in the person's browser, and
 *    `sync` READS the Google Calendar with a sign-in already given. Neither
 *    sends anything of the person's anywhere.
 *
 * ⚠️ Import-free: main reads it (list, scope) and the renderer reads it (which
 * actions it serves, the « À dire » card).
 *
 * @module shared/plugins/builtinAppsAgentActions
 */

export const TODO_CARTRIDGE_ID = '@mnemosyne/todo';
export const AGENDA_CARTRIDGE_ID = '@mnemosyne/agenda';
export const NOTES_CARTRIDGE_ID = '@mnemosyne/notes';
export const IDE_TIMELINE_CARTRIDGE_ID = '@mnemosyne/ide-timeline';

const TASK = { type: 'string', description: 'The task, by its number when one is said (« 42 », « la 42 », « task 42 ») or by the words the person says (« buy bread »).', maxLength: 300 } as const;
const LIST = { type: 'string', description: 'A to-do list by its name as said (« shopping »); empty = the default list.', maxLength: 80 } as const;
const DAY = {
  type: 'string',
  description: 'The day in the person\'s own words, copied, never computed: « aujourd\'hui », « demain », « après-demain », « jeudi », « jeudi prochain », « le 16 », « 16 octobre », « today », « tomorrow », « friday », « mañana », « viernes », or YYYY-MM-DD.',
  maxLength: 40,
} as const;
const TIME = { type: 'string', description: 'The time as said: « 15 h », « 15h30 », « 9:45 », « 3 pm ». Empty = the whole day.', maxLength: 20 } as const;
const EVENT = { type: 'string', description: 'An appointment by the words of its title (« dentist »).', maxLength: 200 } as const;
const NOTE = { type: 'string', description: 'A note by the words of its title (« Lyon », « video ideas »).', maxLength: 200 } as const;

export const TODO_MANIFEST = {
  displayName: 'To-do',
  agentGuide: [
    'The person\'s to-do lists. A task and a list are taken by the words the person says; never invent a list.',
    'A refusal AMBIGUOUS or NO_LIST / NO_TASK lists the names: pick the one that fits the request, else stop.',
    'Only these lists: a list or a task inside another app is that app\'s.',
    'Every task has a number (« coche la 42 », « tick 42 »): when one is said, pass it as task, digits only.',
  ],
  agentActions: [
    {
      id: 'add',
      summary: 'Add a task to a list (the default list when none is said).',
      details: '« add "buy bread" to my shopping list » → task "buy bread", list "shopping". createList only when the person asks for a NEW list.',
      effect: 'write',
      params: { task: TASK, list: LIST, createList: { type: 'boolean', description: 'true only when the person asks to create the list.' } },
      required: ['task'],
    },
    {
      id: 'check',
      summary: 'Tick a task as done, or untick it (done: false).',
      effect: 'write',
      params: { task: TASK, done: { type: 'boolean', description: 'false to untick. Default true.' } },
      required: ['task'],
    },
    {
      id: 'showList',
      summary: 'Open the To-do window on a list.',
      effect: 'write',
      params: { list: LIST },
      required: ['list'],
    },
    {
      id: 'remaining',
      summary: 'Say what is left to do, in one list or in all.',
      effect: 'read',
      params: { list: LIST },
    },
    {
      id: 'lists',
      summary: 'The lists, with how many tasks are open in each.',
      effect: 'read',
    },
    {
      id: 'today',
      summary: 'Say what is for today: tasks in progress, due today, late, or important (five at most, each with its number).',
      details: '« what is on my plate today », « what do I have to do today ».',
      effect: 'read',
    },
    {
      id: 'start',
      summary: 'Mark a task as in progress, so it shows in Today.',
      details: '« start task 12 », « put 12 in progress » → task "12".',
      effect: 'write',
      params: { task: TASK },
      required: ['task'],
    },
    {
      id: 'later',
      summary: 'Set a task aside for later (it leaves Today and is never called asleep).',
      details: '« task 7 for later » → task "7".',
      effect: 'write',
      params: { task: TASK },
      required: ['task'],
    },
    {
      id: 'triage',
      summary: 'Say how many tasks wait in « To triage » (filed by an agent or by voice) and open the window on them.',
      effect: 'write',
    },
  ],
  voiceCommands: {
    fr: ['ajoute du pain à ma liste de courses', 'coche « acheter du pain »', 'coche la tâche 42', 'qu\'est-ce que j\'ai à faire aujourd\'hui', 'passe la tâche 12 en cours', 'mets la tâche 7 à plus tard', 'combien de tâches à trier', 'montre la liste Courses', 'ajoute une tâche : rappeler Léa'],
    en: ['add bread to my shopping list', 'tick « buy bread »', 'tick task 42', 'what tasks do I have today', 'start task 12', 'put task 7 for later', 'how many tasks to triage', 'show the Shopping list', 'add a task: call Lea'],
    es: ['añade pan a mi lista de la compra', 'marca « comprar pan »', 'marca la tarea 42', 'qué tareas tengo hoy', 'pon la tarea 12 en curso', 'deja la tarea 7 para más tarde', 'cuántas tareas por revisar', 'muestra la lista Compras', 'añade una tarea: llamar a Lea'],
  },
} as const;

export const AGENDA_MANIFEST = {
  displayName: 'Agenda',
  agentGuide: [
    "The person's calendar. Copy the day and the time AS SAID into day and time (« thursday », « 3 pm », in the person's own language): the app computes the date, you never do.",
    'An appointment is taken by the words of its title; AMBIGUOUS / NO_EVENT lists the titles: pick one that fits, else stop.',
    "Never delete or cancel an appointment. « Cancel the dentist » is open with toCancel true: the person deletes it in its card.",
    'A repeating appointment moves one time only (the one on from, else its next time); the whole series never moves by voice.',
  ],
  agentActions: [
    {
      id: 'add',
      summary: 'Put an appointment in the calendar, once or repeating.',
      details: "« put a dentist appointment on thursday at 3 pm » → title \"dentist\", day \"thursday\", time \"3 pm\". « yoga every monday at 6 pm » → title \"yoga\", day \"monday\", time \"6 pm\", repeat \"every monday\". « add an appointment at 10, the dentist » → title \"dentist\", time \"10\", no day. title is what the appointment is, short, without the day. reminder only when the person asks for one.",
      effect: 'write',
      params: {
        title: { type: 'string', description: 'What it is (« dentist », « meeting with Lea »).', maxLength: 200 },
        // Not required (field 2026-10-25): made to supply one, the planner invented « today » for a time said alone,
        // and the appointment was written in the past. Left empty, the app takes today, or tomorrow once the time has passed.
        day: { ...DAY, description: `${DAY.description} Empty when the person said no day: never invent one.` },
        time: TIME,
        endTime: { type: 'string', description: 'When it ends, as said (« 17 h », « 5 pm »), when said.', maxLength: 20 },
        minutes: { type: 'number', description: 'How long, in minutes, when said.', minimum: 5, maximum: 1440 },
        repeat: { type: 'string', description: 'How it repeats, copied as said (« tous les lundis », « every day », « every 2 weeks », « chaque mois »). Omit for a one-time appointment.', maxLength: 80 },
        reminder: { type: 'number', description: 'How long before to remind, in minutes, only when said (« remind me 30 minutes before » → 30).', minimum: 0, maximum: 1440 },
        location: { type: 'string', description: 'Where, when said.', maxLength: 200 },
        note: { type: 'string', description: 'A note dictated for it, when said.', maxLength: 2000 },
      },
      required: ['title'],
    },
    {
      id: 'move',
      summary: 'Move an appointment to another day and/or time (its length is kept). A repeating one moves one time only.',
      details: '« move the dentist to friday » → event "dentist", day "friday". « move monday\'s yoga to tuesday » → event "yoga", from "monday", day "tuesday".',
      effect: 'write',
      params: {
        event: EVENT,
        day: DAY,
        time: TIME,
        from: { type: 'string', description: 'For a repeating appointment: the day of the time to move, as said (« lundi »). Empty = its next time.', maxLength: 40 },
      },
      required: ['event'],
    },
    {
      id: 'open',
      summary: "Open an appointment's card, to look at it, change it or delete it.",
      details: '« open the dentist », « change the dentist ». « cancel the dentist » → toCancel true: the person deletes it in the card, never by voice.',
      effect: 'write',
      params: {
        event: EVENT,
        toCancel: { type: 'boolean', description: 'The person asked to cancel or delete it.' },
      },
      required: ['event'],
    },
    {
      id: 'showDay',
      summary: 'Open one day in its own window and say what is on it.',
      effect: 'write',
      params: { day: DAY },
      required: ['day'],
    },
    {
      id: 'showWeek',
      summary: 'Open the Agenda on the week grid and say the seven days from the day said (today when none).',
      effect: 'write',
      params: { day: { ...DAY, description: 'The day the week opens on, as said; empty = today.' } },
    },
    {
      id: 'showMonth',
      summary: 'Open the Agenda on the month and say how many appointments it holds.',
      effect: 'write',
      params: { day: { ...DAY, description: 'A day of the month to show, as said (« november », « 3 novembre »); empty = this month.' } },
    },
    {
      id: 'day',
      summary: 'Say what is on a day, without opening anything.',
      effect: 'read',
      params: { day: DAY },
      required: ['day'],
    },
    {
      id: 'next',
      summary: 'Say the next appointment and how long until it, without opening anything.',
      details: '« show my next appointment », « when is my next appointment ».',
      effect: 'read',
    },
    {
      id: 'free',
      summary: 'Say whether the person is free at a time, naming what is there when not.',
      details: '« am I free on thursday at 2 pm » → day "thursday", time "2 pm". minutes = how long, when said (an hour by default).',
      effect: 'read',
      params: {
        day: DAY,
        time: TIME,
        minutes: { type: 'number', description: 'How long they need, in minutes, when said.', minimum: 5, maximum: 1440 },
      },
      required: ['day', 'time'],
    },
    {
      id: 'joinMeeting',
      summary: 'Open the video link (Meet) of the meeting going on now, or of the next one starting within 15 minutes.',
      details: "« join my meeting ». Says so when there is none; the link is the appointment's own.",
      effect: 'write',
    },
    {
      id: 'sync',
      summary: 'Read Google Calendar and the other calendars (iCloud, CalDAV, ICS) again into the Agenda, and say what came in for each.',
      details: '« sync my calendar ». SYNC_FAILED names each calendar that refused: say so, the person fixes it in the Agenda window (gear).',
      effect: 'write',
    },
  ],
  voiceCommands: {
    fr: ['mets un rendez-vous chez le dentiste jeudi à 15 h', 'ajoute un rendez-vous yoga tous les lundis à 18 h', 'déplace le dentiste à vendredi', 'décale le yoga de lundi à mardi', 'montre mes rendez-vous de demain', 'montre mon prochain rendez-vous', 'montre ma semaine', 'annule le rendez-vous chez le dentiste', 'rejoins ma réunion', 'synchronise mon agenda'],
    en: ['put a dentist appointment on Thursday at 3 pm', 'add a yoga appointment every Monday at 6 pm', 'move the dentist to Friday', "move Monday's yoga to Tuesday", 'show my appointments for tomorrow', 'show my next appointment', 'show my week', 'cancel the dentist appointment', 'join my meeting', 'sync my calendar'],
    es: ['pon una cita con el dentista el jueves a las 15', 'añade una cita de yoga todos los lunes a las 18', 'mueve el dentista al viernes', 'mueve el yoga del lunes al martes', 'muestra mis citas de mañana', 'muestra mi próxima cita', 'muestra mi semana', 'cancela la cita con el dentista', 'únete a mi reunión', 'sincroniza mi agenda'],
    de: ['trag einen Zahnarzttermin am Donnerstag um 15 Uhr ein', 'füge einen Yoga-Termin jeden Montag um 18 Uhr hinzu', 'verschiebe den Zahnarzt auf Freitag', 'verschiebe das Yoga von Montag auf Dienstag', 'zeig meine Termine von morgen', 'zeig meinen nächsten Termin', 'zeig meine Woche', 'sag den Zahnarzttermin ab', 'tritt meinem Meeting bei', 'synchronisiere meinen Kalender'],
    pt: ['marca o dentista na quinta às 15h', 'adiciona um compromisso de ioga todas as segundas às 18h', 'move o dentista para sexta', 'passa a ioga de segunda para terça', 'mostra os meus compromissos de amanhã', 'mostra o meu próximo compromisso', 'mostra a minha semana', 'cancela o compromisso no dentista', 'entra na minha reunião', 'sincroniza a minha agenda'],
    ru: ['запиши к стоматологу в четверг в 15:00', 'добавь йогу каждый понедельник в 18:00', 'перенеси стоматолога на пятницу', 'перенеси йогу с понедельника на вторник', 'покажи мои встречи на завтра', 'покажи мою следующую встречу', 'покажи мою неделю', 'отмени встречу у стоматолога', 'подключись к моей встрече', 'синхронизируй мой календарь'],
    zh: ['周四下午3点约牙医', '每周一晚上6点加瑜伽', '把牙医改到周五', '把周一的瑜伽改到周二', '显示我明天的日程', '显示我的下一个日程', '显示我这一周', '取消牙医的预约', '加入我的会议', '同步我的日历'],
  },
} as const;

export const NOTES_MANIFEST = {
  displayName: 'Notes',
  agentGuide: [
    'The person\'s notes (the Notes app\'s folder). A note is taken by the words of its title; AMBIGUOUS / NO_NOTE lists titles: pick one that fits, else stop.',
    'Never delete or rename a note.',
    'list shows what there is to pick; open with its `note` value takes exactly that file.',
  ],
  agentActions: [
    {
      id: 'open',
      summary: 'Open a note in its own window.',
      details: 'note is the words of its title, or the exact `note` value a list answer gave (the file inside the Notes folder): that one never answers AMBIGUOUS.',
      effect: 'write',
      params: { note: { ...NOTE, description: `${NOTE.description} Or the \`note\` value of a list answer.`, maxLength: 500 } },
      required: ['note'],
    },
    {
      id: 'list',
      summary: 'The most recent notes, newest first: title, last change, a one-line excerpt, and the `note` value open takes.',
      details: 'For a remote that shows the notes to pick one: pass the chosen item\'s `note` to open. query keeps the notes whose title holds every word. At most 50 notes per answer; total counts every match.',
      effect: 'read',
      params: {
        limit: { type: 'number', description: 'How many notes, 1-50 (default 20).', minimum: 1, maximum: 50 },
        query: { type: 'string', description: 'Words the title must hold (« Lyon »); empty = every note.', maxLength: 120 },
      },
    },
    {
      id: 'create',
      summary: 'Create a new note with this title, and open it.',
      details: '« create a note "video ideas" » → title "video ideas". text only when the person dictates its first lines.',
      effect: 'write',
      params: {
        title: { type: 'string', description: 'The note\'s title.', maxLength: 120 },
        text: { type: 'string', description: 'Its first lines, when dictated.', maxLength: 4000 },
      },
      required: ['title'],
    },
    {
      id: 'append',
      summary: 'Add a paragraph at the end of a note.',
      details: 'Refused while the note may be open in an editor (the Notes window, or the note\'s own window): two editors on one file lose a paragraph.',
      effect: 'write',
      params: { note: NOTE, text: { type: 'string', description: 'The paragraph, as dictated.', maxLength: 4000 } },
      required: ['note', 'text'],
    },
    {
      id: 'search',
      summary: 'Find the notes whose title or text holds these words, and say them; one match opens.',
      effect: 'write',
      params: { query: { type: 'string', description: 'The words to find (« Atlas »).', maxLength: 120 } },
      required: ['query'],
    },
  ],
  voiceCommands: {
    fr: ['ouvre ma note sur Lyon', 'crée une note « idées vidéo »', 'ajoute à ma note idées vidéo : un tuto sur la voix', 'cherche « Atlas » dans mes notes'],
    en: ['open my note about Lyon', 'create a note « video ideas »', 'add to my note video ideas: a voice tutorial', 'search « Atlas » in my notes'],
    es: ['abre mi nota sobre Lyon', 'crea una nota « ideas de vídeo »', 'añade a mi nota ideas de vídeo: un tutorial de voz', 'busca « Atlas » en mis notas'],
  },
} as const;

/**
 * The IDE Timeline (doc 158 §23): the summary of the coding work in progress,
 * read with the window open or closed. One READ action, no parameter: it says
 * who waits for the person, where agents work, which sessions saw a red test,
 * what mail waits and how far the declared plans are. Computed from the frise,
 * no model and no credit; the speaker says it in their own words.
 */
export const IDE_TIMELINE_MANIFEST = {
  displayName: 'IDE Timeline',
  agentGuide: [
    'The coding work in progress on this machine: the coding agents (sessions), the zones they work in, their commits, their tests, their mail.',
    'summary answers « where are my agents », « what is in progress », « résume les tâches en cours » for the CODE: say its sentences in your own words, keep the counts.',
    '« saw a red test » means the session RAN tests that came out red, never that it broke them: say it that way.',
    'Not the to-do lists: tasks the person writes for themself are the To-do\'s.',
  ],
  agentActions: [
    {
      id: 'summary',
      summary: 'Summarize the coding work in progress: who waits, where agents work, red tests, mail, plans.',
      effect: 'read',
      params: {},
    },
  ],
  voiceCommands: {
    fr: ['où en sont mes agents ?', 'résume le travail en cours sur le code', 'qui m\'attend dans l\'IDE Timeline ?'],
    en: ['where are my agents?', 'summarize the coding work in progress', 'who is waiting for me in the IDE Timeline?'],
    es: ['¿dónde están mis agentes?', 'resume el trabajo en curso en el código', '¿quién me espera en el IDE Timeline?'],
  },
} as const;

/**
 * The words that bring a built-in into the planner's scope, read on the folded
 * words of the sentence (orbText). A sentence about a task, an appointment or
 * a note reaches its app whether its window is open or not.
 *
 * ⚠️ Kept to words of the domain: a cartridge open on screen still joins the
 * scope, and the planner picks by the guides.
 */
const WEEKDAYS = String.raw`lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|lunes|martes|miercoles|jueves|viernes|sabado|domingo`;
export const DOMAIN_WORDS: Record<string, RegExp> = {
  [TODO_CARTRIDGE_ID]: /\b(?:taches?|todo|to do|listes?|courses|coche|cocher|decoche|decocher|a trier|triage|tasks?|lists?|shopping|tick|untick|to triage|tareas?|listas?|compras|marca|desmarca|por revisar)\b/,
  [AGENDA_CARTRIDGE_ID]: new RegExp(String.raw`\b(?:agenda|rendez vous|rdv|calendrier|reunions?|semaine|demain|appointments?|meetings?|calendar|week|tomorrow|citas?|reuniones|calendario|semana|manana|${WEEKDAYS})\b`),
  [NOTES_CARTRIDGE_ID]: /\b(?:notes?|notas?)\b/,
  // The coding work: agents and sessions, the timeline, red tests (§23). Not « tâches », the To-do's word.
  [IDE_TIMELINE_CARTRIDGE_ID]: /\b(?:agents?|agentes?|sessions?|sesiones?|chantier|timeline|robots?|commits?|code|codigo|tests? rouges?|red tests?|en cours|in progress|en curso)\b/,
};

/** The four, as the door lists them. `widgetId` is the canvas window each one is. */
export const BUILTIN_APPS = [
  { id: TODO_CARTRIDGE_ID, widgetId: 'todo', manifest: TODO_MANIFEST },
  { id: AGENDA_CARTRIDGE_ID, widgetId: 'agenda', manifest: AGENDA_MANIFEST },
  { id: NOTES_CARTRIDGE_ID, widgetId: 'notes', manifest: NOTES_MANIFEST },
  { id: IDE_TIMELINE_CARTRIDGE_ID, widgetId: 'chantier', manifest: IDE_TIMELINE_MANIFEST },
] as const;

/** The built-in a canvas window is, by its widget id (todo, agenda, notes), or null. */
export function builtinAppForWidget(widgetId: string): typeof BUILTIN_APPS[number] | null {
  return BUILTIN_APPS.find((b) => b.widgetId === widgetId) ?? null;
}
