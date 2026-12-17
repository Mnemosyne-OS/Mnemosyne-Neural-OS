// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Shared types and constants for the Chat widget family.
 */
import type { RagSource } from '../RagSourcesPanel';
import type { WebSource } from '../WebSourcesPanel';
import type { VerificationResult } from '../../../../../shared/types/retrieval/answerVerifier';
import type { ChatVaultEntry } from './chatVaultEntry';

/** [DOC-129] The state of one answer's verification (see `verificationModel.ts`). */
export type MessageVerification =
  | { status: 'pending'; startedAt: number }
  | {
      status: 'done';
      result: VerificationResult;
      ms: number;
      /** Human names of the source ids (`S3` → `Agent Memory · 2026-08-27 · 5w ago`). Absent on older saves. */
      sourceLabels?: Record<string, string>;
      /** Where each source comes from: the user's memory, or the shipped manual (never the user's). */
      sourceKinds?: Record<string, 'memory' | 'manual' | 'web'>;
      /** When the check finished (epoch ms), for the exported proof. */
      at?: number;
    }
  /** `detail`: what main saw fail (a refused route, a 429), shown next to the reason. */
  | { status: 'failed'; code: string; detail?: string };

/** A user attachment: a pasted/loaded image or video (vision), or an extracted document. */
export interface ChatAttachment {
  kind: 'image' | 'video' | 'document';
  name: string;
  /** Image/video: MIME type (e.g. image/png, video/mp4). */
  mimeType?: string;
  /** Image/video: raw base64 (no data: prefix) — sent to multimodal models + previewed. */
  dataBase64?: string;
  /** Documents only: extracted plain text injected into the prompt. */
  text?: string;
  /** Documents only: true when the extracted text was truncated. */
  truncated?: boolean;
}

/**
 * [THEIA][DOC-86 lot 2] One image the memory recalled for this answer, shown
 * as a thumbnail under the reply. TYPED data, never markdown — model text must
 * not be able to conjure arbitrary images. `thumbDataUrl` is transient (not
 * persisted): a reloaded conversation keeps the metadata and renders name chips.
 */
export interface ChatImageResult {
  vault: string;
  workspaceId: string;
  chronicleId: number;
  fileName: string;
  filePath: string | null;
  score: number;
  width: number;
  height: number;
  thumbDataUrl: string | null;
}

