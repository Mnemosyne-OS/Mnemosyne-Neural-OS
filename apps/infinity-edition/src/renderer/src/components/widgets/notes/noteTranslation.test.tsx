// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteTranslation.test — a translation that stops answering says so.
 *
 * The panel streamed the model's answer with no ceiling of its own: a
 * sidecar that hung left the button on "Translating…" until the note was
 * closed, and a model that answered with NOTHING ended the run in silence.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, act, cleanup } from '@testing-library/react';
import NoteTranslationPanel, { TRANSLATION_IDLE_MS } from './NoteTranslationPanel';

type Chunk = { text: string; done: boolean };

function install() {
  let onChunk: ((c: Chunk) => void) | null = null;
  const unsub = vi.fn();
  window.mnemo.model.onChunk = vi.fn((cb: (c: Chunk) => void) => { onChunk = cb; return unsub; }) as typeof window.mnemo.model.onChunk;
  window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: true }) as typeof window.mnemo.model.infer;
  return { emit: (c: Chunk) => onChunk?.(c), unsub };
}

/** The key plus its params, so a test can see BOTH. */
const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

function mount() {
  return render(
    <NoteTranslationPanel
      path="C:/notes/a.md"
      markdown="hello"
      setMarkdown={vi.fn()}
      title="A"
      setTitle={vi.fn()}
      spine=""
      tags={[]}
      onSave={vi.fn()}
      t={t}
    />,
  );
}

const translateButton = (c: HTMLElement) => [...c.querySelectorAll('button')].find(b => /translat/i.test(b.textContent ?? '')) as HTMLButtonElement;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('the watchdog', () => {
  it('gives the button back and says why when nothing arrives', async () => {
    const { unsub } = install();
    const { container } = mount();
    await act(async () => { fireEvent.click(translateButton(container)); });
    expect(translateButton(container).disabled).toBe(true);

    await act(async () => { vi.advanceTimersByTime(TRANSLATION_IDLE_MS + 1); });

    expect(translateButton(container).disabled).toBe(false);
    expect(container.textContent).toContain(`notes.translationTimeout:{"seconds":${TRANSLATION_IDLE_MS / 1000}}`);
    expect(unsub).toHaveBeenCalled();
  });

  it('is re-armed by every chunk: a slow answer that keeps coming is never cut', async () => {
    const { emit } = install();
    const { container } = mount();
    await act(async () => { fireEvent.click(translateButton(container)); });

    await act(async () => { vi.advanceTimersByTime(TRANSLATION_IDLE_MS - 1000); });
    await act(async () => { emit({ text: '# A\n\nbonjour', done: false }); });
    await act(async () => { vi.advanceTimersByTime(TRANSLATION_IDLE_MS - 1000); });

    expect(translateButton(container).disabled).toBe(true);
    expect(container.textContent).not.toContain('notes.translationTimeout');
  });
});

/**
 * `model.onChunk` is process-wide: every subscriber hears every chunk of
 * every inference in the window. This helper models that faithfully — a Set
 * of listeners, an unsub that removes ONE — where `install()` above keeps a
 * single slot, which cannot show a stale stream reaching a new subscriber.
 */
function installBus() {
  const listeners = new Set<(c: Chunk) => void>();
  window.mnemo.model.onChunk = vi.fn((cb: (c: Chunk) => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  }) as typeof window.mnemo.model.onChunk;
  // The inference NEVER settles: a hung sidecar, the case the watchdog is for.
  window.mnemo.model.infer = vi.fn(() => new Promise(() => {})) as typeof window.mnemo.model.infer;
  let ackAbort: () => void = () => {};
  window.mnemo.model.abort = vi.fn(() => new Promise<void>(resolve => { ackAbort = resolve; })) as typeof window.mnemo.model.abort;
  return {
    emit: (c: Chunk) => { for (const l of [...listeners]) l(c); },
    ackAbort: () => ackAbort(),
    subscribers: () => listeners.size,
  };
}

const modeSelect = (c: HTMLElement) => c.querySelectorAll('select')[1] as HTMLSelectElement;

describe('the watchdog and the stream it gave up on', () => {
  const originalAbort = window.mnemo.model.abort;
  afterEach(() => { window.mnemo.model.abort = originalAbort; });

  it('aborts the inference in main — a stream nobody listens to is not a stream that stopped', async () => {
    installBus();
    const { container } = mount();
    await act(async () => { fireEvent.click(translateButton(container)); });
    expect(window.mnemo.model.abort).not.toHaveBeenCalled();

    await act(async () => { vi.advanceTimersByTime(TRANSLATION_IDLE_MS + 1); });

    expect(window.mnemo.model.abort).toHaveBeenCalledTimes(1);
  });

  it('the tail of the abandoned stream never replaces the note through a retry', async () => {
    const bus = installBus();
    const setMarkdown = vi.fn();
    const { container } = render(
      <NoteTranslationPanel
        path="C:/notes/a.md" markdown="the whole note" setMarkdown={setMarkdown}
        title="A" setTitle={vi.fn()} spine="" tags={[]} onSave={vi.fn()} t={t}
      />,
    );
    fireEvent.change(modeSelect(container), { target: { value: 'replace' } });
    await act(async () => { fireEvent.click(translateButton(container)); });
    await act(async () => { vi.advanceTimersByTime(TRANSLATION_IDLE_MS + 1); });

    // The human retries before main has acknowledged the abort: the button is
    // still held, nothing is armed, so the first stream's late chunks reach
    // NO listener.
    expect(translateButton(container).disabled).toBe(true);
    await act(async () => { fireEvent.click(translateButton(container)); });
    expect(bus.subscribers()).toBe(0);
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(1);
    await act(async () => {
      bus.emit({ text: 'a fragment of the first answer', done: false });
      bus.emit({ text: '', done: true });
    });
    expect(setMarkdown).not.toHaveBeenCalled();

    // Acknowledged: the retry is allowed, and starts from an empty buffer.
    await act(async () => { bus.ackAbort(); });
    expect(translateButton(container).disabled).toBe(false);
    await act(async () => { fireEvent.click(translateButton(container)); });
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(2);
    expect(bus.subscribers()).toBe(1);
    await act(async () => {
      bus.emit({ text: '# A\n\nla note entière', done: false });
      bus.emit({ text: '', done: true });
    });
    expect(setMarkdown).toHaveBeenCalledTimes(1);
    expect(setMarkdown).toHaveBeenCalledWith('la note entière');
  });

  it('an abort that fails is logged and still gives the button back', async () => {
    installBus();
    window.mnemo.model.abort = vi.fn().mockRejectedValue(new Error('IPC down')) as typeof window.mnemo.model.abort;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { container } = mount();
      await act(async () => { fireEvent.click(translateButton(container)); });
      await act(async () => { vi.advanceTimersByTime(TRANSLATION_IDLE_MS + 1); });
      await act(async () => { await Promise.resolve(); });
      expect(error).toHaveBeenCalledWith(expect.stringContaining('abort'), expect.any(Error));
      expect(translateButton(container).disabled).toBe(false);
    } finally {
      error.mockRestore();
    }
  });
});

describe('an empty answer', () => {
  it('is said, not swallowed', async () => {
    const { emit } = install();
    const { container } = mount();
    await act(async () => { fireEvent.click(translateButton(container)); });

    await act(async () => { emit({ text: '', done: true }); });

    expect(translateButton(container).disabled).toBe(false);
    expect(container.textContent).toContain('notes.translationEmpty');
  });
});
