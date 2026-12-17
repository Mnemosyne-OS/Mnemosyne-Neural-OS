// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatArchiver.test.ts — verbal markdown archiving: request detection,
 * slug/folder resolution, and the end-to-end write into vault notes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { detectCreateDocRequest, slugify, resolveArchiveFolder, runArchiver, extractExplicitFolder, extractTargetFilename } from './chatArchiver';

// Same passthrough-with-vars convention as ChatScopePill.test.tsx / TaskPlanDialog.test.tsx.
const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${Object.values(params).join(',')}` : key;

describe('detectCreateDocRequest', () => {
  it('detects French creation requests', () => {
    expect(detectCreateDocRequest('crée un fichier md sur les vaults').matches).toBe(true);
    expect(detectCreateDocRequest('génère un document markdown').matches).toBe(true);
  });

  it('detects English creation requests', () => {
    expect(detectCreateDocRequest('create a markdown file about X').matches).toBe(true);
    expect(detectCreateDocRequest('write the docs in md please').matches).toBe(true);
  });

  it('flags multi-file requests', () => {
    expect(detectCreateDocRequest('crée plusieurs fichiers md').isMulti).toBe(true);
  });

  it('ignores normal conversation', () => {
    expect(detectCreateDocRequest('explique-moi le pulse router').matches).toBe(false);
    expect(detectCreateDocRequest('hello, how are you?').matches).toBe(false);
  });

  it('detects update/modify requests and flags isUpdate', () => {
    const r = detectCreateDocRequest('met a jour ce fichier md avec la logique de triple valeur');
    expect(r.matches).toBe(true);
    expect(r.isUpdate).toBe(true);
    expect(detectCreateDocRequest('modifie le document md').isUpdate).toBe(true);
  });

  it('create requests are not flagged as update', () => {
    expect(detectCreateDocRequest('crée un fichier md sur les vaults').isUpdate).toBe(false);
  });
});

describe('slugify', () => {
  it('strips accents and special characters, kebab-cases', () => {
    expect(slugify('Référence Complète: IPC & Réseau!')).toBe('reference-complete-ipc-reseau');
  });

  it('caps the slug at 50 characters', () => {
    expect(slugify('a'.repeat(80)).length).toBeLessThanOrEqual(50);
  });
});

describe('extractExplicitFolder', () => {
  it('captures a folder named after a colon', () => {
    expect(extractExplicitFolder('crée le md dans un repertoire de mes notes: Agriculture')).toBe('Agriculture');
  });
  it('captures a folder named after the keyword (no colon)', () => {
    expect(extractExplicitFolder('write it in the folder Reports')).toBe('Reports');
    expect(extractExplicitFolder('mets-le dans le dossier Veille')).toBe('Veille');
  });
  it('returns null without a folder keyword', () => {
    expect(extractExplicitFolder('crée un md sur le pulse router')).toBeNull();
  });
});

describe('extractTargetFilename', () => {
  it('captures an explicit .md filename from the request', () => {
    expect(extractTargetFilename('met à jour raa-10-protocole-agri-fi.md avec la triple valeur')).toBe('raa-10-protocole-agri-fi.md');
    expect(extractTargetFilename('update Projet_RAA_1.0_Agri-Fi.md please')).toBe('Projet_RAA_1.0_Agri-Fi.md');
  });
  it('returns null when no .md filename is named', () => {
    expect(extractTargetFilename('met a jour ce fichier md')).toBeNull();
    expect(extractTargetFilename('crée un doc markdown')).toBeNull();
  });
});

describe('resolveArchiveFolder', () => {
  const base = 'C:/vault/notes';

  it.each([
    ['architecture du composant API', 'notes/concepts'],
    ['résumé de la session de discussion', 'notes/sessions'],
    ['guide utilisateur du mode d emploi', 'notes/user-guides'],
    ['analyse scientific research', 'notes/research'],
    ['poème du matin', 'notes'],
  ])('routes "%s" → %s', (query, expected) => {
    expect(resolveArchiveFolder(base, '', query).relativePath).toBe(expected);
  });

  it('honors an explicitly-named folder over keyword routing', () => {
    const r = resolveArchiveFolder(base, '', 'crée le md dans un repertoire de mes notes: Agriculture');
    expect(r.relativePath).toBe('notes/agriculture');
    expect(r.absolutePath).toBe('C:/vault/notes/agriculture');
  });
});

describe('runArchiver', () => {
  beforeEach(() => {
    // Reset call counters leaked from previous tests, keep implementations.
    (window.mnemo.vault.getConfig as ReturnType<typeof vi.fn>).mockClear().mockResolvedValue({ rootPath: 'C:/vault' });
    (window.mnemo.dialog.mkdir as ReturnType<typeof vi.fn>).mockClear().mockResolvedValue({ success: true });
    (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mockClear().mockResolvedValue({ success: true });
  });

  it('extracts a fenced markdown block and writes it under the resolved folder', async () => {
    // "spec" keyword routes the document into notes/concepts (resolveArchiveFolder).
    const response = 'Voilà :\n```markdown\n# Spec du Pulse Router\n\nContenu.\n```\nDone.';
    const report = await runArchiver('crée un fichier md avec la spec', response, t);

    expect(window.mnemo.dialog.writeFile).toHaveBeenCalledOnce();
    const [path, content] = (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0] ?? [];
    expect(path).toBe('C:/vault/notes/concepts/spec-du-pulse-router.md');
    expect(content).toContain('# Spec du Pulse Router');
    // The report is written straight into the chat bubble — must go through i18n,
    // not a hardcoded English string, unlike every other string in this cluster.
    expect(report).toContain('chat.archiveReportHeader');
  });

  it('falls back to a raw H1 document when there is no code fence', async () => {
    const report = await runArchiver('crée un doc md', '# Titre Direct\n\nBody text.', t);
    expect(window.mnemo.dialog.writeFile).toHaveBeenCalledOnce();
    expect(report).toContain('chat.archiveArchived');
  });

  it('returns an empty report when nothing looks like markdown', async () => {
    const report = await runArchiver('crée un doc md', 'Just a plain answer, no doc.', t);
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    expect(report).toBe('');
  });

  it('does NOT archive a conversational reply that merely contains a "---" separator', async () => {
    const reply = 'Voici mon analyse.\n\n---\n\n### [VISIONARY MODE]\nPas un vrai document, juste de la prose.';
    const report = await runArchiver('explique le lien entre primes et diapason', reply, t);
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    expect(report).toBe('');
  });

  it('reports per-file errors without throwing, the underlying error text preserved', async () => {
    (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'EACCES' });
    const report = await runArchiver('crée un doc md', '```md\n# T\nx\n```', t);
    expect(report).toContain('chat.archiveErrorLabel');
    expect(report).toContain('chat.archiveErrorMessage');
    expect(report, 'the real error text must survive translation, not just the key').toContain('EACCES');
  });

  it('an update overwrites the LAST archived note instead of a new path', async () => {
    localStorage.setItem('mnemo:last-archived-note', 'C:/vault/notes/raa-landing/raa.md');
    (window.mnemo.dialog.readFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true, content: '# RAA' });
    const report = await runArchiver('met a jour ce fichier md', '```markdown\n# RAA\n\nNow with triple value.\n```', t);
    const [path] = (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0] ?? [];
    expect(path).toBe('C:/vault/notes/raa-landing/raa.md');
    expect(report).toContain('chat.archiveUpdated');
    localStorage.removeItem('mnemo:last-archived-note');
  });

  it('targets an explicitly-named existing file (find in tree + overwrite)', async () => {
    (window.mnemo.dialog.readDir as ReturnType<typeof vi.fn>).mockImplementation(async (dir: string) => {
      if (dir === 'C:/vault/notes') return { success: true, files: [{ name: 'raa-landing', isDirectory: true, path: 'C:/vault/notes/raa-landing' }] };
      if (dir === 'C:/vault/notes/raa-landing') return { success: true, files: [{ name: 'raa-10.md', isDirectory: false, path: 'C:/vault/notes/raa-landing/raa-10.md' }] };
      return { success: true, files: [] };
    });
    const report = await runArchiver('met à jour raa-10.md avec la triple valeur', '```markdown\n# RAA\n\nwith triple value\n```', t);
    const [path] = (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0] ?? [];
    expect(path).toBe('C:/vault/notes/raa-landing/raa-10.md');
    expect(report).toContain('chat.archiveUpdated');
  });

  it('does NOT resurrect a deleted last note (falls back to a fresh path)', async () => {
    localStorage.setItem('mnemo:last-archived-note', 'C:/vault/notes/raa-landing/gone.md');
    (window.mnemo.dialog.readFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'ENOENT' });
    await runArchiver('met a jour ce fichier md', '```markdown\n# Fresh Doc\n\nbody\n```', t);
    const [path] = (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0] ?? [];
    expect(path).not.toBe('C:/vault/notes/raa-landing/gone.md');
    expect(path).toContain('fresh-doc.md');
    expect(localStorage.getItem('mnemo:last-archived-note')).not.toBe('C:/vault/notes/raa-landing/gone.md');
  });
});
