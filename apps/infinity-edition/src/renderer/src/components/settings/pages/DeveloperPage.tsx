// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DeveloperPage — the hidden dev-mode options panel.
 *
 * Only reachable once dev mode is unlocked (About → tap the version 8×). Hosts the
 * demo/testing toggles; today just "simulate an unlicensed wallet", but it's the
 * single place future demo switches hang off (each is a `useDevFlag` key). Turning
 * dev mode off here hides the whole page again.
 *
 * Every toggle is DISPLAY/TEST-only — none touch real data, on-chain state, or
 * other users.
 */
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import {
  useDevFlag, setDevFlag, setDevMode, useDevValue, setDevValue,
  DEV_FLAG_UNLICENSED, DEV_FLAG_BETA_QUEST, DEV_FLAG_NO_INTELLIGENCE, DEV_FLAG_FAR_VIEW_INTRO,
  DEV_FLAG_FEEDBACK_NUDGE, DEV_FLAG_WHATS_NEW, DEV_FLAG_LICENSE_OFFER, DEV_FLAG_HUB_ADVISORY,
  DEV_FLAG_VOICE_THINKING_AB,
} from '../../../lib/devMode';
import { useBugReport } from '../../feedback/bugReportContext';
import { previewGift } from '../../gifts/useGiftWatch';
import type { GiftEvent } from '../../gifts/giftWatchModel';
import { HairlineToggle } from '../../ui/HairlineToggle';
import OrbConsentModal from '../../shell/voice/OrbConsentModal';
import { HermesConsentDialog } from './web/HermesConsentDialog';
import { useEffect, useState } from 'react';
import {
  startSimulation, stopSimulation, isSimulating, DEFAULT_SIMULATION,
} from '../../../lib/devWorkSimulator';

/**
 * Turning developer mode off turns every switch of this page off with it
 * (2026-11-14, dev-flags-survive-dev-mode-off). The clearing lives in
 * `setDevMode(false)` itself (lib/devMode `DEV_SWITCHES`), so any other way
 * of turning the mode off clears them too, the paid voice A/B included.
 */
function turnDevModeOff(): void {
  // The pretend backlog would keep filling the work card with invented rows.
  stopSimulation();
  setDevMode(false);
}

/** A labelled on/off switch row. */
function ToggleRow({
  label, desc, on, onChange,
}: { label: string; desc: string; on: boolean; onChange: (next: boolean) => void }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '16px', padding: '14px 16px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{label}</div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>{desc}</div>
      </div>
      <HairlineToggle on={on} onToggle={() => onChange(!on)} />
    </div>
  );
}

/**
 * A backlog of any size, for looking at the work card.
 *
 * A real one means writing thousands of files and waiting for them, which is
 * what the load script does and why it was "pas assez de volume". Every row it
 * produces is flagged, and the card prints that flag: an invented census next
 * to a measured one, told apart by nothing, would be the exact failure the card
 * exists to avoid.
 */
function WorkSimulatorRow({ t }: { t: (k: string) => string }) {
  const [running, setRunning] = useState(isSimulating());
  const [files, setFiles] = useState(DEFAULT_SIMULATION.files);

  // The simulation is a module-level interval: leaving it running after the
  // page is gone would leave rows on the card with no switch left to stop them.
  useEffect(() => () => { stopSimulation(); }, []);

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '16px', padding: '14px 16px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('developer.workSimLabel')}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>
          {t('developer.workSimDesc')}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <input
            type="number"
            min={1}
            max={1000000}
            value={files}
            onChange={(e) => setFiles(Math.max(1, Number(e.target.value) || 1))}
            aria-label={t('developer.workSimFiles')}
            style={{
              width: 96, padding: '5px 8px', borderRadius: 7, fontSize: 12,
              background: 'var(--bg-void, rgba(0,0,0,0.2))', color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }}
          />
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('developer.workSimFiles')}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          if (running) { stopSimulation(); setRunning(false); return; }
          startSimulation({ files });
          setRunning(true);
        }}
        style={{
          flexShrink: 0, padding: '8px 14px', borderRadius: '8px', cursor: 'pointer',
          border: '1px solid var(--border-subtle)', background: 'transparent',
          color: running ? 'var(--accent-warning-text, #e0a030)' : 'var(--text-secondary)',
          fontSize: '12px', fontWeight: 600,
        }}
      >
        {t(running ? 'developer.workSimStop' : 'developer.workSimStart')}
      </button>
    </div>
  );
}

