// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * userTemplates — dashboards the human saved from their own windows (doc 131
 * lot 2), next to the five the library ships (doc 130 lot 5).
 *
 * A saved template carries NO data and NO folder: a window's spec is turned
 * into roles — each column it names becomes a role the human NAMES — and its
 * source is dropped. Placing it later goes through the library's three steps
 * (which folder, which column plays which role) and through main's checks,
 * exactly like a shipped template.
 *
 * 🚨 A role's KIND is measured, not guessed from the name: the library vetoes
 * a column whose values are not of the role's kind, so a « Total » kept as
 * text would never match a numeric column again. The kind comes from the
 * folder's inspection; only a column the inspection did not see falls back to
 * how the spec USES it (a date field is a date, a measured field a number).
 *
 * Stored in this window's localStorage (one list, notified to every reader).
 * ⚠️ Per machine and per profile: publishing to the Hub (doc 130 lot 6) is
 * what makes a template travel.
 *
 * @module lib/userTemplates
 */
import { useSyncExternalStore } from 'react';
import type { DataTemplate, RoleKind } from '../../../shared/widgets/dataWidget/dataWidgetTemplates';

export const USER_TEMPLATES_KEY = 'mnemo.dataWidget.userTemplates';
export const USER_TEMPLATE_PREFIX = 'user-';
export const MAX_USER_TEMPLATES = 50;
export const MAX_TEMPLATE_WIDGETS = 24;
export const MAX_TEMPLATE_NAME = 60;
export const MAX_ROLE_LABEL = 40;

export interface UserRole {
  id: string;
  /** What the human called it (« Montant TTC », « Pièce »). */
  label: string;
  kind: RoleKind;
  required: boolean;
  /** Folded column names this role was made from: the next folder's guess starts there. */
  synonyms: string[];
}

export interface UserTemplateWidget {
  key: string;
  title: string;
  /** The spec without version/title/source, every column replaced by `$<roleId>`. */
  spec: Record<string, unknown>;
}

export interface UserTemplate {
  id: string;
  name: string;
  icon: string;
  createdAt: string;
  roles: UserRole[];
  widgets: UserTemplateWidget[];
}

