// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CartridgeSection — writing a memory to a drive, and reading one back (doc 66).
 *
 * BETA, and the badge is not decoration: this lot carries the memory databases
 * and the non-secret configuration, nothing else. Everything the panel does not
 * do is said on screen rather than discovered — the documents stay home, the
 * models stay home, and no key envelope goes near the drive.
 *
 * ## The two sentences that are the point of the panel
 *
 * **Before writing.** When vault encryption is armed, the databases on the stick
 * are SQLCipher and the key is not on it: the other machine will want the
 * recovery phrase. When it is NOT armed, the memory travels in the clear on a
 * filesystem with no permissions, and a lost stick is a lost memory. Both are
 * legitimate; only one is safe to be quiet about (doc 66 §4.1, §4.5 — loud at
 * the moment of choosing, silent afterwards).
 *
 * **Before importing.** A vault with the same slug is REPLACED at the next
 * start. Not merged. Saying it after the fact would be the silent loss the
 * governance tenet exists to forbid.
 *
 * ## Two facts about the signature, kept apart
 *
 * `signature` is what the manifest CLAIMS; `signatureChecked` is whether
 * anything verified it. This build writes signatures and cannot recover one, so
 * the panel says "recorded, not verified here" — never "signed by 0x…", which
 * would be an assurance nobody earned.
 *
 * ## 2026-11-14
 *
 * cartridge-feedback-far-and-no-restart: each result is said in the card that
 * produced it (it used to land under the import card whatever acted), the write
 * says WHERE it went, a finished import offers « Restart now » (the vaults wait
 * for the next start), and the size follows the ticked vaults.
 *
 * cartridge-prose-pointers-no-links: the pages this panel sends people to are
 * buttons, not paths written out (« Vaults › Maintenance › … »): « Rename these
 * vaults » for a vault that cannot travel yet, « Enable encryption » under the
 * plaintext warning.
 *
 * Second pass: the banner reads whether encryption is ARMED, not only what the
 * files measure. Armed with vaults still in the clear (a migration a restart
 * finishes), or armed with no vault able to travel, used to say « not
 * encrypted » and offer « Enable encryption » on a page that answers « the
 * vaults are encrypted at rest ». « Restart now » waits for a write or a read in
 * progress: the restart would cut a copy to the drive half way.
 *
 * @module settings/pages/CartridgeSection
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldAlert, Check, Info, RotateCcw } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { humanBytes as human, skipKey, verdictKey } from './cartridgeVerdict';

type Phase = 'loading' | 'ready' | 'failed';

/** Which card a result belongs to: it is shown in that card, under what acted. */
type NoteFrom = 'export' | 'open';

const card: React.CSSProperties = {
  padding: '20px', background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)', borderRadius: '12px',
  display: 'flex', flexDirection: 'column', gap: '14px',
};

const button: React.CSSProperties = {
  padding: '9px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle)',
  background: 'var(--bg-surface)', color: 'var(--text-primary)',
  fontSize: '12px', cursor: 'pointer',
};

/** A door to another Settings page, in the panel's quiet button shape. */
const linkButton: React.CSSProperties = {
  ...button, alignSelf: 'flex-start', padding: '7px 12px', color: 'var(--accent)', border: '1px solid var(--accent)',
};

/** The folder holding the manifest main wrote: where the cartridge is. */
function folderOf(manifestPath: string | undefined): string | null {
  if (!manifestPath) return null;
  const cut = Math.max(manifestPath.lastIndexOf('/'), manifestPath.lastIndexOf('\\'));
  return cut > 0 ? manifestPath.slice(0, cut) : null;
}

