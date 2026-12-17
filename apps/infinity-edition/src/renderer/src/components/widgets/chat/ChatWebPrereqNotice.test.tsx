// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatWebPrereqNotice.test.tsx — the stale-probe race: check() closes over
 * active/provider and re-runs on every change, but the OLD in-flight probe
 * was never cancelled. If it resolved AFTER a newer, faster check (e.g. the
 * user flips web search off — which resolves instantly via the early return
 * — right after flipping it on, which has to await a slow Docker probe), the
 * stale result used to land last and silently overwrite the fresh one: the
 * Docker warning could reappear right after a newer check had just cleared
 * it, or vice versa.
 *
 * Had zero coverage before this file.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { ChatWebPrereqNotice } from './ChatWebPrereqNotice';

const { probeSearxngStatus, invalidateWebPrereqCache } = vi.hoisted(() => ({
  probeSearxngStatus: vi.fn(),
  invalidateWebPrereqCache: vi.fn(),
}));

vi.mock('./webPrereq', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./webPrereq')>();
  return { ...actual, probeSearxngStatus, invalidateWebPrereqCache };
});

const t = (k: string) => k;
const DOCKER_STOPPED = { docker: 'no-daemon' as const, container: 'absent' as const };

describe('🚨 a slower OLDER probe must not overwrite a faster NEWER verdict', () => {
  it('turning web search off right after on: the stale ON-probe does not resurrect the warning', async () => {
    let resolveFirstProbe!: (v: typeof DOCKER_STOPPED) => void;
    probeSearxngStatus.mockReturnValueOnce(new Promise((res) => { resolveFirstProbe = res; }));

    const { rerender } = render(<ChatWebPrereqNotice t={t} active={true} provider="searxng" />);
    // First check() is now in flight, awaiting the Docker probe.

    // The user turns web search off — a NEW check() fires, which resolves
    // SYNCHRONOUSLY (the `!active` early return needs no probe at all) and
    // sets verdict back to 'ok' before the first probe ever settles.
    await act(async () => { rerender(<ChatWebPrereqNotice t={t} active={false} provider="searxng" />); });

    // NOW the first (stale) probe resolves, with a status that would render
    // the Docker-stopped warning. Wrapped in act() so React actually commits
    // whatever setVerdict call this triggers before the assertion runs —
    // otherwise a still-buggy overwrite could land AFTER the check below and
    // this test would pass for the wrong reason.
    await act(async () => { resolveFirstProbe(DOCKER_STOPPED); await Promise.resolve(); await Promise.resolve(); });

    // Nothing should be rendered: the fresh 'ok' verdict must stand.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('two provider changes in quick succession: only the LATEST probe result is shown', async () => {
    let resolveFirst!: (v: unknown) => void;
    let resolveSecond!: (v: unknown) => void;
    probeSearxngStatus
      .mockReturnValueOnce(new Promise((res) => { resolveFirst = res; }))
      .mockReturnValueOnce(new Promise((res) => { resolveSecond = res; }));

    const { rerender } = render(<ChatWebPrereqNotice t={t} active={true} provider="searxng" />);
    // Change provider away and back — provider identity is what `check`'s
    // useCallback depends on, so this fires a second check() while the first
    // is still pending. Each rerender gets its own act() so the intermediate
    // 'jina' commit's effect actually runs, rather than being coalesced away
    // by React batching two prop changes into a single commit.
    await act(async () => { rerender(<ChatWebPrereqNotice t={t} active={true} provider="jina" />); });
    await act(async () => { rerender(<ChatWebPrereqNotice t={t} active={true} provider="searxng" />); });

    // Resolve the SECOND (latest) probe first with a healthy status…
    await act(async () => { resolveSecond({ docker: 'ready', container: 'running' }); await Promise.resolve(); await Promise.resolve(); });
    expect(screen.queryByRole('button'), 'the latest, healthy verdict should show no warning').not.toBeInTheDocument();

    // …then let the FIRST (now-stale) probe resolve, unhealthy — it must be
    // ignored, or the warning would flash back in after the fact.
    await act(async () => { resolveFirst(DOCKER_STOPPED); await Promise.resolve(); await Promise.resolve(); });
    expect(screen.queryByRole('button'), 'a stale probe resurrected a warning the latest check already cleared').not.toBeInTheDocument();
  });
});