/** A single chat message (user or Mnemosyne) with streaming/RAG metadata. */
export interface Message {
  role: 'user' | 'mnemosyne';
  content: string;
  /**
   * Said aloud in the canvas voice session rather than typed. The spoken
   * conversation writes its turns here so that zooming in on the window reads
   * it; the pill on the bubble says which lines were spoken.
   */
  spoken?: boolean;
  /**
   * A voice-session answer that was the orb DOING something (an app opened, a
   * window closed, a task added), not a reply of the model. A spoken
   * conversation whose every answer is one goes to the command history.
   */
  command?: boolean;
  /** A voice-session line said only to keep the talk going: left out of memory. */
  aside?: boolean;
  /** Attachments the user sent with this message (images + documents). */
  attachments?: ChatAttachment[];
  streaming?: boolean;
  error?: boolean;
  ragSources?: RagSource[];
  /** A picture the forge drew for this line (ImageForgeCard): the file's path and the model, never its bytes. */
  generatedImage?: { path: string; model: string };
  /** [THEIA] Images the memory recalled for THIS answer (doc 86 lot 2). */
  imageResults?: ChatImageResult[];
  /** [THEIA] Every above-floor match's source path — the "view all" filmstrip
   *  behind the thumbnails (plain strings; survives reload untouched). */
  imageAllPaths?: string[];
  /**
   * Protected vaults dropped from THIS answer because the scope was the default
   * (no vault picked) — see the [VAULT-GOV] notice in ChatMessages. Carried on the
   * message so the exclusion is visible where the shortened answer is: a silent gap
   * reads as "I have no memory of that", and that disclaimer gets memorized.
   */
  withheldVaults?: string[];
  /**
   * Provisional vaults dropped from THIS answer for the same reason — an app
   * sandbox still walled off, or a scratch vault not yet promoted. Kept apart from
   * `withheldVaults` because the cause and the way back in differ: a protected
   * vault is read by naming it in the scope, a provisional one by promoting it.
   */
  provisionalVaults?: string[];
  /** Scoped vaults (workspaceIds) that were not mounted when the turn ran — an
   *  app sandbox whose app is closed, a vault still booting. Their memory was
   *  not read; said under the answer, or the gap reads as forgetting. */
  inactiveVaults?: string[];
  /** [ORG-SERVER] Server spaces of the scope this answer did not read, and why (doc 271 §5). */
  orgNotRead?: Array<{ space: string; reason: string }>;
  /** [ORG-SERVER] Server passages found but cut by the model's window (doc 271 §6.2). */
  orgTrimmed?: number;
  /** How many vaults OUTSIDE the scope hold images, when none inside does. */
  imagesOutOfScope?: number;
  /** The image memory could not search for this answer: its engine was still
   *  loading, or an index pass was running. Never saved with the conversation. */
  imagesWaking?: { reason: 'warming' | 'indexing'; query: string; workspaceIds: string[] };
  /** Memories found but cut to fit the model's window (field 2026-10-17). */
  memoryTrimmed?: { kept: number; found: number; windowTokens: number; declared: boolean };
  /**
   * The provider stopped the model BEFORE its own end (G21, 2026-09-05): the
   * output budget ran out (`length`), the rest was withheld (`safety`), or a
   * reason this code does not classify (`other`, the provider's word in
   * `reason`). Said under the answer — without it a cut answer reads as a
   * shorter one, and the reader never learns there was more. Absent when the
   * model finished, when the human pressed Stop, or when nobody said.
   */
  cut?: { kind: 'length' | 'safety' | 'other'; reason: string };
  /**
   * [DOC-178 §10] The idle engines that left the graphics card so the local
   * model could load for this answer (main/models/localModelRoom). Said under
   * the answer: an engine that vanished from the card with no word reads as a
   * crash the next time it reloads. Absent when nothing had to leave.
   */
  gpuFreed?: Array<{ id: string; kind: string; detail: string | null }>;
  /**
   * [DOC-129] The verified-answer mode's second pass for THIS answer. Absent when the
   * mode was off, or when nothing was injected (nothing to check against). Persisted
   * with the conversation: a verdict is worth reading again. A `pending` that
   * outlived its session reads as interrupted, never as still running.
   */
  verification?: MessageVerification;
  /**
   * Set when this turn was REFUSED for carrying protected memory to a cloud model.
   * Drives the "send anyway / switch to local" choice on the bubble — the refusal is
   * a decision waiting for the human, and a decision needs somewhere to be made.
   */
  protectedBlock?: { vaults: string[] };
  /**
   * Set when this turn was REFUSED by the credit gate: no credit grant for the
   * wallet (`no_account`) or a spent balance (`exhausted`). Draws the three ways
   * on under the bubble: buy, own key, a local model (ChatCreditDoors).
   */
  creditBlock?: { reason: 'no_account' | 'exhausted' };
  /**
   * The same, for the ALTERNATIVE answer only (useAltResponse). Kept apart so
   * the doors follow the tab shown: a first answer that went through keeps
   * none when only its alternative was refused.
   */
  altCreditBlock?: { reason: 'no_account' | 'exhausted' };
  /** Opt-in web search attached to this answer (query + results, error, or Auto decision). */
  webSearch?: { query: string; originalQuery?: string; results: WebSource[]; error?: string; decision?: string };
  pipelineStage?: string;
  ragScope?: {
    vaultId?: string;
    /**
     * The FULL scope this answer was asked under, when it was a subset of more
     * than one vault. `vaultId` keeps the first id so every reader written
     * before the subset existed still shows a scope; a badge that named one
     * vault out of three would be a smaller lie than no badge, but a lie all
     * the same — hence the list.
     */
    vaultIds?: string[];
    activeVaultIds?: string[];
    /**
     * The vaults were picked by the model, not typed by the human (scope AUTO).
     *
     * Stamped because a badge that reads the same either way hides who chose:
     * with ids it says which vaults were picked, without them it says the
     * router named none and every vault was read.
     */
    auto?: boolean;
  };
  altContent?: string;
  altRagSources?: RagSource[];
  activeTab?: 'current' | 'alt';
  isGeneratingAlt?: boolean;
  focusedNode?: FocusedNode;
}

/** Neural-graph node attached to a message as focused context. */
export interface FocusedNode {
  label: string;
  vaultId: string;
  vaultName: string;
  spineType: string;
  vectorDim: string;
  degree: number;
}

/**
 * Vault entry as displayed in the chat RAG scope strip. Lives in its own
 * import-free module so the main process can read it too (the capture
 * browser's Ask panel draws the same picker, doc 172 §9).
 */
export type { ChatVaultEntry };