/**
 * Open the real bug report, against this page.
 *
 * A button rather than a toggle, because unlike the panels above this one is
 * not hidden by any condition: it opens from every window header at any time,
 * and the only thing a developer lacks is a reason to press it.
 *
 * ⚠️ It is the REAL modal on the REAL diagnostics of this machine, and its send
 * button really sends. A preview built on a fabricated payload would defeat the
 * one thing that panel exists for.
 *
 * 🪤 `available` is false when no BugReportProvider is mounted, which is what a
 * bare window and every test get. The row says so rather than offering a button
 * that cannot work.
 */
function BugReportRow({ t }: { t: (k: string) => string }) {
  const bug = useBugReport();

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '16px', padding: '14px 16px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('developer.bugReportLabel')}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>
          {t(bug.available ? 'developer.bugReportDesc' : 'developer.bugReportUnavailable')}
        </div>
      </div>
      <button
        type="button"
        disabled={!bug.available}
        data-testid="dev-open-bug-report"
        onClick={() => bug.open({ surface: 'developer', title: t('developer.title') })}
        style={{
          flexShrink: 0, padding: '8px 14px', borderRadius: '8px',
          cursor: bug.available ? 'pointer' : 'default',
          border: '1px solid var(--border-subtle)', background: 'transparent',
          color: bug.available ? 'var(--text-secondary)' : 'var(--text-muted)',
          fontSize: '12px', fontWeight: 600,
        }}
      >
        {t('developer.bugReportOpen')}
      </button>
    </div>
  );
}

/**
 * Raise a gift celebration for something that did not arrive.
 *
 * Three buttons rather than a toggle: a celebration is a one-shot, and a switch
 * that keeps one pinned on screen is not what it looks like in the field.
 *
 * ⚠️ Nothing is written and no balance moves. The panel is the real one, and
 * the amount on the credits preview is a stated example rather than a reading:
 * a preview that showed a made-up figure as if it were measured would be the
 * exact defect this whole rail is built to avoid.
 */
