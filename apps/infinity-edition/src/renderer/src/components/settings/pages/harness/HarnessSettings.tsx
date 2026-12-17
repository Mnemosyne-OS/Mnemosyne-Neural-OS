// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HarnessSettings — Settings › Harness, « Dynamic Harness Control » (doc 207 lot 3).
 *
 * Three tabs. « Last turn »: what the last turn of each surface sent to the
 * model, block by block, with its measured size (read from main's receipt,
 * `harness:lastTurn`). « Controls »: the blocks the person may set (the manual
 * and the commands block, chat and orb apart). The governance blocks are shown
 * with a lock and have no control (doc 207 §5). « Paths » (lot 4): every guided
 * path on or off, and the person's own paths folder (HarnessPathsPanel).
 *
 * The Settings window is not HUD yet: this page uses its cards, tabs and
 * segmented choices, so the window does not turn HUD by halves (style §9).
 *
 * @module components/settings/pages/harness/HarnessSettings
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Gauge, Lock, RefreshCw, Route, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { SettingsPageHeader } from '../../SettingsPageHeader';
import { SettingsCard } from '../../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../../SettingsTabs';
import SegmentedChoice from '../../SegmentedChoice';
import { readSettingsTab, writeSettingsTab, settingsCardGrid } from '../../settingsLayout';
import { sectionLabel } from '../voice/voiceSharedValues';
import {
  HARNESS_PREFS_EVENT, readChatManualMode, writeChatManualMode, readCommandsMode, writeCommandsMode,
  type ChatManualMode, type CommandsMode, type CommandsSurface,
} from '../../../../lib/harnessPrefs';
import { ORB_PREFS_EVENT, readOrbManualMode, writeOrbManualMode, type OrbManualMode } from '../../../shell/voice/orbPrefs';
import { blockView, orderedSurfaces, shareOf, HARNESS_TABS, HARNESS_TAB_KEY, type HarnessTab } from './harnessModel';
import HarnessPathsPanel from './HarnessPathsPanel';

type T = (key: string, vars?: Record<string, string | number>) => string;
type TurnState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; receipts: Record<string, HarnessTurnReceipt> };

const TAB_ICON = { turn: Gauge, controls: SlidersHorizontal, paths: Route } as const;
const READ_TIMEOUT_MS = 15_000;
const num = (n: number): string => n.toLocaleString();

