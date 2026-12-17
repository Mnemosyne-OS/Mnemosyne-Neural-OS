// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import VoiceCommandsLayer, { VOICE_COMMANDS_HIDDEN_KEY } from './VoiceCommandsLayer';
import { forgetAssistantName } from '../../hooks/useAssistantName';
import { showAllVoiceCommandCards } from './voiceCommandsCards';
import { WIDGET_Z_CEILING } from './canvasZOrder';

const ATLAS = '@mnemosyne-plugins/mnemo-atlas';
const PLAIN = '@x/plain';

beforeEach(() => {
  window.localStorage.removeItem(VOICE_COMMANDS_HIDDEN_KEY);
  forgetAssistantName();
  (window.mnemo.plugins as unknown as { getInstalled: unknown }).getInstalled = vi.fn(async () => ({
    success: true,
    plugins: [
      { id: ATLAS, name: 'Atlas', manifest: { voiceCommands: { en: ['show the heart', 'turn the body'], fr: ['montre le cœur'] } } },
      { id: PLAIN, name: 'Plain', manifest: {} },
    ],
  }));
});

const win = (pluginId: string, id = pluginId) => ({ id, pluginId, x: 100, y: 50, w: 400 });

describe('VoiceCommandsLayer', () => {
  it('shows the sentences beside the app window, the assistant’s name in front; an app that declares none gets no card', async () => {
    const { container } = render(<VoiceCommandsLayer windows={[win(ATLAS), win(ATLAS, 'second'), win(PLAIN)]} />);
    await waitFor(() => expect(container.querySelectorAll('[data-voice-commands]')).toHaveLength(1));
    const card = container.querySelector(`[data-voice-commands="${ATLAS}"]`) as HTMLElement;
    expect(card.style.left).toBe('516px');
    expect(card.textContent).toMatch(/, show the heart »/);
    expect(card.textContent).not.toMatch(/undefined/);
  });

  it('sits above the windows, its header drags it, and a reopened window gets it back beside itself', async () => {
    const { container, rerender } = render(<VoiceCommandsLayer windows={[win(ATLAS)]} />);
    await waitFor(() => expect(container.querySelector('[data-voice-commands]')).not.toBeNull());
    const card = () => container.querySelector(`[data-voice-commands="${ATLAS}"]`) as HTMLElement;
    expect(card().style.zIndex).toBe(String(WIDGET_Z_CEILING));
    const handle = card().querySelector('[data-voice-commands-handle]') as HTMLElement;
    fireEvent.pointerDown(handle, { button: 0, clientX: 600, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 400, clientY: 160, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 400, clientY: 160, pointerId: 1 });
    expect(card().style.left).toBe('316px');
    expect(card().style.top).toBe('110px');
    fireEvent.pointerMove(handle, { clientX: 0, clientY: 0, pointerId: 1 });
    expect(card().style.left).toBe('316px');
    rerender(<VoiceCommandsLayer windows={[]} />);
    rerender(<VoiceCommandsLayer windows={[win(ATLAS)]} />);
    await waitFor(() => expect(card()).not.toBeNull());
    expect(card().style.left).toBe('516px');
  });

  it('« don’t show again » is kept for that app; ✕ only until the window is reopened', async () => {
    const { container, rerender } = render(<VoiceCommandsLayer windows={[win(ATLAS)]} />);
    await waitFor(() => expect(container.querySelector('[data-voice-commands]')).not.toBeNull());
    fireEvent.click(screen.getByRole('button'));
    expect(container.querySelector('[data-voice-commands]')).toBeNull();
    rerender(<VoiceCommandsLayer windows={[]} />);
    rerender(<VoiceCommandsLayer windows={[win(ATLAS)]} />);
    await waitFor(() => expect(container.querySelector('[data-voice-commands]')).not.toBeNull());
    fireEvent.click(screen.getByRole('checkbox'));
    expect(container.querySelector('[data-voice-commands]')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(VOICE_COMMANDS_HIDDEN_KEY)!)).toEqual([ATLAS]);
  });

  // [DOC-31 §14.14] Field 2026-10-16: « je sais pas comment la faire réapparaître ».
  it('a card hidden for good comes back when Settings › Voice shows them all again', async () => {
    window.localStorage.setItem(VOICE_COMMANDS_HIDDEN_KEY, JSON.stringify([ATLAS]));
    const { container } = render(<VoiceCommandsLayer windows={[win(ATLAS)]} />);
    await new Promise(res => setTimeout(res, 20));
    expect(container.querySelector('[data-voice-commands]')).toBeNull();
    showAllVoiceCommandCards();
    await waitFor(() => expect(container.querySelector('[data-voice-commands]')).not.toBeNull());
    // The card says where it comes back from, warns it is in development, and shows the press tips.
    expect(container.querySelector('[data-testid="orb-dev-notice"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="orb-press-tips"]')).not.toBeNull();
  });

  it('the To-do, the Agenda and Notes get their card by their window id, from the host’s own declaration (2026-10-13)', async () => {
    const plain = (id: string) => ({ id, x: 0, y: 0, w: 300 });
    const { container } = render(<VoiceCommandsLayer windows={[plain('todo'), plain('agenda'), plain('notes'), plain('chat')]} />);
    await waitFor(() => expect(container.querySelectorAll('[data-voice-commands]')).toHaveLength(3));
    expect(container.querySelector('[data-voice-commands="@mnemosyne/todo"]')!.textContent).toMatch(/shopping list/);
    expect(container.querySelector('[data-voice-commands="@mnemosyne/agenda"]')!.textContent).toMatch(/show my week/);
    expect(container.querySelector('[data-voice-commands="@mnemosyne/notes"]')!.textContent).toMatch(/note about Lyon/);
  });

  it('the built-ins still get their card when the installed apps cannot be read', async () => {
    (window.mnemo.plugins as unknown as { getInstalled: unknown }).getInstalled = vi.fn(async () => ({ success: false, error: 'boom' }));
    const { container } = render(<VoiceCommandsLayer windows={[{ id: 'todo', x: 0, y: 0, w: 300 }, win(ATLAS)]} />);
    await waitFor(() => expect(container.querySelectorAll('[data-voice-commands]')).toHaveLength(1));
    expect(container.querySelector('[data-voice-commands="@mnemosyne/todo"]')).not.toBeNull();
  });
});
