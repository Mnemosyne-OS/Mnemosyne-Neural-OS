// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteWysiwygSync.test — the contenteditable follows the Markdown it is given,
 * and never the other way round while the human is typing.
 *
 * The DOM used to be rebuilt from the Markdown on a TITLE change only. A
 * translation that replaced the note, a highlight cut from the source by the
 * annotations panel, the same note rewritten by a detached window: all of them
 * reached the editor's copy of the text and never its screen, and the next
 * keystroke serialised the stale DOM straight back over them.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, act, cleanup } from '@testing-library/react';
import NoteWysiwygEditor from './NoteWysiwygEditor';

afterEach(cleanup);

function mount(markdown: string, over: Partial<React.ComponentProps<typeof NoteWysiwygEditor>> = {}) {
  const setMarkdown = vi.fn();
  const onSave = vi.fn();
  const utils = render(
    <NoteWysiwygEditor
      title="T"
      markdown={markdown}
      setMarkdown={setMarkdown}
      onSave={onSave}
      onLinkClick={() => {}}
      {...over}
    />,
  );
  const editor = () => utils.container.querySelector('.wysiwyg-editor') as HTMLElement;
  return { ...utils, editor, setMarkdown, onSave };
}

describe('the DOM follows the Markdown', () => {
  it('a rewrite of the text with the same title reaches the screen', () => {
    const { editor, rerender, setMarkdown, onSave } = mount('the first text');
    expect(editor().textContent).toContain('the first text');

    rerender(
      <NoteWysiwygEditor title="T" markdown="the second text" setMarkdown={setMarkdown} onSave={onSave} onLinkClick={() => {}} />,
    );

    expect(editor().textContent).toContain('the second text');
    expect(editor().textContent).not.toContain('the first text');
  });

  it('typing never rebuilds the DOM under the caret', async () => {
    vi.useFakeTimers();
    try {
      const { editor, rerender, setMarkdown, onSave } = mount('hello');
      const el = editor();
      el.innerHTML = '<div>hello world</div>';
      const typedNode = el.firstChild;
      fireEvent.input(el);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(setMarkdown).toHaveBeenLastCalledWith('hello world');

      // The parent hands the serialised text back as `markdown`: the DOM must
      // be left exactly as it is — same node, no reset.
      rerender(
        <NoteWysiwygEditor title="T" markdown="hello world" setMarkdown={setMarkdown} onSave={onSave} onLinkClick={() => {}} />,
      );
      expect(el.firstChild).toBe(typedNode);
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * The race: the serialisation runs in a timer, the parent's state lands in
   * a later task, and the effect that compares DOM to Markdown runs later
   * still. A keystroke between the serialisation and the effect made the DOM
   * NEWER than `markdown` — and a DOM-vs-markdown comparison replaced the
   * innerHTML with the older text: the character was lost, the caret jumped.
   */
  it('a keystroke landing between the serialisation and the echo is never reverted', async () => {
    vi.useFakeTimers();
    try {
      const { editor, rerender, setMarkdown, onSave } = mount('hello');
      const el = editor();
      el.innerHTML = '<div>hello world</div>';
      fireEvent.input(el);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(setMarkdown).toHaveBeenLastCalledWith('hello world');

      // The next keystroke lands BEFORE the parent hands 'hello world' back.
      el.innerHTML = '<div>hello world!</div>';
      fireEvent.input(el);
      rerender(
        <NoteWysiwygEditor title="T" markdown="hello world" setMarkdown={setMarkdown} onSave={onSave} onLinkClick={() => {}} />,
      );

      expect(el.textContent).toContain('hello world!');
      // And the pending serialisation carries the newer text out.
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(setMarkdown).toHaveBeenLastCalledWith('hello world!');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the editor\'s own echo is never painted back, even over a DOM that moved on silently', async () => {
    vi.useFakeTimers();
    try {
      const { editor, rerender, setMarkdown, onSave } = mount('hello');
      const el = editor();
      el.innerHTML = '<div>hello world</div>';
      fireEvent.input(el);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(setMarkdown).toHaveBeenLastCalledWith('hello world');

      // A mutation that fired no input event (a programmatic one): nothing has
      // armed the timer, so only the VALUE of what was emitted tells the echo
      // apart from a rewrite. Painting the echo back can only ever lose text.
      el.innerHTML = '<div>hello world?</div>';
      rerender(
        <NoteWysiwygEditor title="T" markdown="hello world" setMarkdown={setMarkdown} onSave={onSave} onLinkClick={() => {}} />,
      );
      expect(el.textContent).toContain('hello world?');
    } finally {
      vi.useRealTimers();
    }
  });

  it('an external rewrite that lands while keystrokes are still unread leaves them alone', async () => {
    vi.useFakeTimers();
    try {
      const { editor, rerender, setMarkdown, onSave } = mount('hello');
      const el = editor();
      el.innerHTML = '<div>hello typed</div>';
      fireEvent.input(el);   // the serialisation is pending, nothing has read the DOM yet
      rerender(
        <NoteWysiwygEditor title="T" markdown="rewritten elsewhere" setMarkdown={setMarkdown} onSave={onSave} onLinkClick={() => {}} />,
      );
      expect(el.textContent).toContain('hello typed');
      // The pending serialisation carries the text under the hand out.
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(setMarkdown).toHaveBeenLastCalledWith('hello typed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('an external rewrite waits while an IME composition is in progress', () => {
    const { editor, rerender, setMarkdown, onSave } = mount('hello');
    const el = editor();
    fireEvent.compositionStart(el);
    el.innerHTML = '<div>hello 日本</div>';
    rerender(
      <NoteWysiwygEditor title="T" markdown="rewritten elsewhere" setMarkdown={setMarkdown} onSave={onSave} onLinkClick={() => {}} />,
    );
    // The composition is not wiped from under the keyboard.
    expect(el.textContent).toContain('hello 日本');
    expect(el.textContent).not.toContain('rewritten elsewhere');
  });

  it('an external rewrite that lands once the composition is over reaches the screen', () => {
    const { editor, rerender, setMarkdown, onSave } = mount('hello');
    const el = editor();
    fireEvent.compositionStart(el);
    fireEvent.compositionEnd(el);
    rerender(
      <NoteWysiwygEditor title="T" markdown="rewritten elsewhere" setMarkdown={setMarkdown} onSave={onSave} onLinkClick={() => {}} />,
    );
    expect(el.textContent).toContain('rewritten elsewhere');
  });

  it('an undo back to the text the editor last emitted is a rewrite, not an echo', async () => {
    vi.useFakeTimers();
    try {
      const { editor, rerender, setMarkdown, onSave } = mount('hello');
      const el = editor();
      el.innerHTML = '<div>hello world</div>';
      fireEvent.input(el);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      const props = { setMarkdown, onSave, onLinkClick: () => {} };
      rerender(<NoteWysiwygEditor title="T" markdown="hello world" {...props} />);
      rerender(<NoteWysiwygEditor title="T" markdown="something else" {...props} />);
      expect(el.textContent).toContain('something else');
      // Back to the text the editor itself emitted earlier: the DOM shows
      // 'something else', so this is NOT an echo and must be painted.
      rerender(<NoteWysiwygEditor title="T" markdown="hello world" {...props} />);
      expect(el.textContent).toContain('hello world');
      expect(el.textContent).not.toContain('something else');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('clicking a checkbox', () => {
  it('saves the toggled state, not the note as it was before the click', () => {
    const { editor, onSave } = mount('- [ ] buy milk');
    const box = editor().querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(box.checked).toBe(false);

    fireEvent.click(box);

    // Synchronously, with the content: a bare save 100 ms later fell back to
    // the tab's copy, which still said `[ ]`.
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]).toContain('- [x] buy milk');
  });
});
