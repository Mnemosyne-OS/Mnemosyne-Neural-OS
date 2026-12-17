// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ErrorBoundary.test.tsx — the crash screen, and its three ways out.
 *
 * Mounted for real: a child that throws, inside the real provider, and the
 * modal opening against THIS surface. The Todo lesson (doc 96 §11) again: the
 * boundary, the fallback and the provider can each be right while nothing
 * connects them.
 */
import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { ErrorBoundary } from './ErrorBoundary';
import BugReportProvider from '../feedback/BugReportProvider';
import { setLang } from '../../i18n/useI18n';

/**
 * The default throw is a crash INSIDE a chunk that loaded — the failure Retry
 * exists for. A chunk that never arrived is a different class and is armed by
 * name below: for it, Retry cannot work and is not drawn.
 */
const CHUNK_NEVER_ARRIVED = 'Failed to fetch dynamically imported module: ProfilePage.tsx';

function Bomb({ armed, message }: { armed: boolean; message?: string }): React.JSX.Element {
  if (armed) throw new Error(message ?? 'Cannot read properties of undefined (reading "spine")');
  return <div>alive</div>;
}

async function mount(options: {
  provider?: boolean;
  surface?: string;
  onReload?: () => void;
  armed?: boolean;
  message?: string;
} = {}) {
  const { provider = true, surface, onReload, armed = true, message } = options;
  const tree = (
    <ErrorBoundary fallbackLabel="Spatial Canvas" surface={surface} onReload={onReload}>
      <Bomb armed={armed} message={message} />
    </ErrorBoundary>
  );
  let result: ReturnType<typeof render> | undefined;
  await act(async () => {
    result = render(provider ? <BugReportProvider>{tree}</BugReportProvider> : tree);
  });
  return result!;
}

let consoleError: MockInstance<(...args: Parameters<typeof console.error>) => void>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  // React and the boundary both report the throw; the test is about the
  // screen, not the noise.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  window.mnemo.feedback.diagnostics = vi.fn().mockResolvedValue({
    success: true, data: { context: { app: '1.0.0-test' }, wallet: '0x' + '1'.repeat(40) },
  });
});
afterEach(() => {
  consoleError.mockRestore();
  cleanup();
  document.body.innerHTML = '';
});

