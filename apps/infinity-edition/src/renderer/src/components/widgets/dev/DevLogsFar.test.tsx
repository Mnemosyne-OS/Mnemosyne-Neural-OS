// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The terminal, seen from across the board. Its whole job is one bit — did
 * something break — so the tests are about the two ways that bit can lie: a
 * "0 errors" printed before the buffer answered, and a paraphrased message.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import DevLogsFar from './DevLogsFar';

const t = (key: string) => key;

const base = {
  errors: 0,
  warnings: 0,
  lastError: null as { ts: number; text: string } | null,
  lastWarning: null as { ts: number; text: string } | null,
  lastLine: null as string | null,
  t,
};

describe('DevLogsFar', () => {
  it('says nothing about health until the buffer has answered', () => {
    render(<DevLogsFar {...base} errors={null} warnings={null} />);
    // BOTH counters: an unanswered buffer knows nothing about either level.
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText('devLogs.far.waiting')).toBeTruthy();
    expect(screen.queryByText('devLogs.far.noError')).toBeNull();
  });

  it('declares the all-clear only once it has actually looked', () => {
    render(<DevLogsFar {...base} lastLine="[RAG] 12 chunks" />);
    expect(screen.getByText('devLogs.far.noError')).toBeTruthy();
    // The heartbeat: proof the stream is alive, not that it is happy.
    expect(screen.getByText('[RAG] 12 chunks')).toBeTruthy();
  });

  it('puts the error count first and quotes the last one verbatim', () => {
    render(
      <DevLogsFar
        {...base}
        errors={3}
        warnings={7}
        lastError={{ ts: Date.parse('2026-08-27T10:00:00Z'), text: 'ECONNREFUSED 127.0.0.1:7439' }}
      />,
    );
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('ECONNREFUSED 127.0.0.1:7439')).toBeTruthy();
  });

  it('never rewrites a long message — the clipping is the CSS\'s job', () => {
    const long = 'Error: '.padEnd(600, 'x');
    render(<DevLogsFar {...base} errors={1} lastError={{ ts: Date.now(), text: long }} />);
    // Verbatim in the DOM: what is clipped on screen is still the real text,
    // and the whole line is one zoom away.
    expect(screen.getByText(long)).toBeTruthy();
  });

  it('gives warnings a count of their own, and quotes the last one', () => {
    // Buried as a sub-line under the errors, a warning storm was the one number
    // nobody could see from a distance.
    render(
      <DevLogsFar
        {...base}
        warnings={12}
        lastWarning={{ ts: Date.now(), text: '[EMBED] queue is 400 deep' }}
      />,
    );
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('[EMBED] queue is 400 deep')).toBeTruthy();
    // Warnings alone are not an all-clear.
    expect(screen.queryByText('devLogs.far.noError')).toBeNull();
  });

  it('offers to empty the counts beside them, and only while there is one to empty', () => {
    const onReset = vi.fn();
    const first = render(<DevLogsFar {...base} warnings={2} onReset={onReset} />);
    // Warnings alone are a count worth emptying.
    fireEvent.click(screen.getByTestId('logs-far-reset'));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('logs-far-reset').getAttribute('aria-label')).toBe('devLogs.clearTitle');
    first.unmount();

    // Nothing counted, or nothing measured yet: nothing to empty.
    const calm = render(<DevLogsFar {...base} onReset={onReset} />);
    expect(screen.queryByTestId('logs-far-reset')).toBeNull();
    calm.unmount();
    render(<DevLogsFar {...base} errors={null} warnings={null} onReset={onReset} />);
    expect(screen.queryByTestId('logs-far-reset')).toBeNull();
  });

  it('offers to copy the errors alone and the warnings alone, each only while it has some', () => {
    const onCopy = vi.fn();
    const both = render(<DevLogsFar {...base} errors={3} warnings={2} onCopy={onCopy} />);
    fireEvent.click(screen.getByTestId('logs-far-copy-error'));
    fireEvent.click(screen.getByTestId('logs-far-copy-warn'));
    expect(onCopy.mock.calls).toEqual([['error'], ['warn']]);
    // The same glyph twice: the name is what a screen reader tells them apart by.
    expect(screen.getByTestId('logs-far-copy-error').getAttribute('aria-label')).toBe('devLogs.copyErrorsTitle');
    expect(screen.getByTestId('logs-far-copy-warn').getAttribute('aria-label')).toBe('devLogs.copyWarningsTitle');
    both.unmount();

    // The copy that landed says so on its own button, and on that one alone.
    const done = render(<DevLogsFar {...base} errors={3} warnings={2} onCopy={onCopy} copied="warn" />);
    expect(screen.getByTestId('logs-far-copy-warn').getAttribute('aria-label')).toBe('devLogs.copied');
    expect(screen.getByTestId('logs-far-copy-warn').hasAttribute('data-copied')).toBe(true);
    expect(screen.getByTestId('logs-far-copy-error').getAttribute('aria-label')).toBe('devLogs.copyErrorsTitle');
    expect(screen.getByTestId('logs-far-copy-error').hasAttribute('data-copied')).toBe(false);
    done.unmount();

    // Warnings only: there is no error to copy, and no button that would copy nothing.
    render(<DevLogsFar {...base} warnings={2} onCopy={onCopy} />);
    expect(screen.queryByTestId('logs-far-copy-error')).toBeNull();
    expect(screen.getByTestId('logs-far-copy-warn')).toBeTruthy();
  });

  it('names the apps the errors belong to, each at the size this view draws', () => {
    // "9 errors" never said WHERE: from far away the only next step was to
    // walk over and read. The app's own icon and its share answer it in place.
    const sizes: number[] = [];
    render(
      <DevLogsFar
        {...base}
        errors={84}
        offenders={[
          { id: 'window:review', name: 'Review', count: 63, level: 'error', icon: (s) => { sizes.push(s); return <i data-testid="icon-review" />; } },
          { id: 'window:explorer', name: 'Explorer', count: 21, level: 'error', icon: () => <i /> },
        ]}
      />,
    );
    const row = screen.getByTestId('logs-far-offenders');
    expect(row.textContent).toBe('Review63Explorer21');
    expect(screen.getByTestId('icon-review')).toBeTruthy();
    expect(sizes[0]).toBeGreaterThanOrEqual(13);
  });

  it('names nobody while the buffer has not answered, and nobody when all is calm', () => {
    const offenders = [{ id: 'window:review', name: 'Review', count: 3, level: 'error' as const, icon: () => <i /> }];
    const { unmount } = render(<DevLogsFar {...base} errors={null} warnings={null} offenders={offenders} />);
    expect(screen.queryByTestId('logs-far-offenders')).toBeNull();
    unmount();
    render(<DevLogsFar {...base} offenders={[]} />);
    expect(screen.queryByTestId('logs-far-offenders')).toBeNull();
  });

  it('writes the day beside the hour of a last error that is not of today', () => {
    // The far view is the one left on a board overnight: the hour alone read
    // yesterday's last error as one of this morning.
    const now = new Date(2026, 10, 18, 12, 0, 0).getTime();
    const old = now - 48 * 3_600_000;
    const { container } = render(
      <DevLogsFar
        {...base} now={now} errors={1} warnings={1}
        lastError={{ ts: old, text: '[voice] sidecar died' }}
        lastWarning={{ ts: now - 3_600_000, text: '[RAG] slow' }}
      />,
    );
    const labels = [...container.querySelectorAll('span')].map(s => s.textContent ?? '');
    const day = `(${new Date(old).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' })})`;
    expect(labels.find(l => l.startsWith('devLogs.far.lastError'))).toContain(day);
    // An hour ago, at noon: today, and the hour alone.
    expect(labels.find(l => l.startsWith('devLogs.far.lastWarning'))).not.toContain('(');
  });

  it('says why the journal could not be read, in place of « waiting »', () => {
    const said = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${String(params.why)}` : key);
    const { container } = render(
      <DevLogsFar {...base} errors={null} warnings={null} loadError="logs.getRecent timed out" t={said} />,
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('devLogs.loadFailed logs.getRecent timed out');
    expect(container.textContent).not.toContain('devLogs.far.waiting');
  });

  it('still says it once live lines have arrived: the counts then hold those lines only', () => {
    const { container } = render(
      <DevLogsFar {...base} errors={1} lastError={{ ts: Date.now(), text: 'boom' }} loadError="ring unavailable" />,
    );
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    expect(container.textContent).toContain('boom');
  });

  it('keeps the heartbeat even when something broke', () => {
    // A dead stream after an error is a different problem from the error.
    render(
      <DevLogsFar
        {...base}
        errors={1}
        lastError={{ ts: Date.now(), text: 'boom' }}
        lastLine="[RAG] 12 chunks"
      />,
    );
    expect(screen.getByText('[RAG] 12 chunks')).toBeTruthy();
  });

  describe('with the map', () => {
    const sized = (w: number, h: number) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(h);
    };
    afterEach(() => vi.restoreAllMocks());
    const far = (over: Partial<React.ComponentProps<typeof DevLogsFar>> = {}) => (
      <DevLogsFar
        {...base} errors={2} lastError={{ ts: Date.now(), text: 'boom' }}
        lastWarning={{ ts: Date.now(), text: 'careful' }} lastLine="[RAG] 12 chunks"
        map={<i data-testid="the-map" />} {...over}
      />
    );
    const root = () => screen.getByTestId('logs-far');

    it('draws it beside the words in a wide panel, and the words lose nothing', () => {
      sized(1100, 760);
      render(far());
      expect(root().getAttribute('data-map')).toBe('side');
      expect(root().style.flexDirection).toBe('row');
      expect(screen.getByTestId('the-map')).toBeTruthy();
      expect(screen.getByText('careful')).toBeTruthy();
      expect(screen.getByText('[RAG] 12 chunks')).toBeTruthy();
    });

    it('draws it under the words in a tall panel, which keep the counts and the last error', () => {
      sized(620, 900);
      render(far());
      expect(root().getAttribute('data-map')).toBe('under');
      expect(root().style.flexDirection).toBe('column');
      expect(screen.getByTestId('the-map')).toBeTruthy();
      expect(screen.getByText('2')).toBeTruthy();
      expect(screen.getByText('boom')).toBeTruthy();
      // The warning and the heartbeat give their room to the map.
      expect(screen.queryByText('careful')).toBeNull();
      expect(screen.queryByText('[RAG] 12 chunks')).toBeNull();
    });

    it('keeps the last warning under the counts of a tall panel when no error was written', () => {
      sized(620, 900);
      render(far({ errors: 0, lastError: null }));
      expect(screen.getByText('careful')).toBeTruthy();
    });

    it('needs a panel wider than tall by a quarter, and 640 px wide, to draw it beside', () => {
      const at = (w: number, h: number) => {
        cleanup();
        sized(w, h);
        render(far());
        return root().getAttribute('data-map');
      };
      // 1.25 times as wide as tall, to the pixel.
      expect(at(875, 700)).toBe('side');
      expect(at(874, 700)).toBe('under');
      // Wide enough by the ratio, but under 640 px: no room for a column of words and a map.
      expect(at(640, 430)).toBe('side');
      expect(at(639, 430)).toBeNull();
    });

    it('keeps the words alone in a panel too small for both', () => {
      sized(420, 400);
      render(far());
      expect(root().hasAttribute('data-map')).toBe(false);
      expect(screen.queryByTestId('the-map')).toBeNull();
      expect(screen.getByText('careful')).toBeTruthy();
    });

    it('does not draw it before the journal has answered', () => {
      sized(1100, 760);
      render(far({ errors: null, warnings: null }));
      expect(screen.queryByTestId('the-map')).toBeNull();
      expect(screen.getByText('devLogs.far.waiting')).toBeTruthy();
    });
  });
});
