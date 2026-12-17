// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatToolbox.test.tsx — two things the panel promises and nothing held:
 *  - the Precision ↔ Exploration slider reads EXPLORATION (1 − λ): in MMR a high
 *    λ is relevance, so Rigorous (0.85) must sit on the Precision side;
 *  - every retrieval control carries a « ? » that explains it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChatToolbox, type ChatToolboxProps } from './ChatToolbox';

function props(over: Partial<ChatToolboxProps> = {}): ChatToolboxProps {
  return {
    t: (k: string) => k,
    thinkingMode: 'rigorous', lambda: 0.85, onThinkingMode: vi.fn(), onLambda: vi.fn(),
    topK: 5, maxSafeK: 100, onTopK: vi.fn(),
    queryMode: 'UNIFIED', onQueryMode: vi.fn(),
    ragStrategy: 'auto', onRagStrategy: vi.fn(), ragFocusK: 'auto', onRagFocusK: vi.fn(),
    vecMode: 'live', onVecMode: vi.fn(),
    vaultList: [{ id: 'v1', name: 'Notes' }], targetVaultId: '', onTargetVault: vi.fn(),
    webMode: 'off', onWebMode: vi.fn(), webConfigured: false,
    openMind: false, onOpenMind: vi.fn(),
    companionVoice: true, onCompanionVoice: vi.fn(),
    liveThinking: true, onLiveThinking: vi.fn(),
    ...over,
  };
}

function open(p: ChatToolboxProps): void {
  render(<ChatToolbox {...p} />);
  fireEvent.click(screen.getByRole('button'));
}

describe('the Precision ↔ Exploration slider follows MMR, not the raw λ', () => {
  it('Rigorous (λ 0.85) sits on the Precision side', () => {
    open(props({ lambda: 0.85 }));
    expect((screen.getByTestId('toolbox-lambda') as HTMLInputElement).value).toBe('0.15');
  });

  it('dragging towards Exploration lowers λ', () => {
    const onLambda = vi.fn();
    open(props({ lambda: 0.85, onLambda }));
    fireEvent.change(screen.getByTestId('toolbox-lambda'), { target: { value: '0.65' } });
    expect(onLambda).toHaveBeenCalledWith(0.35);
  });
});

describe('the conversation actions left the panel for ChatActionBar', () => {
  it('no « Tâches » button is buried behind the cog any more', () => {
    open(props());
    expect(screen.queryByTestId('chat-plan-tasks')).not.toBeInTheDocument();
  });
});

describe('every retrieval control explains itself', () => {
  it.each(['help_lambda', 'help_contextK', 'help_queryMode', 'help_focus', 'help_focusK', 'help_memory', 'help_targetVault'])(
    '%s has its « ? »',
    key => {
      open(props());
      expect(screen.getByTestId(`toolbox-help-${key}`)).toHaveAttribute('aria-label', `chat.${key}`);
    },
  );
});

describe('the live-thinking switch', () => {
  it('shows its state and flips it', () => {
    const onLiveThinking = vi.fn();
    open(props({ liveThinking: true, onLiveThinking }));
    const row = screen.getByText('chat.liveThinking').parentElement as HTMLElement;
    const sw = row.querySelector('[role="switch"]') as HTMLElement;
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    expect(onLiveThinking).toHaveBeenCalledWith(false);
  });
});
