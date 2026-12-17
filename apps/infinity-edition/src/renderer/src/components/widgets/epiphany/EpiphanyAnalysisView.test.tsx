// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EpiphanyAnalysisView.test.tsx — a purely presentational view: it renders the
 * spark the parent gives it and reports clicks back, never touching IPC itself.
 *
 * Covers the three real behaviors this file owns: the cost-guarded verdict
 * panel's three states (button / busy / result), the synthesis panel's
 * generate-vs-streaming-vs-done states, and the thinking/answer split it
 * delegates to the shared `splitThinking` (open while thinking, collapsed once
 * the answer starts — the same rule the chat panel uses).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import EpiphanyAnalysisView, { type EpiphanyVerdict } from './EpiphanyAnalysisView';
import type { EpiphanySpark } from './epiphanyTypes';

const SPARK: EpiphanySpark = {
  similarity: 87,
  sourceId: 1,
  targetId: 2,
  sourceVault: 'NOTES',
  targetVault: 'DEV',
  sourceSpine: 'JOURNAL',
  targetSpine: 'CODE',
  sourceContent: 'the source excerpt',
  targetContent: 'the target excerpt',
  sourceVaultId: 'v-notes',
  targetVaultId: 'v-dev',
};

function baseProps() {
  return {
    activeSpark: SPARK,
    onBack: vi.fn(),
    verdict: null as EpiphanyVerdict | null,
    vBusy: false,
    vMsg: '',
    onInterpretLead: vi.fn(),
    interpretation: '',
    loading: false,
    onGenerateSynthesis: vi.fn(),
    onStopGeneration: vi.fn(),
  };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); });

describe('EpiphanyAnalysisView — header and endpoints', () => {
  it('renders both endpoints with their vault and spine', () => {
    render(<EpiphanyAnalysisView {...baseProps()} />);
    expect(screen.getByText(/Vault A: NOTES · JOURNAL/)).toBeInTheDocument();
    expect(screen.getByText(/Vault B: DEV · CODE/)).toBeInTheDocument();
    expect(screen.getByText('the source excerpt')).toBeInTheDocument();
    expect(screen.getByText('the target excerpt')).toBeInTheDocument();
  });

  it('renders the similarity percentage in the proximity badge', () => {
    render(<EpiphanyAnalysisView {...baseProps()} />);
    expect(screen.getByText('87% Proximity')).toBeInTheDocument();
  });

  it('calls onBack when the back link is clicked', () => {
    const props = baseProps();
    render(<EpiphanyAnalysisView {...props} />);
    fireEvent.click(screen.getByText('← Connection List'));
    expect(props.onBack).toHaveBeenCalledTimes(1);
  });
});

describe('EpiphanyAnalysisView — cost-guarded verdict panel', () => {
  it('is hidden entirely for a spark with no dream vault ids (not a dream bridge)', () => {
    const props = baseProps();
    props.activeSpark = { ...SPARK, sourceVaultId: undefined, targetVaultId: undefined };
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.queryByText('ACTIONABLE INTERPRETATION')).not.toBeInTheDocument();
  });

  it('shows the interpret button before any verdict call has run', () => {
    const props = baseProps();
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText(/Explore this lead/)).toBeInTheDocument();
  });

  it('calls onInterpretLead when the button is clicked, and disables it while busy', () => {
    const props = baseProps();
    const { rerender } = render(<EpiphanyAnalysisView {...props} />);
    fireEvent.click(screen.getByText(/Explore this lead/));
    expect(props.onInterpretLead).toHaveBeenCalledTimes(1);

    rerender(<EpiphanyAnalysisView {...props} vBusy />);
    expect(screen.getByText(/Explore this lead/)).toBeDisabled();
  });

  it('shows the refusal message instead of the button once vMsg is set', () => {
    const props = baseProps();
    props.vMsg = 'Daily interpretation budget reached.';
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('Daily interpretation budget reached.')).toBeInTheDocument();
    expect(screen.queryByText('Explore this lead')).not.toBeInTheDocument();
  });

  it('renders an actionable verdict with its kind, confidence and summary', () => {
    const props = baseProps();
    props.verdict = { actionable: true, kind: 'pattern', summary: 'A recurring habit.', confidence: 0.82, model: 'gemini-2.5-flash' };
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('PATTERN · 82%')).toBeInTheDocument();
    expect(screen.getByText('A recurring habit.')).toBeInTheDocument();
    expect(screen.getByText('gemini-2.5-flash')).toBeInTheDocument();
  });

  it('renders the "nothing actionable" verdict without a percentage', () => {
    const props = baseProps();
    props.verdict = { actionable: false, kind: 'none', summary: '', confidence: 0, model: 'gemini-2.5-flash' };
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('Nothing actionable in this connection.')).toBeInTheDocument();
  });
});

describe('EpiphanyAnalysisView — cognitive synthesis panel', () => {
  it('shows a generate button before any synthesis exists', () => {
    const props = baseProps();
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('Generate AI Interpretation')).toBeInTheDocument();
  });

  it('calls onGenerateSynthesis when the generate button is clicked', () => {
    const props = baseProps();
    render(<EpiphanyAnalysisView {...props} />);
    fireEvent.click(screen.getByText('Generate AI Interpretation'));
    expect(props.onGenerateSynthesis).toHaveBeenCalledTimes(1);
  });

  it('shows the streaming placeholder and a Cancel button while loading with no text yet', () => {
    const props = baseProps();
    props.loading = true;
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('Semantic analysis in progress…')).toBeInTheDocument();
    expect(screen.getByText('■ Cancel')).toBeInTheDocument();
  });

  it('calls onStopGeneration when Cancel is clicked mid-stream', () => {
    const props = baseProps();
    props.loading = true;
    props.interpretation = 'partial answer so far';
    render(<EpiphanyAnalysisView {...props} />);
    fireEvent.click(screen.getByText('■ Cancel'));
    expect(props.onStopGeneration).toHaveBeenCalledTimes(1);
  });

  it('renders the finished synthesis as markdown and offers Regenerate, not Cancel', () => {
    const props = baseProps();
    props.interpretation = 'The finished synthesis text.';
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('The finished synthesis text.')).toBeInTheDocument();
    expect(screen.getByText('↻ Regenerate')).toBeInTheDocument();
    expect(screen.queryByText('■ Cancel')).not.toBeInTheDocument();
  });

  it('splits a <think> block from the answer, open while thinking has no answer yet', () => {
    const props = baseProps();
    props.loading = true;
    props.interpretation = '<think>reasoning about the pattern';
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('AI Reasoning in progress…')).toBeInTheDocument();
    expect(screen.getByText('reasoning about the pattern')).toBeInTheDocument();
    expect(screen.getByText('Writing synthesis…')).toBeInTheDocument();
  });

  it('collapses the thinking block under a "View AI Reasoning" summary once the answer starts', () => {
    const props = baseProps();
    props.interpretation = '<think>reasoning done</think>the final answer';
    render(<EpiphanyAnalysisView {...props} />);
    expect(screen.getByText('👁 View AI Reasoning')).toBeInTheDocument();
    expect(screen.getByText('the final answer')).toBeInTheDocument();
    expect(screen.queryByText('AI Reasoning in progress…')).not.toBeInTheDocument();
  });
});
