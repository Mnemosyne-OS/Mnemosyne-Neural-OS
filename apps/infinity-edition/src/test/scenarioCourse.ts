// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Test helper: a machine with a COURS vault (one subject, Stats), a course
 * root, and a main that moves files and keeps receipts in memory (doc 164 §5).
 * `seedCourse()` installs it on the shared `window.mnemo` mock and returns the
 * spies plus a `restore()` for afterEach.
 */
import { vi } from 'vitest';
import { mockMnemo } from './setup';

export const COURSE_ROOT = 'D:\\Cours';
export const WORKSPACE = 'C:\\ws';

type Req = { op: string; files?: string[]; destDir?: string; receiptId?: string | null; path?: string; root?: string; name?: string; title?: string };

export function seedCourse(opts: { root?: string | null; readable?: boolean } = {}) {
  const original = {
    filing: mockMnemo.scenario.filing,
    scanTree: mockMnemo.vault.scanTree,
    getConfig: mockMnemo.vault.getConfig,
    create: mockMnemo.vault.create,
    setDocWatch: mockMnemo.vault.setDocWatch,
    mkdir: mockMnemo.dialog.mkdir,
  };
  const root = opts.root === undefined ? COURSE_ROOT : opts.root;
  const moves: Array<{ files: string[]; destDir: string; receiptId: string | null }> = [];
  /** What main's folder dialog answers (`pickRoot`); null = she cancels. */
  let dialogAnswer: string | null = null;
  // Typed loosely so a test can answer any op its own way (mockImplementation).
  const filing = vi.fn<(req: Req) => Promise<unknown>>(async (req: Req) => {
    switch (req.op) {
      case 'list':
        return { success: true, data: { readable: opts.readable ?? true, courseRoot: root, courseRootGone: false, receipts: [] } };
      case 'pickRoot':
        return { success: true, data: { path: dialogAnswer } };
      case 'setRoot':
        return { success: true, data: { courseRoot: req.path } };
      case 'move':
        moves.push({ files: req.files ?? [], destDir: req.destDir ?? '', receiptId: req.receiptId ?? null });
        return {
          success: true,
          data: {
            receiptId: req.receiptId ?? 'r1',
            moved: (req.files ?? []).map(f => ({ from: f, to: `${req.destDir}\\${f.split('\\').pop()}` })),
            left: [],
            cloud: 'checked',
          },
        };
      case 'undo':
        return { success: true, data: { back: [], gone: [], failed: [], complete: true } };
      case 'makeFolder':
        return { success: true, data: { path: `${req.root}\\${req.name}` } };
      case 'openRoot':
        return { success: true, data: { path: req.path } };
      default:
        return { success: false, error: 'BAD_OP' };
    }
  });
  const create = vi.fn(async (o: { displayName: string }) => ({
    success: true,
    manifest: { id: o.displayName.toLowerCase(), displayName: o.displayName, absolutePath: `${WORKSPACE}\\cours\\${o.displayName.toLowerCase()}`, type: 'RESEARCH' },
  }));
  mockMnemo.scenario.filing = filing;
  mockMnemo.vault.getConfig = vi.fn().mockResolvedValue({ rootPath: WORKSPACE });
  const tree = vi.fn().mockResolvedValue({
    success: true,
    nodes: [{
      manifest: { id: 'cours', displayName: 'COURS', absolutePath: `${WORKSPACE}\\cours`, docWatchTargets: [] },
      children: [{
        manifest: { id: 'stats', displayName: 'Stats', absolutePath: `${WORKSPACE}\\cours\\stats`, docWatchTargets: [{ path: `${COURSE_ROOT}\\Stats`, enabled: true }] },
        children: [],
      }],
    }],
  });
  mockMnemo.vault.scanTree = tree;
  mockMnemo.vault.create = create;
  mockMnemo.vault.setDocWatch = vi.fn().mockResolvedValue({ success: true });
  mockMnemo.dialog.mkdir = vi.fn().mockResolvedValue({ success: true });
  return {
    filing, create, moves, tree,
    /** Sets what main's folder dialog will answer to the next `pickRoot`. */
    answerDialog(folder: string | null) { dialogAnswer = folder; },
    restore() {
      mockMnemo.scenario.filing = original.filing;
      mockMnemo.vault.scanTree = original.scanTree;
      mockMnemo.vault.getConfig = original.getConfig;
      mockMnemo.vault.create = original.create;
      mockMnemo.vault.setDocWatch = original.setDocWatch;
      mockMnemo.dialog.mkdir = original.mkdir;
    },
  };
}