function GiftPreviewRow({ t }: { t: (k: string) => string }) {
  const buttons: Array<{ key: string; label: string; event: GiftEvent }> = [
    { key: 'license', label: t('developer.giftLicense'), event: { kind: 'license', purchased: false } },
    { key: 'bought', label: t('developer.giftLicenseBought'), event: { kind: 'license', purchased: true } },
    // $5.00 as an example arrival, not as anyone's balance.
    { key: 'credits', label: t('developer.giftCredits'), event: { kind: 'credits', amountMicro: 5_000_000, purchased: false } },
  ];

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '16px', padding: '14px 16px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('developer.giftLabel')}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>
          {t('developer.giftDesc')}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {buttons.map(b => (
          <button
            key={b.key}
            type="button"
            data-testid={`dev-gift-${b.key}`}
            onClick={() => previewGift(b.event)}
            style={{
              padding: '8px 12px', borderRadius: '8px', cursor: 'pointer',
              border: '1px solid var(--border-subtle)', background: 'transparent',
              color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 600,
            }}
          >
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The warning dialogs a person reads before a feature starts, on demand.
 *
 * Each one is otherwise seen once, at the moment it guards. One button per
 * dialog: a new warning dialog adds one entry to `dialogs`.
 *
 * ⚠️ Nothing is written. The orb's text opens in `preview` (accepting closes
 * it, no store, no journal). The Hermes dialog only explains: WebSettings
 * records that consent, so its confirm here just closes it.
 */
function WarningDialogsRow({ t }: { t: (k: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const close = () => setOpen(null);

  const dialogs: Array<{ key: string; label: string; render: () => React.JSX.Element }> = [
    { key: 'orb', label: t('voice.consent.settingsTitle'), render: () => <OrbConsentModal mode="preview" onDismiss={close} /> },
    { key: 'hermes', label: t('web.consentTitle'), render: () => <HermesConsentDialog onCancel={close} onConfirm={close} /> },
  ];
  const shown = dialogs.find(d => d.key === open);

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '16px', padding: '14px 16px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('developer.warningDialogsLabel')}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>
          {t('developer.warningDialogsDesc')}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {dialogs.map(d => (
          <button
            key={d.key}
            type="button"
            data-testid={`dev-warning-${d.key}`}
            onClick={() => setOpen(d.key)}
            style={{
              padding: '8px 12px', borderRadius: '8px', cursor: 'pointer',
              border: '1px solid var(--border-subtle)', background: 'transparent',
              color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 600,
            }}
          >
            {d.label}
          </button>
        ))}
      </div>
      {shown?.render()}
    </div>
  );
}

/**
 * The cartridge security advisory (doc 39 §8), which nobody can otherwise see.
 *
 * A SELECTOR rather than a switch: one card and two stacked are different
 * things to look at, and the second is the only way to check that dismissing
 * one takes down only the one it belongs to.
 *
 * ⚠️ Nothing is written and the previewed cartridges are invented — see
 * `DEV_FLAG_HUB_ADVISORY`. The line underneath is the opposite: it is what main
 * ACTUALLY answered just now, which is the only way to tell "the catalog says
 * nothing" from "nobody could be asked", the two silences this surface has.
 */
function SecurityAdvisoryRow({ t }: { t: (k: string) => string }) {
  const choice = useDevValue(DEV_FLAG_HUB_ADVISORY);
  const [real, setReal] = useState<HubSecurityStatus | 'asking' | 'failed' | null>(null);

  const ask = () => {
    setReal('asking');
    window.mnemo.hubSecurity.status()
      .then(res => setReal(res.success ? res.data : 'failed'))
      .catch(() => setReal('failed'));
  };

  // 🎭 An unverified catalog has NO advisory count. Printing "0" there would be
  // the app reporting a measurement nobody took, on the one line that exists to
  // say which silence this is.
  const readout = real === null ? t('developer.hubAdvisoryNotAsked')
    : real === 'asking' ? '…'
    : real === 'failed' ? t('developer.hubAdvisoryFailed')
    : `${real.source} · ${real.verified ? t('developer.hubAdvisorySigned') : t('developer.hubAdvisoryUnsigned')} · ${real.verified ? real.advisories.length : '—'}`;

  const options: Array<{ key: string; value: string; label: string }> = [
    { key: 'off', value: '', label: t('developer.hubAdvisoryOff') },
    { key: 'one', value: '1', label: t('developer.hubAdvisoryOne') },
    { key: 'two', value: '2', label: t('developer.hubAdvisoryTwo') },
  ];

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '16px', padding: '14px 16px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('developer.hubAdvisoryLabel')}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>
          {t('developer.hubAdvisoryDesc')}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: '6px' }}>
          <span
            data-testid="dev-hub-advisory-readout"
            style={{ fontSize: '10.5px', fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)' }}
          >
            {t('developer.hubAdvisoryReal')} {readout}
          </span>
          <button
            type="button"
            data-testid="dev-hub-advisory-ask"
            onClick={ask}
            style={{
              padding: '2px 8px', borderRadius: 6, cursor: 'pointer',
              border: '1px solid var(--border-subtle)', background: 'transparent',
              color: 'var(--text-muted)', fontSize: '10.5px',
            }}
          >
            {t('developer.hubAdvisoryCheck')}
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {options.map(o => {
          const on = choice === o.value;
          return (
            <button
              key={o.key}
              type="button"
              aria-pressed={on}
              data-testid={`dev-hub-advisory-${o.key}`}
              onClick={() => setDevValue(DEV_FLAG_HUB_ADVISORY, o.value)}
              style={{
                padding: '8px 12px', borderRadius: '8px', cursor: 'pointer',
                border: '1px solid ' + (on ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'),
                background: on ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)' : 'transparent',
                color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontSize: '12px', fontWeight: 600,
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function DeveloperPage() {
  const { t } = useI18n();
  const simUnlicensed = useDevFlag(DEV_FLAG_UNLICENSED);
  const forceBetaQuest = useDevFlag(DEV_FLAG_BETA_QUEST);
  const forceNoIntelligence = useDevFlag(DEV_FLAG_NO_INTELLIGENCE);
  const forceFarViewIntro = useDevFlag(DEV_FLAG_FAR_VIEW_INTRO);
  const forceFeedbackNudge = useDevFlag(DEV_FLAG_FEEDBACK_NUDGE);
  const forceWhatsNew = useDevFlag(DEV_FLAG_WHATS_NEW);
  const forceLicenseOffer = useDevFlag(DEV_FLAG_LICENSE_OFFER);
  const voiceThinkingAb = useDevFlag(DEV_FLAG_VOICE_THINKING_AB);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '640px' }}>
      {/* No emoji in chrome — doc 59 §1.3. */}
      <SettingsPageHeader title={t('developer.title')} subtitle={t('developer.subtitle')} />

      {/* Toggles */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <ToggleRow
          label={t('developer.unlicensedLabel')}
          desc={t('developer.unlicensedDesc')}
          on={simUnlicensed}
          onChange={(next) => setDevFlag(DEV_FLAG_UNLICENSED, next)}
        />
        <ToggleRow
          label={t('developer.betaQuestLabel')}
          desc={t('developer.betaQuestDesc')}
          on={forceBetaQuest}
          onChange={(next) => setDevFlag(DEV_FLAG_BETA_QUEST, next)}
        />
        <ToggleRow
          label={t('developer.noIntelligenceLabel')}
          desc={t('developer.noIntelligenceDesc')}
          on={forceNoIntelligence}
          onChange={(next) => setDevFlag(DEV_FLAG_NO_INTELLIGENCE, next)}
        />
        <ToggleRow
          label={t('farView.devLabel')}
          desc={t('farView.devDesc')}
          on={forceFarViewIntro}
          onChange={(next) => setDevFlag(DEV_FLAG_FAR_VIEW_INTRO, next)}
        />
        <ToggleRow
          label={t('developer.feedbackNudgeLabel')}
          desc={t('developer.feedbackNudgeDesc')}
          on={forceFeedbackNudge}
          onChange={(next) => setDevFlag(DEV_FLAG_FEEDBACK_NUDGE, next)}
        />
        <ToggleRow
          label={t('whatsNew.devLabel')}
          desc={t('whatsNew.devDesc')}
          on={forceWhatsNew}
          onChange={(next) => setDevFlag(DEV_FLAG_WHATS_NEW, next)}
        />
        <ToggleRow
          label={t('licenseOffer.devLabel')}
          desc={t('licenseOffer.devDesc')}
          on={forceLicenseOffer}
          onChange={(next) => setDevFlag(DEV_FLAG_LICENSE_OFFER, next)}
        />
        <ToggleRow
          label={t('developer.voiceThinkingAbLabel')}
          desc={t('developer.voiceThinkingAbDesc')}
          on={voiceThinkingAb}
          onChange={(next) => {
            setDevFlag(DEV_FLAG_VOICE_THINKING_AB, next);
            // It spends cloud calls: the journal says when it was switched, so a
            // silent A/B can be told apart from one nobody turned on.
            window.mnemo.logs?.note?.(`[voice] A/B with and without reasoning switched ${next ? 'ON' : 'OFF'}`);
          }}
        />
        <BugReportRow t={t} />
        <GiftPreviewRow t={t} />
        <WarningDialogsRow t={t} />
        <SecurityAdvisoryRow t={t} />
        <WorkSimulatorRow t={t} />
      </div>

      {/* Turn dev mode off — pinned below, visually separated. */}
      <div style={{
        marginTop: '8px', paddingTop: '16px', borderTop: '1px solid var(--border-subtle)',
        display: 'flex', alignItems: 'center', gap: '16px',
      }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>{t('developer.disableTitle')}</div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>{t('developer.disableDesc')}</div>
        </div>
        <button
          type="button"
          onClick={turnDevModeOff}
          data-testid="dev-mode-off"
          style={{
            flexShrink: 0, padding: '8px 14px', borderRadius: '8px', cursor: 'pointer',
            border: '1px solid var(--border-subtle)', background: 'transparent',
            color: 'var(--text-muted)', fontSize: '12px', fontWeight: 600,
          }}
        >
          {t('developer.disable')}
        </button>
      </div>
    </div>
  );
}