/** Human-readable labels for each real pipeline stage */
export const STAGE_LABELS: Record<string, Record<string, string>> = {
  fr: {
    scope_pick:    'Choix des coffres…',
    reformulating: 'Reformulation de la requête…',
    web_search:    'Recherche sur le web…',
    web_reading:   'Lecture des pages…',
    embedding:     'Vectorisation de la question…',
    memory_search: 'Recherche en mémoire…',
    memory_rerank: 'Reclassement des sources…',
    compiling:     'Compilation du contexte…',
    inference:     'Réflexion…',
    model_load:    'Chargement du modèle…',
    inferring:     'Réflexion…',
  },
  en: {
    scope_pick:    'Choosing the vaults…',
    reformulating: 'Reformulating the query…',
    web_search:    'Searching the web…',
    web_reading:   'Reading pages…',
    embedding:     'Vectorizing your question…',
    memory_search: 'Searching memory…',
    memory_rerank: 'Re-ranking the sources…',
    compiling:     'Compiling context…',
    inference:     'Thinking…',
    model_load:    'Loading the model…',
    inferring:     'Thinking…',
  },
  es: {
    scope_pick:    'Eligiendo las bóvedas…',
    reformulating: 'Reformulando la consulta…',
    web_search:    'Buscando en la web…',
    web_reading:   'Leyendo páginas…',
    embedding:     'Vectorizando tu pregunta…',
    memory_search: 'Buscando en memoria…',
    memory_rerank: 'Reordenando las fuentes…',
    compiling:     'Compilando el contexto…',
    inference:     'Pensando…',
    model_load:    'Cargando el modelo…',
    inferring:     'Pensando…',
  },
};

/**
 * Generates a unique conversation ID.
 *
 * @returns A `conv-<timestamp>-<random>` identifier
 */
export function genConvId(): string {
  return `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Finds the "Notes" vault in a vault list (by name or id containing "note").
 *
 * @param vaultList - Vault entries known to the chat widget
 * @returns The notes vault entry, or undefined if none matches
 */
export function findNotesVault(vaultList: ChatVaultEntry[]): ChatVaultEntry | undefined {
  return vaultList.find(v => v.name.toLowerCase().includes('note') || v.id.toLowerCase().includes('note'));
}

/**
 * The widest a line of conversation runs when the chat fills the screen, px.
 * Shared by the message list and the composer so both edges line up.
 */
export const WIDE_READING_PX = 860;

/**
 * The sources behind the version of an answer the reader is looking at. A
 * message carries two answers when the notes vault is in play (current / alt
 * tab), and each tab has its own sources: showing the other tab's list under
 * this text would credit memory it never read.
 */
export function displayedSourcesOf(msg: Message, notesVaultId: string | undefined): RagSource[] | undefined {
  const isCurrentNotes = msg.ragScope?.vaultId === notesVaultId;
  const activeTabName = msg.activeTab === 'alt'
    ? (isCurrentNotes ? 'global' : 'notes')
    : (isCurrentNotes ? 'notes' : 'global');
  return activeTabName === 'global'
    ? (isCurrentNotes ? msg.altRagSources : msg.ragSources)
    : (isCurrentNotes ? msg.ragSources : msg.altRagSources);
}

/**
 * Which answer the full-screen side panel describes: the one the reader
 * picked, while it is still an answer of this conversation, else the latest
 * answer that follows a question (the greeting answers nothing). `null` when
 * the conversation has no such answer yet.
 */
export function sideAnswerIndex(messages: Message[], picked: number | null): number | null {
  const isAnswer = (i: number) =>
    messages[i]?.role === 'mnemosyne' && messages.slice(0, i).some(m => m.role === 'user');
  if (picked !== null && isAnswer(picked)) return picked;
  for (let i = messages.length - 1; i >= 0; i--) if (isAnswer(i)) return i;
  return null;
}

/**
 * A vault's human name from whatever key a line carries (slug, name, or the
 * workspaceId of an unmounted scoped vault). Never lossy: an unknown key
 * falls back to itself rather than disappearing.
 */
export function vaultLabelFrom(vaultList: ChatVaultEntry[]): (key: string) => string {
  const byKey = new Map<string, string>();
  for (const v of vaultList) {
    if (v.slug && v.name) byKey.set(v.slug, v.name);
    if (v.name) byKey.set(v.name, v.name);
    if (v.id && v.name) byKey.set(v.id, v.name);
  }
  return (key: string) => byKey.get(key) ?? key;
}

/** A refusal's `creditBlock` field, spread into the message that says it (nothing when buying would not help). */
export function creditBlockField(reason: 'no_account' | 'exhausted' | null): Pick<Message, 'creditBlock'> {
  return reason ? { creditBlock: { reason } } : {};
}

/** Whether the credit doors show under this bubble: for the tab shown, once the answer has ended. */
export function showsCreditDoors(msg: Message): boolean {
  const block = msg.activeTab === 'alt' ? msg.altCreditBlock : msg.creditBlock;
  return !!block && !msg.streaming && !msg.isGeneratingAlt;
}
