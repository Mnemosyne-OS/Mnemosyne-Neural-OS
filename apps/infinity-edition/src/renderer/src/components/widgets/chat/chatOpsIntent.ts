// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatOpsIntent — "this sentence asks to CHANGE something", decided without a
 * model.
 *
 * The chat already SEES the To-do and the Agenda (chat/dayContext.ts) and the
 * app already knows how to CHANGE them (widget-docs `todoOps`/`agendaOps`, the
 * door an MCP agent has used since doc 96 §13). What was missing between the
 * two is the only thing this module does: notice that the person just asked for
 * a change, so the proposal is offered without them pressing anything.
 *
 * ## Why a closed vocabulary and not the model
 *
 * Asking the model "is this a change request?" costs an inference on EVERY
 * turn, including "explain Bayes' theorem". This costs nothing, is testable
 * without a model, and the cost of both its errors is bounded: a false positive
 * spends one inference and shows a dialog the person closes, a false negative
 * leaves the toolbox button, which is why that button exists.
 *
 * ## Two vocabularies, both required
 *
 * An ACTION word ("ajoute", "cancel", "mueve") and an OBJECT word ("rdv",
 * "task", "cita"). Either alone fires on ordinary speech: "ajoute du sel" is
 * not a backlog, "ma liste de courses" is not an instruction. Requiring the
 * pair is what keeps this off the ninety per cent of turns that are questions.
 *
 * 🪤 Word BOUNDARIES, never `includes` — the trap dayContext paid for and
 * measured: a bare substring test fires on "felicitations" (contains `cita`)
 * and "multitasking" (contains `task`). `chatOpsIntent.test.ts` re-asserts it
 * on this list, and asserts every pattern is plain lowercase ASCII so a future
 * word carrying a regex character fails loudly instead of matching nothing.
 *
 * @module widgets/chat/chatOpsIntent
 */
import { fold } from './dayContext';

/**
 * Verbs that ask for a change. Three languages, the three the product's own
 * corpus is written in (doc 102); a fourth language keeps the toolbox button
 * and loses the automatic offer, which is a degradation and not a break.
 *
 * Inflected forms are spelled out rather than stemmed: `\bmet[a-z]*\b` would
 * match "metal", and a stem that matches a noun is how a vocabulary starts
 * firing on prose.
 */
export const ACTION_WORDS = [
  // fr
  'ajoute', 'ajoutes', 'ajouter', 'rajoute', 'rajouter',
  'cree', 'crees', 'creer', 'note', 'noter', 'inscris', 'inscrire',
  'planifie', 'planifier', 'programme', 'programmer', 'fixe', 'fixer',
  'bloque', 'bloquer', 'reserve', 'reserver', 'mets', 'mettre',
  'deplace', 'deplacer', 'decale', 'decaler', 'reporte', 'reporter',
  'repousse', 'repousser', 'avance', 'avancer',
  'annule', 'annuler', 'supprime', 'supprimer', 'efface', 'effacer',
  'retire', 'retirer', 'enleve', 'enlever', 'archive', 'archiver',
  'coche', 'cocher', 'termine', 'terminer', 'finis', 'finir',
  'marque', 'marquer', 'renomme', 'renommer', 'modifie', 'modifier',
  'change', 'changer', 'rappelle-moi', 'rappelle moi',
  // en
  // 🪤 NOT 'schedule': it is also an OBJECT word ("what's my schedule"), and a
  // word on both sides is a pair all by itself — every question about the
  // week would have opened a proposal. Caught by the test, not by reading.
  'add', 'create', 'book', 'put', 'set', 'block',
  'move', 'reschedule', 'postpone', 'push', 'bring forward',
  'cancel', 'delete', 'remove', 'drop', 'archive',
  'tick', 'check off', 'complete', 'finish', 'mark',
  'rename', 'update', 'change', 'remind me',
  // es
  'anade', 'anadir', 'agrega', 'agregar', 'crea', 'crear', 'apunta', 'apuntar',
  'programa', 'programar', 'reserva', 'reservar', 'pon', 'poner',
  'mueve', 'mover', 'aplaza', 'aplazar', 'adelanta', 'adelantar',
  'cancela', 'cancelar', 'elimina', 'eliminar', 'borra', 'borrar',
  'quita', 'quitar', 'marca', 'marcar', 'termina', 'terminar',
  'renombra', 'renombrar', 'cambia', 'cambiar', 'recuerdame',
] as const;

/** What the change is ABOUT. Deliberately narrow: these two files and nothing
 *  else. "supprime ce fichier" must not reach a backlog. */
export const OBJECT_WORDS = [
  // fr
  'rdv', 'rendez-vous', 'rendez vous', 'agenda', 'calendrier', 'planning',
  'reunion', 'reunions', 'tache', 'taches', 'todo', 'to-do', 'to do',
  'liste', 'listes', 'evenement', 'evenements', 'rappel', 'rappels',
  'a faire',
  // en
  'appointment', 'appointments', 'meeting', 'meetings', 'calendar',
  'task', 'tasks', 'todo', 'to-do', 'list', 'lists', 'event', 'events',
  'reminder', 'reminders', 'backlog', 'schedule',
  // es
  'cita', 'citas', 'tarea', 'tareas', 'lista', 'listas', 'evento', 'eventos',
  'recordatorio', 'recordatorios', 'calendario', 'reunion', 'reuniones',
] as const;

function compile(words: readonly string[]): ReadonlyArray<readonly [string, RegExp]> {
  // No escaping: every entry is plain lowercase ASCII with spaces and hyphens,
  // which carry no regex meaning outside a character class. The test asserts it.
  return words.map(word => [word, new RegExp(String.raw`\b` + word + String.raw`\b`)] as const);
}

const ACTION_PATTERNS = compile(ACTION_WORDS);
const OBJECT_PATTERNS = compile(OBJECT_WORDS);

export interface OpsIntent {
  /** True only when BOTH an action and an object were found. */
  wanted: boolean;
  /** The words that decided it, so the log and the dialog can say why. Absent
   *  halves are null: a sentence with a verb and no object is not "half
   *  wanted", it is not wanted, and the reason is readable either way. */
  action: string | null;
  object: string | null;
}

/**
 * Reads one message.
 *
 * Reports its two halves even when it refuses, for the same reason
 * `routeDayContext` reports the word it matched: a routing nobody can read is
 * a routing nobody can fix.
 */
export function detectOpsIntent(text: string): OpsIntent {
  const q = fold(text ?? '');
  if (!q.trim()) return { wanted: false, action: null, object: null };
  let action: string | null = null;
  for (const [word, re] of ACTION_PATTERNS) {
    if (re.test(q)) { action = word; break; }
  }
  let object: string | null = null;
  for (const [word, re] of OBJECT_PATTERNS) {
    if (re.test(q)) { object = word; break; }
  }
  return { wanted: action !== null && object !== null, action, object };
}
