// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SearxngPanel.test.tsx — Docker readiness has THREE states, and the one
 * before the probe answers claims nothing (sweep G11).
 *
 * WebSettings used to start its `docker` state at 'ready', so the Launch
 * button was live before anyone had measured whether Docker existed, and a
 * failed probe left it that way. The panel now receives 'unknown' first: the
 * button stays disabled and a line says the check is running — a disabled
 * control with no reason reads as broken.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { SearxngPanel } from './SearxngPanel';

const base = {
  url: 'http://127.0.0.1:8888',
  container: 'absent' as const,
  busy: false,
  phase: null,
  showCmd: false,
  copied: false,
  checkedAt: null as number | null,
  probing: false,
  onUrlChange: vi.fn(), onUrlCommit: vi.fn(), onToggleCmd: vi.fn(), onCopyCmd: vi.fn(),
  onStart: vi.fn(), onStop: vi.fn(), onSwitchToJina: vi.fn(), onRecheck: vi.fn(),
};

const launchButton = () => screen.getByRole('button', { name: 'Launch SearXNG' }) as HTMLButtonElement;

beforeEach(() => {
  cleanup();
  localStorage.setItem('mnemo_lang', 'en');
});

describe('before the Docker probe has answered', () => {
  it('keeps Launch disabled and says the check is running', () => {
    render(<SearxngPanel {...base} docker="unknown" />);
    expect(launchButton().disabled).toBe(true);
    expect(screen.getByTestId('searxng-docker-unknown').textContent).toContain('Checking Docker');
  });
});

describe('once the probe has answered', () => {
  it('enables Launch when Docker is ready, and drops the checking line', () => {
    render(<SearxngPanel {...base} docker="ready" />);
    expect(launchButton().disabled).toBe(false);
    expect(screen.queryByTestId('searxng-docker-unknown')).toBeNull();
  });

  it('keeps Launch disabled when Docker is absent or its daemon is down — with the reason', () => {
    render(<SearxngPanel {...base} docker="no-cli" />);
    expect(launchButton().disabled).toBe(true);
    expect(screen.getByText(/Docker is not installed/)).toBeTruthy();
    cleanup();
    render(<SearxngPanel {...base} docker="no-daemon" />);
    expect(launchButton().disabled).toBe(true);
    expect(screen.getByText(/Docker is installed but stopped/)).toBeTruthy();
  });
});

// G24: the verdict was measured once at mount and shown as if live — a human
// who started Docker Desktop with the page open never saw it change.
describe('re-measuring the verdict (G24)', () => {
  const recheck = () => screen.getByTestId('searxng-docker-recheck') as HTMLButtonElement;

  it('offers a Recheck button in every state, which asks for a new probe', () => {
    const onRecheck = vi.fn();
    render(<SearxngPanel {...base} docker="no-daemon" onRecheck={onRecheck} />);
    expect(recheck().disabled).toBe(false);
    fireEvent.click(recheck());
    expect(onRecheck).toHaveBeenCalledTimes(1);
  });

  it('waits for a probe in flight rather than stacking a second one', () => {
    const onRecheck = vi.fn();
    render(<SearxngPanel {...base} docker="unknown" probing onRecheck={onRecheck} />);
    expect(recheck().disabled).toBe(true);
    fireEvent.click(recheck());
    expect(onRecheck).not.toHaveBeenCalled();
  });

  it('claims no time before a probe has answered', () => {
    render(<SearxngPanel {...base} docker="unknown" checkedAt={null} />);
    expect(screen.queryByTestId('searxng-docker-checked-at')).toBeNull();
  });

  it('dates the verdict once a probe has answered', () => {
    const at = new Date(2026, 8, 5, 13, 1, 26).getTime();
    render(<SearxngPanel {...base} docker="no-daemon" checkedAt={at} />);
    expect(screen.getByTestId('searxng-docker-checked-at').textContent).toMatch(/01:26/);
  });
});