export default function CartridgeSection() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('loading');
  const [plan, setPlan] = useState<CartridgePlanDTO | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  /**
   * `warn` is its own kind, not a green with different words: an import that
   * worked AND turned something away is neither a success nor a failure, and
   * painting it green is how a drive that carried a sealed key envelope reads
   * as an ordinary one.
   */
  const [note, setNote] = useState<{ from: NoteFrom; kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  // An import went through: the vaults wait for the next start, offered right here.
  const [imported, setImported] = useState(false);
  const [restarting, setRestarting] = useState(false);

  const [carrier, setCarrier] = useState<string | null>(null);
  const [seen, setSeen] = useState<CartridgeInspectionDTO | null>(null);
  const [incoming, setIncoming] = useState<Set<string>>(new Set());
  // Whether vault encryption is armed here; null when it could not be read
  // (the banner then goes by what the files measure, as it did before).
  const [armed, setArmed] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    const res = await window.mnemo.cartridge.plan();
    if (res?.success && res.data) return res.data;
    throw new Error(res?.error ?? 'plan failed');
  }, []);

  /** Read with the plan, so the banner never shows the unarmed sentence first. Never rejects. */
  const readArmed = useCallback(async (): Promise<boolean | null> => {
    try {
      const res = await withIpcTimeout(window.mnemo.vaultEncryption.status(), 'vaultEncryption.status');
      if (res?.success && res.data) return res.data.armed;
      console.warn('[CartridgeSection] the encryption state did not read:', res?.error);
      return null;
    } catch (err) {
      console.warn('[CartridgeSection] the encryption state did not read:', err);
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([load(), readArmed()])
      .then(([data, isArmed]) => {
        if (cancelled) return;
        setPlan(data);
        setArmed(isArmed);
        setChosen(new Set(data.vaults.map(v => v.slug)));
        setPhase('ready');
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[CartridgeSection] could not read what would travel:', err);
        setPhase('failed');
      });
    return () => { cancelled = true; };
  }, [load, readArmed]);

  const toggle = (set: Set<string>, slug: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(slug)) next.delete(slug); else next.add(slug);
    apply(next);
  };

  const doExport = async () => {
    setNote(null);
    const dir = await window.mnemo.dialog.selectFolder();
    if (!dir) return; // cancelled — say nothing
    setBusy(true);
    try {
      const res = await window.mnemo.cartridge.export(dir, [...chosen]);
      if (res?.success) {
        // Where it went: the folder main wrote the manifest in, else the folder picked.
        const where = folderOf(res.data?.manifestPath) ?? dir;
        setNote({ from: 'export', kind: 'ok', text: t('backup.cartridgeExportedTo', { path: where, n: String(res.data?.vaults ?? 0) }) });
      } else {
        setNote({ from: 'export', kind: 'err', text: t(`backup.cartridge.err${res?.error === 'NOTHING_TO_CARRY' ? 'Nothing' : 'Export'}`) });
      }
    } catch (err) {
      console.error('[CartridgeSection] export failed:', err);
      setNote({ from: 'export', kind: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const doInspect = async () => {
    setNote(null);
    const dir = await window.mnemo.dialog.selectFolder();
    if (!dir) return;
    setBusy(true);
    try {
      const res = await window.mnemo.cartridge.inspect(dir);
      if (res?.success && res.data) {
        setCarrier(dir);
        setSeen(res.data);
        setIncoming(new Set(res.data.vaults.map(v => v.slug)));
        setImported(false);
      } else {
        setNote({ from: 'open', kind: 'err', text: t('backup.cartridge.errInspect') });
      }
    } catch (err) {
      console.error('[CartridgeSection] inspect failed:', err);
      setNote({ from: 'open', kind: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const doImport = async () => {
    if (!carrier) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await window.mnemo.cartridge.import(carrier, [...incoming]);
      if (res?.success) {
        const refused = res.data?.refusedConfig ?? [];
        const ok = t('backup.cartridge.imported', { n: String(res.data?.stagedVaults ?? 0) });
        setImported(true);
        if (refused.length === 0) {
          setNote({ from: 'open', kind: 'ok', text: ok });
        } else {
          // 🚨 A refusal the person never sees is a refusal nobody can act on,
          // and on a drive that carried a sealed envelope it is the ONLY sign
          // anything unusual arrived. The note turns amber rather than green:
          // the import DID work, and something on that drive was turned away.
          //
          // Three reasons, three sentences. Folded into "some settings did not
          // come across" they would read as a hiccup — one of them means a
          // stick tried to replace this machine's master key.
          const said = new Set(refused.map(r => r.why));
          setNote({
            from: 'open',
            kind: 'warn',
            text: [ok, ...[...said].map(w => t(`backup.cartridge.refused.${w}`))].join(' '),
          });
        }
      } else {
        setNote({ from: 'open', kind: 'err', text: t('backup.cartridge.errImport') });
      }
    } catch (err) {
      console.error('[CartridgeSection] import failed:', err);
      setNote({ from: 'open', kind: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  /** The staged vaults are applied at start: restart now rather than « later ». */
  const doRestart = async () => {
    setRestarting(true);
    try {
      const res = await window.mnemo.system.restart();
      if (!res?.success) {
        setNote({ from: 'open', kind: 'err', text: t('backup.cartridgeRestartFailed', { error: res?.error ?? 'FAILED' }) });
        setRestarting(false);
      }
      // On success the app goes down: nothing more to draw.
    } catch (err) {
      console.error('[CartridgeSection] restart failed:', err);
      setNote({ from: 'open', kind: 'err', text: t('backup.cartridgeRestartFailed', { error: String(err) }) });
      setRestarting(false);
    }
  };

  const renderNote = (from: NoteFrom) => {
    if (!note || note.from !== from) return null;
    const tint = note.kind === 'ok'
      ? { bg: 'var(--accent-success-bg, rgba(50,220,130,0.06))', line: 'var(--accent-success-border, rgba(50,220,130,0.2))', fg: 'var(--accent-success-text, rgba(100,240,160,1))' }
      : note.kind === 'warn'
        ? { bg: 'var(--accent-warning-bg, rgba(240,180,60,0.07))', line: 'var(--accent-warning-border, rgba(240,180,60,0.24))', fg: 'var(--accent-warning-text, rgba(245,200,110,1))' }
        : { bg: 'var(--accent-danger-bg, rgba(220,80,80,0.06))', line: 'var(--accent-danger-border, rgba(220,80,80,0.2))', fg: 'var(--accent-danger-text, rgba(240,120,120,1))' };
    return (
      <div
        data-testid="cartridge-note"
        data-kind={note.kind}
        data-from={note.from}
        style={{
          padding: '10px 12px', borderRadius: '8px', fontSize: '12px', lineHeight: 1.5, wordBreak: 'break-word',
          background: tint.bg, border: `1px solid ${tint.line}`, color: tint.fg,
        }}
      >
        {note.text}
      </div>
    );
  };

  const { configBytes, chosenBytes, hasUnnamed, banner, bannerSafe } = whatTravels(plan, chosen, armed);
  const view: CartridgeView = {
    t, plan, chosen, setChosen, busy, toggle, doExport, renderNote, doInspect, seen, incoming, setIncoming, doImport, imported,
    restarting, doRestart, configBytes, chosenBytes, hasUnnamed, banner, bannerSafe,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {phase === 'loading' && (
        <div style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: '10px', fontSize: '12px', color: 'var(--text-muted)' }}>
          <Loader2 size={14} className="mnemo-spin" /> {t('backup.cartridge.loading')}
        </div>
      )}

      {phase === 'failed' && (
        <div style={{ ...card, fontSize: '12px', color: 'var(--text-muted)' }}>
          {t('backup.cartridge.planFailed')}
        </div>
      )}

      {phase === 'ready' && plan && (
        <>
          {exportCard(view, plan)}

          {openCard(view)}
        </>
      )}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Banner = 'encrypted' | 'migrating' | 'armedNoVault' | 'plaintext';

/** Everything the cards read. */
interface CartridgeView {
  t: Translate;
  plan: CartridgePlanDTO | null;
  chosen: Set<string>;
  setChosen: (s: Set<string>) => void;
  busy: boolean;
  toggle: (set: Set<string>, slug: string, apply: (s: Set<string>) => void) => void;
  doExport: () => Promise<void>;
  renderNote: (from: NoteFrom) => JSX.Element | null;
  doInspect: () => Promise<void>;
  seen: CartridgeInspectionDTO | null;
  incoming: Set<string>;
  setIncoming: (s: Set<string>) => void;
  doImport: () => Promise<void>;
  imported: boolean;
  restarting: boolean;
  doRestart: () => Promise<void>;
  configBytes: number;
  chosenBytes: number;
  hasUnnamed: boolean;
  banner: Banner;
  bannerSafe: boolean;
}

/** The size of what is ticked, and what the banner says. */
function whatTravels(plan: CartridgePlanDTO | null, chosen: Set<string>, armed: boolean | null) {
  // The size of what is ticked: the settings files always travel, the vaults
  // only when ticked (cartridgeHandlers: totalBytes = every vault + the config).
  const allVaultBytes = plan ? plan.vaults.reduce((n, v) => n + v.bytes, 0) : 0;
  const configBytes = plan ? Math.max(0, plan.totalBytes - allVaultBytes) : 0;
  const chosenBytes = plan ? plan.vaults.filter(v => chosen.has(v.slug)).reduce((n, v) => n + v.bytes, 0) : 0;
  const hasUnnamed = !!plan?.skipped.some(s => s.reason === 'NO_SLUG');
  // What the banner says. Armed with vaults still in the clear is a migration a
  // restart finishes, even when EVERY travelling vault is still in the clear;
  // armed with no vault able to travel has nothing in the clear at all. Only the
  // last case is « not encrypted », and only it offers « Enable encryption ».
  const migrating = !!plan && plan.plaintextVaults.length > 0
    && (armed === true || plan.plaintextVaults.length < plan.vaults.length);
  const banner: Banner = !plan || plan.encrypted ? 'encrypted'
    : migrating ? 'migrating'
    : armed === true ? 'armedNoVault'
    : 'plaintext';
  const bannerSafe = banner === 'encrypted' || banner === 'armedNoVault';
  return { configBytes, chosenBytes, hasUnnamed, banner, bannerSafe };
}

/** The one thing that must be read BEFORE writing to a stick. */
function bannerBlock(view: CartridgeView, plan: CartridgePlanDTO): JSX.Element {
  const { t, banner, bannerSafe } = view;
  return (
    <div style={{
      display: 'flex', gap: '10px', padding: '10px 12px', borderRadius: '8px',
      background: bannerSafe ? 'var(--accent-success-bg)' : 'var(--accent-danger-bg)',
      border: `1px solid ${bannerSafe ? 'var(--accent-success-border)' : 'var(--accent-danger-border)'}`,
    }}>
      <div style={{ marginTop: '2px', color: bannerSafe ? 'var(--accent-success-text)' : 'var(--accent-danger-text)' }}>
        {bannerSafe ? <Check size={14} /> : <ShieldAlert size={14} />}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }} data-testid="cartridge-encryption">
          {/* 🎭 THREE states of the files, because two of them used to be
              one. "Some of it is encrypted" is not "it is encrypted" and it
              is not "none of it is" either — and the mixed case is the
              reachable one: arming encryption writes the key before the
              sweep rewrites a single database, and the sweep can come back
              MIGRATION_INCOMPLETE with the key already in place. */}
          {banner === 'encrypted'
            ? t('backup.cartridge.encrypted')
            : banner === 'migrating'
              ? `${t('backup.cartridge.mixedEncryption')} ${plan.plaintextVaults.join(', ')}`
              : banner === 'armedNoVault'
                ? t('vaultEncryption.armedStatus')
                : t('backup.cartridge.plaintext')}
        </span>
        {/* Not armed at all: the door to where it is armed. */}
        {banner === 'plaintext' && (
          <button
            type="button" style={linkButton} data-testid="cartridge-enable-encryption"
            onClick={() => openSettingsAt({ page: 'backup', tab: 'security' })}
          >
            {t('vaultEncryption.enableBtn')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Writing a memory to a drive: the banner, the vaults, what stays home, the size. */
function exportCard(view: CartridgeView, plan: CartridgePlanDTO): JSX.Element {
  const { t, chosen, setChosen, busy, toggle, doExport, renderNote, configBytes, chosenBytes, hasUnnamed } = view;
  return (
    <div style={card}>
      <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
        {t('backup.cartridge.exportTitle')}
      </span>

      {/* The one thing that must be read BEFORE writing to a stick. */}
      {bannerBlock(view, plan)}

      {plan.vaults.length === 0 ? (
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('backup.cartridge.noVault')}</span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {plan.vaults.map(v => (
            <label key={v.slug} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={chosen.has(v.slug)}
                onChange={() => toggle(chosen, v.slug, setChosen)}
              />
              <span style={{ color: 'var(--text-primary)' }}>{v.displayName}</span>
              <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{human(v.bytes)}</span>
            </label>
          ))}
        </div>
      )}

      {/* Nothing is dropped in silence: every vault that stays home, with why. */}
      {plan.skipped.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {plan.skipped.map((s, i) => (
            <span key={`${s.displayName}-${i}`} style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              · {s.displayName} — {t(skipKey(s.reason))}
            </span>
          ))}
        </div>
      )}
      {/* The renaming lives in Vaults › Maintenance (one restart). */}
      {hasUnnamed && (
        <button
          type="button" style={linkButton} data-testid="cartridge-rename-vaults"
          onClick={() => openSettingsAt({ page: 'vaults', tab: 'maintenance' })}
        >
          {t('backup.cartridgeRenameVaults')}
        </button>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <button style={{ ...button, opacity: busy || !chosen.size ? 0.5 : 1 }} onClick={doExport} disabled={busy || !chosen.size}>
          {busy ? <Loader2 size={12} className="mnemo-spin" /> : null} {t('backup.cartridge.exportAction')}
        </button>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }} data-testid="cartridge-size">
          {t('backup.cartridge.size', { size: human(configBytes + chosenBytes) })}
        </span>
      </div>

      {renderNote('export')}

      <span style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        <Info size={11} style={{ verticalAlign: '-1px', marginRight: '4px' }} />
        {t('backup.cartridge.notCarried')}
      </span>
    </div>
  );
}

/** What the opened drive holds: its verdict, its signature, its vaults and the import. */
function seenBlock(view: CartridgeView, seen: CartridgeInspectionDTO): JSX.Element {
  const { t, busy, toggle, incoming, setIncoming, doImport } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <span style={{ fontSize: '12px', color: seen.verdict.ok ? 'var(--text-primary)' : 'var(--accent-danger-text, rgba(240,120,120,1))' }}>
        {t(verdictKey(seen.verdict))}
      </span>

      {seen.signature && (
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
          {t(seen.signatureChecked ? 'backup.cartridge.signatureChecked' : 'backup.cartridge.signatureRecorded',
            { wallet: `${seen.signature.wallet.slice(0, 6)}…${seen.signature.wallet.slice(-4)}` })}
        </span>
      )}

      {seen.unclean && (
        <span style={{ fontSize: '11px', color: 'var(--accent-warning-text, rgba(240,180,120,1))' }}>
          {t('backup.cartridge.unclean', { host: seen.unclean.host })}
        </span>
      )}

      {seen.verdict.ok && seen.vaults.length > 0 && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {seen.vaults.map(v => (
              <label key={v.slug} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={incoming.has(v.slug)}
                  onChange={() => toggle(incoming, v.slug, setIncoming)}
                />
                <span style={{ color: 'var(--text-primary)' }}>{v.displayName}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{human(v.bytes)}</span>
              </label>
            ))}
          </div>
          <span style={{ fontSize: '12px', color: 'var(--accent-warning-text, rgba(240,180,120,1))', lineHeight: 1.5 }}>
            {t('backup.cartridge.replaceWarning')}
          </span>
          <div>
            <button style={{ ...button, opacity: busy || !incoming.size ? 0.5 : 1 }} onClick={doImport} disabled={busy || !incoming.size}>
              {t('backup.cartridgeImport')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Reading a memory back from a drive, and the restart that applies it. */
function openCard(view: CartridgeView): JSX.Element {
  const { t, busy, renderNote, doInspect, seen, imported, restarting, doRestart } = view;
  return (
    <div style={card}>
      <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
        {t('backup.cartridge.openTitle')}
      </span>
      <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('backup.cartridge.openDesc')}
      </span>

      <div>
        <button style={{ ...button, opacity: busy ? 0.5 : 1 }} onClick={doInspect} disabled={busy}>
          {t('backup.cartridge.openAction')}
        </button>
      </div>

      {seen && seenBlock(view, seen)}

      {renderNote('open')}

      {/* Not while a write or a read is going: the app would exit in the
          middle of a copy to the drive. Main removes the earlier manifest
          before the first copy (doc 169 §11.7), so a cut export leaves no
          manifest at all: the drive then holds no cartridge until the next
          whole export. */}
      {imported && (
        <button
          type="button" style={{ ...linkButton, display: 'inline-flex', alignItems: 'center', gap: '6px', opacity: restarting || busy ? 0.5 : 1 }}
          disabled={restarting || busy} onClick={() => { void doRestart(); }} data-testid="cartridge-restart"
        >
          {restarting ? <Loader2 size={12} className="mnemo-spin" /> : <RotateCcw size={12} />}
          {t('backup.cartridgeRestartNow')}
        </button>
      )}
    </div>
  );
}