describe('the crash screen', () => {
  it('names the surface and shows the error it caught', async () => {
    await mount({ message: CHUNK_NEVER_ARRIVED });
    expect(screen.getByText('Spatial Canvas encountered an error')).toBeTruthy();
    expect(screen.getByText(/Failed to fetch dynamically imported module/)).toBeTruthy();
    expect(document.querySelector('[data-error-boundary="Spatial Canvas"]')).toBeTruthy();
  });

  it('draws no Retry for a chunk that never arrived, and still offers Reload', async () => {
    // Measured 2026-09-12 in a real browser: the document's module map keeps
    // the failed url, so re-rendering never asks for it again. The button that
    // re-renders would be a button that cannot work — the same ground the
    // report control is absent on. Field cost of getting this wrong: two
    // crashes three minutes apart, both on a pressed Retry.
    await mount({ message: CHUNK_NEVER_ARRIVED });
    expect(screen.queryByTestId('error-boundary-retry')).toBeNull();
    expect(screen.getByTestId('error-boundary-reload')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-report-bug')).toBeTruthy();
  });

  it('keeps Retry for a crash inside a chunk that DID load', async () => {
    // The two must not be merged: this one is a bug in code the page already
    // has, and re-rendering it is exactly the right first move.
    await mount();
    expect(screen.getByTestId('error-boundary-retry')).toBeTruthy();
  });

  it('logs the crash, so the report filed next carries it', async () => {
    await mount();
    const ours = consoleError.mock.calls.find((c) => String(c[0]).startsWith('[ErrorBoundary]'));
    expect(ours).toBeTruthy();
    expect(String(ours![0])).toContain('Spatial Canvas crashed');
  });

  it('offers the bug report when something can answer it', async () => {
    await mount();
    expect(screen.getByTestId('error-boundary-report-bug')).toBeTruthy();
  });

  it('offers no dead report control without a provider', async () => {
    await mount({ provider: false });
    expect(screen.queryByTestId('error-boundary-report-bug')).toBeNull();
    // The other two ways out do not depend on anyone else being mounted.
    expect(screen.getByTestId('error-boundary-retry')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-reload')).toBeTruthy();
  });

  it('opens the report against the surface it was given', async () => {
    await mount({ surface: 'canvas' });
    await act(async () => { fireEvent.click(screen.getByTestId('error-boundary-report-bug')); });
    // Awaited: the modal is behind a lazy boundary and arrives with its chunk.
    expect(await screen.findByTestId('bug-report-overlay')).toBeTruthy();
    expect(screen.getByText('Window: Spatial Canvas')).toBeTruthy();
    expect(window.mnemo.feedback.diagnostics).toHaveBeenCalledWith(
      expect.objectContaining({ surface: 'canvas' }),
    );
  });

  it('derives a surface from the label when none is given', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('error-boundary-report-bug')); });
    // Awaited: the modal is behind a lazy boundary and arrives with its chunk.
    await screen.findByTestId('bug-report-overlay');
    expect(window.mnemo.feedback.diagnostics).toHaveBeenCalledWith(
      expect.objectContaining({ surface: 'spatial-canvas' }),
    );
  });

  it('Reload restarts the window through the injected reload', async () => {
    const onReload = vi.fn();
    await mount({ onReload });
    fireEvent.click(screen.getByTestId('error-boundary-reload'));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('Retry re-renders the subtree, and shows it once it stops throwing', async () => {
    // A throw that does not recur: Retry is enough.
    const view = await mount();
    view.rerender(
      <BugReportProvider>
        <ErrorBoundary fallbackLabel="Spatial Canvas">
          <Bomb armed={false} />
        </ErrorBoundary>
      </BugReportProvider>,
    );
    // Still the crash screen: the boundary keeps its state until asked.
    expect(screen.getByTestId('error-boundary-retry')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByTestId('error-boundary-retry')); });
    expect(screen.getByText('alive')).toBeTruthy();
    expect(screen.queryByTestId('error-boundary-retry')).toBeNull();
  });

  it('draws the crash screen where the caller puts it, and nowhere else when it has not crashed', async () => {
    // The canvas needs its card inside one window's rectangle. The wrapper
    // must not appear while the children are fine — otherwise every healthy
    // window gets an extra positioned box over the board.
    const wrap = (fallback: React.ReactNode) => <div data-test-frame>{fallback}</div>;
    const healthy = render(
      <ErrorBoundary fallbackLabel="notes" wrapFallback={wrap}><Bomb armed={false} /></ErrorBoundary>,
    );
    expect(document.querySelector('[data-test-frame]')).toBeNull();
    healthy.unmount();

    await act(async () => {
      render(<ErrorBoundary fallbackLabel="notes" wrapFallback={wrap}><Bomb armed /></ErrorBoundary>);
    });
    const frame = document.querySelector('[data-test-frame]');
    expect(frame).toBeTruthy();
    expect(frame!.querySelector('[data-error-boundary="notes"]')).toBeTruthy();
  });

  it('🚨 a containment that draws NOTHING still writes to the journal', async () => {
    // Seven call sites hide a failed overlay behind `wrapFallback={() => null}`
    // and their comments all say the same thing: the journal is where it went.
    // That sentence is the whole justification for the silence, so it is worth
    // one test rather than seven assumptions.
    await act(async () => {
      render(<ErrorBoundary fallbackLabel="a silent overlay" wrapFallback={() => null}><Bomb armed /></ErrorBoundary>);
    });
    expect(document.querySelector('[data-error-boundary]')).toBeNull();
    const ours = consoleError.mock.calls.find(c => String(c[0]).startsWith('[ErrorBoundary]'));
    expect(ours).toBeTruthy();
    expect(String(ours![0])).toContain('a silent overlay crashed');
  });

  it('speaks the selected language', async () => {
    // The language is a module singleton, read once at import: the setter is
    // the only way a test switches it.
    setLang('fr');
    await mount();
    expect(screen.getByText('Spatial Canvas a rencontré une erreur')).toBeTruthy();
    expect(screen.getByText('Recharger la fenêtre')).toBeTruthy();
    expect(screen.getByText('Signaler un problème')).toBeTruthy();
  });
});
