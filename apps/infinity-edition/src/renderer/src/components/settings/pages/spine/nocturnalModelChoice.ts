// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * nocturnalModelChoice.ts — which models the night sorter's picker lists, and
 * which one it offers to download (doc 43 §8).
 *
 * The field used to be free text for an Ollama tag, so the models the person
 * had already downloaded in the app could not name anything. The picker now
 * lists those, and keeps the Ollama road for whoever was on it.
 *
 * Pure on purpose (no React, no IPC): `getRegistry` and `getInstalled` answer
 * `unknown[]`, and every rule below is a claim about what a person sees.
 *
 * ⛔ No model id is written here (modelCatalogDrift): the offer is DERIVED from
 * the catalogue the app ships, so a catalogue change moves it.
 *
 * @module settings/pages/spine/nocturnalModelChoice
 */
import { fitsMachine } from '../../api/localModelFilter';

/** A chat model of the app's catalogue, as the picker needs it. */
export interface LocalChatModel {
  id: string;
  label: string;
  /** Download size; null when the catalogue entry carries none (a custom model). */
  sizeBytes: number | null;
  minRamGb: number | null;
  tags: string[];
}

/** What the saved value is, read against the catalogue and the disk. */
export type SavedModel =
  | { kind: 'none' }
  /** A downloaded model of the app. */
  | { kind: 'local'; id: string }
  /** A model of the catalogue whose file is not on disk (deleted since it was chosen). */
  | { kind: 'missing'; id: string; label: string }
  /** Anything else: an Ollama tag, the road this field had first. */
  | { kind: 'ollama'; tag: string };

export interface ModelChoice {
  /** Downloaded chat models, catalogue order. */
  installed: LocalChatModel[];
  saved: SavedModel;
  /** The model to offer for download, or null when none is offered. */
  offer: LocalChatModel | null;
}

/** Reads one catalogue entry defensively; null when it is not a chat model. */
export function chatModelOf(raw: unknown): LocalChatModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || r.task !== 'chat') return null;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  return {
    id: r.id,
    label: typeof r.label === 'string' && r.label.trim() ? r.label : r.id,
    sizeBytes: num(r.sizeBytes),
    minRamGb: num(r.minRamGb),
    tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string') : [],
  };
}

function idOf(raw: unknown): string | null {
  return raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string'
    ? (raw as { id: string }).id
    : null;
}

/**
 * The model to propose when nothing is on disk: the lightest one the catalogue
 * RECOMMENDS that this machine can host. Naming a group is a few words, so a
 * model that reasons before answering, a code model or a superseded one is
 * never the offer. RAM unknown keeps a model in (an unknown is not « too
 * heavy », localModelFilter's rule).
 */
function lightestRecommended(models: LocalChatModel[], totalRamGb: number | null): LocalChatModel | null {
  const fit = models.filter(m =>
    m.tags.includes('recommended')
    && !m.tags.some(t => t === 'code' || t === 'legacy' || t === 'reasoning')
    && m.sizeBytes !== null
    && (m.minRamGb === null || fitsMachine(m.minRamGb, totalRamGb) !== false));
  fit.sort((a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0));
  return fit[0] ?? null;
}

export function nocturnalModelChoice(input: {
  registry: unknown[];
  installed: unknown[];
  saved: string;
  totalRamGb: number | null;
}): ModelChoice {
  const catalogue = input.registry.map(chatModelOf).filter((m): m is LocalChatModel => m !== null);
  const onDisk = new Set(input.installed.map(idOf).filter((id): id is string => id !== null));
  const installed = catalogue.filter(m => onDisk.has(m.id));

  const value = input.saved.trim();
  const known = catalogue.find(m => m.id === value);
  const saved: SavedModel = !value
    ? { kind: 'none' }
    : known
      ? (onDisk.has(value) ? { kind: 'local', id: value } : { kind: 'missing', id: value, label: known.label })
      : { kind: 'ollama', tag: value };

  // A chosen model whose file went away is offered back as itself; otherwise
  // the offer only appears when no chat model is on disk at all.
  const offer = saved.kind === 'missing'
    ? (known ?? null)
    : installed.length === 0 ? lightestRecommended(catalogue, input.totalRamGb) : null;

  return { installed, saved, offer };
}
