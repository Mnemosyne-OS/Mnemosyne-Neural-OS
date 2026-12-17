// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Ajoute une tâche : rappeler Léa » takes the legacy task trigger, the first
 * door of the router, before the agent door the To-do's voice actions sit
 * behind. Doc 170 verification pass: that door wrote the task as typed by
 * hand, outside « À trier », and never said its number. It is the voice's now.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';
import type { ListenLevel } from './useConversationListen';
import { resetTodoStore } from '../../widgets/todo/todoStore';
import { emptyTodoData, type TodoData } from '../../widgets/todo/todoShared';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
// The loader measures an SVG path, which jsdom does not lay out.
vi.mock('../InfinityLoader', () => ({ default: () => null }));

const mic = {
  results: [] as Array<(text: string, wav: ArrayBuffer | null) => void>,
};
vi.mock('./useConversationListen', async (importOriginal) => {
  const real = await importOriginal<typeof import('./useConversationListen')>();
  return {
    ...real,
    useConversationListen: () => ({
      listening: false,
      start: async (_lang: string | undefined, onResult: (text: string, wav: ArrayBuffer | null) => void, _onError: (code: string, level?: ListenLevel) => void) => {
        mic.results.push(onResult);
      },
      stop: () => {},
    }),
  };
});

import { VoiceAssistant } from './VoiceAssistant';
import { resetOrbSimForTests, setOrbQuiet } from './orbSimState';

function onDisk(data: TodoData) {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) } as never);
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

function lastWritten(): TodoData | null {
  const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls.filter(([p]) => String(p).endsWith('todo_widget.json'));
  return calls.length ? JSON.parse(calls[calls.length - 1]![1] as string) as TodoData : null;
}

beforeEach(() => {
  mic.results = [];
  resetTodoStore();
  vi.mocked(window.mnemo.dialog.writeFile).mockClear();
  onDisk(emptyTodoData());
});
afterEach(() => { setOrbQuiet(false); resetOrbSimForTests(); });

describe('VoiceAssistant — the legacy task door (doc 170)', () => {
  it('files the task as the voice\'s, waiting in « À trier », numbered', async () => {
    render(<VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} />);
    await waitFor(() => expect(mic.results.length).toBe(1));
    setOrbQuiet(true);
    act(() => { mic.results[0]!('ajoute une tâche : rappeler Léa', null); });
    await waitFor(() => expect(lastWritten()).not.toBeNull());
    const all = [...lastWritten()!.wip, ...lastWritten()!.perso, ...lastWritten()!.other, ...Object.values(lastWritten()!.lists ?? {}).flat()];
    const filed = all.find(x => /rappeler L/.test(x.text));
    expect(filed).toMatchObject({ triage: true, origin: { by: 'voice' } });
    expect(typeof filed?.num).toBe('number');
  });
});