export function foldName(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// ── Which columns a spec names, and how ────────────────────────────────────

type Spec = Record<string, unknown>;
const isObj = (v: unknown): v is Spec => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Every column a spec names, in reading order, each once. */
export function columnsOf(spec: unknown): string[] {
  if (!isObj(spec)) return [];
  const out: string[] = [];
  const add = (v: unknown) => { const s = str(v); if (s && !out.includes(s)) out.push(s); };
  if (Array.isArray(spec['fields'])) spec['fields'].forEach(add);
  if (isObj(spec['measure'])) add(spec['measure']['field']);
  add(spec['dateField']);
  add(spec['groupBy']);
  if (isObj(spec['sortBy'])) add(spec['sortBy']['field']);
  if (Array.isArray(spec['where'])) for (const w of spec['where']) if (isObj(w)) add(w['field']);
  return out;
}

/** How the spec uses a column, when nothing measured it: date field → date, measured → number. */
export function kindFromUse(spec: unknown, column: string): RoleKind {
  if (!isObj(spec)) return 'text';
  if (spec['dateField'] === column) return 'date';
  if (isObj(spec['measure']) && spec['measure']['field'] === column) return 'number';
  return 'text';
}

/** The kind most of a column's values have, as the folder inspection counted them; null when unseen. */
export function kindFromValues(kinds: { date: number; number: number; text: number } | undefined): RoleKind | null {
  if (!kinds) return null;
  const total = kinds.date + kinds.number + kinds.text;
  if (total === 0) return null;
  if (kinds.date / total >= 0.6) return 'date';
  if (kinds.number / total >= 0.6) return 'number';
  return 'text';
}

/** The spec with every column replaced by its role, and version/title/source dropped. */
export function templatize(spec: Spec, roleOf: Readonly<Record<string, string>>): Spec {
  const role = (v: unknown): unknown => {
    const s = str(v);
    return s && roleOf[s] ? `$${roleOf[s]}` : v;
  };
  const out: Spec = {};
  for (const [k, v] of Object.entries(spec)) {
    if (k === 'version' || k === 'title' || k === 'source') continue;
    if (k === 'fields' && Array.isArray(v)) out[k] = v.map(role);
    else if ((k === 'dateField' || k === 'groupBy')) out[k] = role(v);
    else if ((k === 'measure' || k === 'sortBy') && isObj(v)) out[k] = { ...v, ...('field' in v ? { field: role(v['field']) } : {}) };
    else if (k === 'where' && Array.isArray(v)) out[k] = v.map((w) => (isObj(w) ? { ...w, field: role(w['field']) } : w));
    else out[k] = v;
  }
  return out;
}

/**
 * A value the library's substitution would take for a role (it replaces EVERY
 * string starting with `$`): a `where` value like « $5 » cannot be saved.
 */
export function hasDollarValue(spec: unknown): boolean {
  if (!isObj(spec) || !Array.isArray(spec['where'])) return false;
  return spec['where'].some((w) => isObj(w) && typeof w['value'] === 'string' && w['value'].startsWith('$'));
}

// ── Building ────────────────────────────────────────────────────────────────

/** One column of the window, as the human settled it in the form. */
export interface ColumnChoice {
  column: string;
  /** An existing role of the target template, or null = a new role named `label`. */
  roleId: string | null;
  label: string;
  kind: RoleKind;
  required: boolean;
}

const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/**
 * Adds a window to a template (a new one when `base` is null). Returns the
 * template, or the reason it cannot be built — never a half template.
 */
export function addWindow(
  base: UserTemplate | null,
  input: { name: string; icon: string; title: string; spec: unknown; columns: ColumnChoice[] },
): { ok: true; template: UserTemplate } | { ok: false; error: string } {
  if (!isObj(input.spec)) return { ok: false, error: 'NO_SPEC' };
  if (hasDollarValue(input.spec)) return { ok: false, error: 'DOLLAR_VALUE' };
  const name = (base ? base.name : input.name).trim().slice(0, MAX_TEMPLATE_NAME);
  if (!name) return { ok: false, error: 'NO_NAME' };
  const tpl: UserTemplate = base
    ? { ...base, roles: base.roles.map((r) => ({ ...r, synonyms: [...r.synonyms] })), widgets: [...base.widgets] }
    : { id: `${USER_TEMPLATE_PREFIX}${newId()}`, name, icon: input.icon.trim().slice(0, 4) || '📊', createdAt: new Date().toISOString(), roles: [], widgets: [] };
  if (tpl.widgets.length >= MAX_TEMPLATE_WIDGETS) return { ok: false, error: 'TOO_MANY_WIDGETS' };

  const roleOf: Record<string, string> = {};
  for (const c of input.columns) {
    const label = c.label.trim().slice(0, MAX_ROLE_LABEL);
    let role = c.roleId ? tpl.roles.find((r) => r.id === c.roleId) : undefined;
    if (c.roleId && !role) return { ok: false, error: 'UNKNOWN_ROLE' };
    if (!role) {
      if (!label) return { ok: false, error: 'NO_ROLE_LABEL' };
      const fresh = { id: `r${tpl.roles.length + 1}`, label, kind: c.kind, required: c.required, synonyms: [] };
      while (tpl.roles.some((r) => r.id === fresh.id)) fresh.id = `${fresh.id}x`;
      tpl.roles.push(fresh);
      role = fresh;
    }
    const folded = foldName(c.column);
    if (folded && !role.synonyms.includes(folded)) role.synonyms.push(folded);
    roleOf[c.column] = role.id;
  }
  const missing = columnsOf(input.spec).filter((c) => !roleOf[c]);
  if (missing.length) return { ok: false, error: `UNMAPPED_COLUMN: ${missing.join(', ')}` };

  tpl.widgets.push({ key: `w${tpl.widgets.length + 1}`, title: input.title.trim().slice(0, 80) || name, spec: templatize(input.spec, roleOf) });
  return { ok: true, template: tpl };
}

/** The shape the library places: a DataTemplate plus the titles it cannot look up in a locale. */
export function toDataTemplate(u: UserTemplate): { template: DataTemplate; title: (key: string) => string; roleLabel: (id: string) => string } {
  const titles = new Map(u.widgets.map((w) => [`dataWidget.tpl.${u.id}.w.${w.key}`, w.title]));
  const labels = new Map(u.roles.map((r) => [r.id, r.label]));
  return {
    template: {
      id: u.id,
      icon: u.icon,
      roles: u.roles.map((r) => ({ id: r.id, kind: r.kind, required: r.required, synonyms: r.synonyms })),
      widgets: u.widgets.map((w) => ({ key: w.key, spec: w.spec })),
    },
    title: (key) => titles.get(key) ?? key,
    roleLabel: (id) => labels.get(id) ?? id,
  };
}

// ── The stored list ─────────────────────────────────────────────────────────

const KINDS: readonly RoleKind[] = ['date', 'number', 'text'];

/** Keeps only what a template can be: a hand-edited or older entry never reaches the library half-formed. */
export function parseUserTemplates(raw: unknown): UserTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: UserTemplate[] = [];
  for (const t of raw) {
    if (!isObj(t) || typeof t['id'] !== 'string' || !t['id'].startsWith(USER_TEMPLATE_PREFIX)) continue;
    if (typeof t['name'] !== 'string' || !t['name'].trim()) continue;
    if (!Array.isArray(t['roles']) || !Array.isArray(t['widgets']) || t['widgets'].length === 0) continue;
    const roles = t['roles'].filter((r): r is Spec => isObj(r) && typeof r['id'] === 'string' && typeof r['label'] === 'string'
      && KINDS.includes(r['kind'] as RoleKind) && typeof r['required'] === 'boolean' && Array.isArray(r['synonyms']))
      .map((r) => ({ id: r['id'] as string, label: r['label'] as string, kind: r['kind'] as RoleKind, required: r['required'] as boolean,
        synonyms: (r['synonyms'] as unknown[]).filter((s): s is string => typeof s === 'string') }));
    if (roles.length !== t['roles'].length) continue;
    const widgets = t['widgets'].filter((w): w is Spec => isObj(w) && typeof w['key'] === 'string' && typeof w['title'] === 'string' && isObj(w['spec']))
      .map((w) => ({ key: w['key'] as string, title: w['title'] as string, spec: w['spec'] as Spec }));
    if (widgets.length !== t['widgets'].length) continue;
    out.push({ id: t['id'], name: t['name'], icon: typeof t['icon'] === 'string' ? t['icon'] : '📊',
      createdAt: typeof t['createdAt'] === 'string' ? t['createdAt'] : '', roles, widgets });
    if (out.length >= MAX_USER_TEMPLATES) break;
  }
  return out;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let current: UserTemplate[] | null = null;

function readStored(): UserTemplate[] {
  try {
    const raw = localStorage.getItem(USER_TEMPLATES_KEY);
    return raw ? parseUserTemplates(JSON.parse(raw)) : [];
  } catch (err) {
    console.error('[userTemplates] could not read the saved templates:', err);
    return [];
  }
}

export function getUserTemplates(): UserTemplate[] {
  if (current === null) current = readStored();
  return current;
}

export function subscribeUserTemplates(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Writes the list; false when the write was refused (the caller SAYS it, the list is unchanged). */
function write(next: UserTemplate[]): boolean {
  try {
    localStorage.setItem(USER_TEMPLATES_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('[userTemplates] could not save the templates:', err);
    return false;
  }
  current = next;
  for (const l of listeners) l();
  return true;
}

/** Adds or replaces a template (by id). */
export function saveUserTemplate(t: UserTemplate): { ok: true } | { ok: false; error: string } {
  const list = getUserTemplates();
  const exists = list.some((x) => x.id === t.id);
  if (!exists && list.length >= MAX_USER_TEMPLATES) return { ok: false, error: 'TOO_MANY_TEMPLATES' };
  const next = exists ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t];
  return write(next) ? { ok: true } : { ok: false, error: 'WRITE_FAILED' };
}

export function deleteUserTemplate(id: string): boolean {
  return write(getUserTemplates().filter((t) => t.id !== id));
}

export function useUserTemplates(): UserTemplate[] {
  return useSyncExternalStore(subscribeUserTemplates, getUserTemplates, getUserTemplates);
}

/** Tests only. */
export function __resetUserTemplates(): void {
  current = null;
  listeners.clear();
}