/** One surface's receipt: a row per block, its size, a bar for its share. */
function ReceiptTable({ receipt, t }: { receipt: HarnessTurnReceipt; t: T }) {
  return (
    <div data-testid={`harness-receipt-${receipt.surface}`} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: 0 }}>
        {t('harness.turn.total', { chars: num(receipt.totalChars), tokens: num(receipt.totalTokens) })}
        {' · '}
        {new Date(receipt.at).toLocaleTimeString()}
      </p>
      {receipt.blocks.map((b, i) => {
        const v = blockView(b.label);
        const share = shareOf(b.chars, receipt.totalChars);
        return (
          <div
            key={`${b.role}-${i}`}
            data-testid="harness-block"
            title={v.locked ? t('harness.turn.lockedHint') : undefined}
            style={{
              position: 'relative', display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 12,
              alignItems: 'center', padding: '6px 8px', fontSize: 12, color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)', borderRadius: 4, overflow: 'hidden',
            }}
          >
            <span aria-hidden style={{
              position: 'absolute', inset: 0, width: `${share}%`,
              background: 'color-mix(in srgb, var(--accent-violet) 12%, transparent)', pointerEvents: 'none',
            }} />
            <span style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              {v.locked && <Lock size={11} aria-label={t('harness.turn.locked')} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {v.key ? t(`harness.block.${v.key}`) : b.label}
              </span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{b.role === 'system' ? t('harness.turn.system') : t('harness.turn.user')}</span>
            </span>
            <span style={{ position: 'relative', fontVariantNumeric: 'tabular-nums', color: 'var(--text-secondary)' }}>
              {t('harness.turn.tokens', { tokens: num(b.tokens) })}
            </span>
            <span style={{ position: 'relative', fontVariantNumeric: 'tabular-nums', color: 'var(--text-muted)', minWidth: 72, textAlign: 'right' }}>
              {t('harness.turn.chars', { chars: num(b.chars) })}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function HarnessSettings() {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<HarnessTab>(() => readSettingsTab(HARNESS_TAB_KEY, HARNESS_TABS));
  const [turn, setTurn] = useState<TurnState>({ status: 'loading' });
  const [chatManual, setChatManual] = useState<ChatManualMode>(readChatManualMode);
  const [orbManual, setOrbManual] = useState<OrbManualMode>(readOrbManualMode);
  const [chatCommands, setChatCommands] = useState<CommandsMode>(() => readCommandsMode('chat'));
  const [orbCommands, setOrbCommands] = useState<CommandsMode>(() => readCommandsMode('orb'));
  const [notSaved, setNotSaved] = useState(false);
  const [report, setReport] = useState<{ status: 'idle' } | { status: 'working' } | { status: 'done'; file: string; opened: boolean } | { status: 'error'; error: string }>({ status: 'idle' });
  // Read by every load, the refresh button's included: no answer lands on an unmounted page.
  const alive = useRef(true);
  // The pending read's safety timer, cleared on unmount as well as on the answer.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The export's safety timer, cleared on unmount as well.
  const reportTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pickTab = (next: HarnessTab) => {
    setTab(next);
    writeSettingsTab(HARNESS_TAB_KEY, next);
  };

  const load = useCallback(() => {
    setTurn({ status: 'loading' });
    if (timer.current) clearTimeout(timer.current);
    const own = setTimeout(() => { if (alive.current) setTurn({ status: 'error', error: 'TIMEOUT' }); }, READ_TIMEOUT_MS);
    timer.current = own;
    window.mnemo.harness.lastTurn()
      .then((res) => {
        if (!alive.current) return;
        if (!res?.success || !res.data) setTurn({ status: 'error', error: res?.error ?? 'unknown' });
        else setTurn({ status: 'ready', receipts: res.data });
      })
      .catch((err: unknown) => {
        console.warn('[HarnessSettings] the last turn could not be read:', err);
        if (alive.current) setTurn({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => { clearTimeout(own); if (timer.current === own) timer.current = null; });
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    // The pinned orb and the other windows write their choices in their own window.
    const onPrefs = () => {
      setChatManual(readChatManualMode());
      setOrbManual(readOrbManualMode());
      setChatCommands(readCommandsMode('chat'));
      setOrbCommands(readCommandsMode('orb'));
    };
    window.addEventListener(HARNESS_PREFS_EVENT, onPrefs);
    window.addEventListener(ORB_PREFS_EVENT, onPrefs);
    window.addEventListener('storage', onPrefs);
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (reportTimer.current) clearTimeout(reportTimer.current);
      window.removeEventListener(HARNESS_PREFS_EVENT, onPrefs);
      window.removeEventListener(ORB_PREFS_EVENT, onPrefs);
      window.removeEventListener('storage', onPrefs);
    };
  }, [load]);

  const manualOptions = (surface: 'chat' | 'orb') => (['always', 'asked', 'off'] as const).map(id => ({
    id, label: t(`harness.manual.${id}`), hint: t(`harness.manual.${id}Hint.${surface}`),
  }));
  const commandsOptions = (['auto', 'full', 'short', 'off'] as const).map(id => ({
    id, label: t(`harness.commands.${id}`), hint: t(`harness.commands.${id}Hint`),
  }));
  const setCommands = (surface: CommandsSurface, next: CommandsMode) => {
    setNotSaved(!writeCommandsMode(surface, next));
    if (surface === 'chat') setChatCommands(next); else setOrbCommands(next);
  };

  /** Writes the report (the same one an agent gets) and opens it; the path stays on screen. */
  const exportReport = () => {
    setReport({ status: 'working' });
    let late: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => { late = setTimeout(() => resolve(null), READ_TIMEOUT_MS); reportTimer.current = late; });
    Promise.race([window.mnemo.harness.report(), timeout])
      .then((res) => {
        if (!alive.current) return;
        if (!res) setReport({ status: 'error', error: 'TIMEOUT' });
        else if (!res.success || !res.data) setReport({ status: 'error', error: res.error ?? 'unknown' });
        else setReport({ status: 'done', file: res.data.file, opened: res.data.opened });
      })
      .catch((err: unknown) => {
        console.warn('[HarnessSettings] the report could not be written:', err);
        if (alive.current) setReport({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => { clearTimeout(late); if (reportTimer.current === late) reportTimer.current = null; });
  };

  const surfaces = turn.status === 'ready' ? orderedSurfaces(turn.receipts) : [];
  const hint: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', margin: 0 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="harness-settings">
      <SettingsPageHeader
        title={t('harness.title')}
        subtitle={t('harness.subtitle')}
        icon={<SlidersHorizontal size={18} style={{ color: 'var(--synapse-cyan, #00f0ff)' }} />}
        actions={(
          <button
            type="button"
            onClick={exportReport}
            disabled={report.status === 'working'}
            data-testid="harness-export"
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: 12, borderRadius: 6,
              border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-secondary)',
              cursor: report.status === 'working' ? 'wait' : 'pointer',
            }}
          >
            <FileText size={13} />
            {t('harness.report.export')}
          </button>
        )}
      />
      {report.status === 'working' && <p style={hint} data-testid="harness-report-working">{t('harness.report.working')}</p>}
      {report.status === 'done' && (
        <p style={hint} data-testid="harness-report-done">
          {t(report.opened ? 'harness.report.opened' : 'harness.report.written')}{' '}
          <code style={{ wordBreak: 'break-all', color: 'var(--text-secondary)' }}>{report.file}</code>
        </p>
      )}
      {report.status === 'error' && (
        <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }} data-testid="harness-report-error">{t('harness.report.failed', { error: report.error })}</p>
      )}
      <SettingsTabs
        tabs={HARNESS_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="harness"
        label={t('harness.tab.label')}
        tabLabel={id => t(`harness.tab.${id}`)}
        icons={TAB_ICON}
      />

      <SettingsTabPanel idPrefix="harness" id="turn" active={tab === 'turn'}>
        <div style={settingsCardGrid}>
          {turn.status === 'loading' && (
            <SettingsCard wide title={t('harness.turn.card')}><p style={hint} data-testid="harness-loading">{t('harness.turn.loading')}</p></SettingsCard>
          )}
          {turn.status === 'error' && (
            <SettingsCard wide title={t('harness.turn.card')}>
              <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }} data-testid="harness-error">{t('harness.turn.error', { error: turn.error })}</p>
            </SettingsCard>
          )}
          {turn.status === 'ready' && surfaces.length === 0 && (
            <SettingsCard wide title={t('harness.turn.card')}><p style={hint} data-testid="harness-empty">{t('harness.turn.empty')}</p></SettingsCard>
          )}
          {turn.status === 'ready' && surfaces.map(s => (
            <SettingsCard
              key={s}
              title={s === 'chat' || s === 'orb' || s === 'other' ? t(`harness.surface.${s}`) : s}
              aside={(
                <button
                  type="button"
                  onClick={load}
                  title={t('harness.turn.refresh')}
                  aria-label={t('harness.turn.refresh')}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2 }}
                >
                  <RefreshCw size={13} />
                </button>
              )}
            >
              <ReceiptTable receipt={turn.receipts[s] as HarnessTurnReceipt} t={t} />
            </SettingsCard>
          ))}
        </div>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="harness" id="controls" active={tab === 'controls'}>
        <div style={settingsCardGrid}>
          <SettingsCard title={t('harness.manual.card')}>
            <div data-testid="harness-manual-chat">
              <p style={sectionLabel}>{t('harness.surface.chat')}</p>
              <SegmentedChoice label={t('harness.manual.chatLabel')} value={chatManual} vertical options={manualOptions('chat')}
                onChange={(next) => { setNotSaved(!writeChatManualMode(next)); setChatManual(next); }} />
            </div>
            <div data-testid="harness-manual-orb">
              <p style={sectionLabel}>{t('harness.surface.orb')}</p>
              <SegmentedChoice label={t('harness.manual.orbLabel')} value={orbManual} vertical options={manualOptions('orb')}
                onChange={(next) => { setNotSaved(!writeOrbManualMode(next)); setOrbManual(next); }} />
            </div>
          </SettingsCard>
          <SettingsCard title={t('harness.commands.card')}>
            <div data-testid="harness-commands-chat">
              <p style={sectionLabel}>{t('harness.surface.chat')}</p>
              <SegmentedChoice label={t('harness.commands.chatLabel')} value={chatCommands} vertical options={commandsOptions}
                onChange={(next) => setCommands('chat', next)} />
            </div>
            <div data-testid="harness-commands-orb">
              <p style={sectionLabel}>{t('harness.surface.orb')}</p>
              <SegmentedChoice label={t('harness.commands.orbLabel')} value={orbCommands} vertical options={commandsOptions}
                onChange={(next) => setCommands('orb', next)} />
            </div>
          </SettingsCard>
          <SettingsCard wide title={t('harness.locked.card')}>
            <p style={{ ...hint, display: 'flex', alignItems: 'center', gap: 6 }} data-testid="harness-locked">
              <Lock size={11} aria-hidden />
              {t('harness.locked.list')}
            </p>
          </SettingsCard>
          {notSaved && <p role="status" style={{ ...hint, color: 'var(--accent-danger)' }}>{t('harness.notSaved')}</p>}
        </div>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="harness" id="paths" active={tab === 'paths'}>
        {tab === 'paths' && <HarnessPathsPanel t={t} lang={lang} />}
      </SettingsTabPanel>
    </div>
  );
}
