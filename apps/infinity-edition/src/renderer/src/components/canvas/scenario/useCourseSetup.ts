// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCourseSetup — what the scenario knows about her courses: the COURS vault
 * and its subjects, the vaults that already read folders, and the course root
 * (doc 164 §5.0, lot 2). Read once when the panel opens, and again when she
 * asks for it after a failed read (`reload`). A pick updates the root in place.
 *
 * Read only for a scenario that files (`enabled`): a pack that only plans
 * never scans the vault tree for nothing.
 *
 * 🎭 Three states, never two: `loading`, `error` (the tree or the receipts
 * could not be read: never « no COURS yet », which would create a second one),
 * and `ready`.
 *
 * The root: the one she picked (kept by main), else the folder her subject
 * folders already share, else none, and the plan asks her to pick one. Picking
 * is refused, with the vault named, when the folder is inside the memory's own
 * folder or inside a folder another vault reads (`rootProblem`).
 *
 * @module components/canvas/scenario/useCourseSetup
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { courseRootFrom, readCourseSnapshot, rootProblem, type CourseSnapshot, type RootProblem } from '../../../lib/scenarios/courseVaults';

export type CourseSetup =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | {
    status: 'ready';
    snapshot: CourseSnapshot;
    root: string | null;
    /** A root was picked and its folder is gone. */
    rootGone: boolean;
    /** False when the receipts file does not parse: nothing can move. */
    receiptsReadable: boolean;
  };

export type PickOutcome = 'picked' | 'cancelled' | RootProblem | { code: 'failed'; error: string };

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Her courses as the scenario sees them, with a retry and the folder pick. */
export function useCourseSetup({ enabled }: { enabled: boolean }): {
  setup: CourseSetup;
  reload: () => void;
  pickRoot: (title: string) => Promise<PickOutcome>;
} {
  const [setup, setSetup] = useState<CourseSetup>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const pickingRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setSetup({ status: 'loading' });
    void (async () => {
      try {
        const [snapshot, list] = await Promise.all([
          readCourseSnapshot(),
          withIpcTimeout(window.mnemo.scenario.filing({ op: 'list' }), 'scenario.filing.list'),
        ]);
        if (!list.success) throw new Error(list.error);
        const root = list.data.courseRoot ?? courseRootFrom(snapshot.course.subjects);
        if (!cancelled) {
          setSetup({ status: 'ready', snapshot, root, rootGone: list.data.courseRootGone && root === null, receiptsReadable: list.data.readable });
        }
      } catch (err) {
        console.error('[scenario] could not read the courses:', err);
        if (!cancelled) setSetup({ status: 'error', error: errorText(err) });
      }
    })();
    return () => { cancelled = true; };
  }, [enabled, tick]);

  const reload = useCallback(() => setTick(n => n + 1), []);

  // The OS dialog stays open as long as she reads her folders: a latch, never a deadline.
  // Main opens it (`pickRoot`) and keeps only its answer: a root named any other way is refused.
  const pickRoot = useCallback(async (title: string): Promise<PickOutcome> => {
    if (pickingRef.current || setup.status !== 'ready') return 'cancelled';
    pickingRef.current = true;
    try {
      const asked = await window.mnemo.scenario.filing({ op: 'pickRoot', title });
      if (!asked.success) return { code: 'failed', error: asked.error };
      const picked = asked.data.path;
      if (!picked) return 'cancelled';
      const problem = rootProblem(picked, setup.snapshot.workspaceRoot, setup.snapshot.others);
      if (problem) return problem;
      const saved = await withIpcTimeout(window.mnemo.scenario.filing({ op: 'setRoot', path: picked }), 'scenario.filing.setRoot');
      if (!saved.success) return { code: 'failed', error: saved.error };
      if (aliveRef.current) {
        const root = saved.data.courseRoot;
        setSetup(prev => (prev.status === 'ready' ? { ...prev, root, rootGone: false } : prev));
      }
      return 'picked';
    } catch (err) {
      console.error('[scenario] picking the course folder failed:', err);
      return { code: 'failed', error: errorText(err) };
    } finally {
      pickingRef.current = false;
    }
  }, [setup]);

  return { setup, reload, pickRoot };
}
