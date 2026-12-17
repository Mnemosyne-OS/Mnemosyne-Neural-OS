// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * IngestGapCard — what did NOT enter memory, said once, when a wave settles.
 *
 * DocWatch has always been loud about what enters and silent about what does
 * not. Two of those silences were capability gaps rather than decisions: an
 * image sitting in a watched folder with image ingestion off left no event, no
 * registry row and no number anywhere; and a document parked waiting for an
 * engine had a retry that only ever fired on its own, when a model download
 * happened to finish.
 *
 * This card is the sentence, and the buttons that act on it. It rides the
 * existing wave-card stack: non-modal, dismissable, and it never appears for a
 * scope no watcher ran over (see ingestGapModel — absent is not zero).
 *
 * @module components/shell/IngestGapCard
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { useI18n } from '../../i18n/useI18n';
import {
  gapLines, shouldShowCard,
  type GapActionId, type GapEngineState, type GapLine,
} from './ingestGapModel';

interface Props {
  vaultId: string;
  vaultName: string;
  /** The human closed the card. */
  onDismiss: () => void;
  /** There was nothing to say — the parent drops the card without rendering it. */
  onEmpty: () => void;
}

const HEAVY_OCR_ID = 'mineru';

const lineBtn = (accent: boolean): React.CSSProperties => ({
  padding: '4px 9px', borderRadius: 6, cursor: 'pointer', flex: 'none',
  fontSize: 10.5, fontWeight: accent ? 600 : 400, whiteSpace: 'nowrap',
  background: accent ? 'rgba(167,139,250,0.16)' : 'var(--bg-surface)',
  border: accent ? '1px solid rgba(167,139,250,0.45)' : '1px solid var(--border-subtle)',
  color: accent ? 'hsla(258,85%,78%,1)' : 'var(--text-secondary)',
});

/**
 * Reads the two engine surfaces the card needs.
 *
 * Every field degrades to its most conservative value on a failed call: a
 * status nobody could read must not make the card claim an engine is ready.
 * The consequence of guessing wrong here is a button that does nothing.
 */
async function readEngines(): Promise<GapEngineState> {
  const state: GapEngineState = {
    imagesEnabled: false, imageEngineReady: false, imageOcrEnabled: false,
    ocrEngineId: null, ocrEngineLabel: null, ocrEngineReady: false,
    heavyOcrReady: false, heavyOcrId: null,
  };

  try {
    const theia = await window.mnemo.theia.status();
    if (theia.success && theia.data) {
      state.imagesEnabled = theia.data.config.enabled;
      state.imageOcrEnabled = theia.data.config.ocrImages;
      // BOTH, deliberately: the sidecar without its weights ingests nothing,
      // and "ready" here decides whether the button offers a switch or a
      // download.
      state.imageEngineReady = theia.data.engineReady && theia.data.modelReady;
    }
  } catch (err) {
    console.warn('[GAPS] theia status failed:', err);
  }

  try {
    const ocr = await window.mnemo.ocr.engines();
    if (ocr.success && ocr.data) {
      const active = ocr.data.active;
      state.ocrEngineId = active ?? null;
      state.ocrEngineLabel = ocr.data.engines.find(e => e.id === active)?.label ?? null;
      // The heavy engine is named by the catalogue, never assumed to exist: a
      // build that ships only the light tier must not offer an upgrade to it.
      state.heavyOcrId = ocr.data.engines.some(e => e.id === HEAVY_OCR_ID) ? HEAVY_OCR_ID : null;
      if (active) {
        const st = await window.mnemo.ocr.status(active);
        state.ocrEngineReady = st.success && st.data?.ready === true;
      }
      if (state.heavyOcrId) {
        const st = await window.mnemo.ocr.status(state.heavyOcrId);
        state.heavyOcrReady = st.success && st.data?.ready === true;
      }
    }
  } catch (err) {
    console.warn('[GAPS] ocr engines failed:', err);
  }

  return state;
}

/** What an action reads and writes. */
interface ActionDeps {
  t: ReturnType<typeof useI18n>['t'];
  vaultId: string;
  engines: GapEngineState | null;
  setError: (v: string | null) => void;
  setDone: (v: string | null) => void;
}

/** Images on. */
async function enableImages({ t, setError, setDone }: ActionDeps): Promise<void> {
  const res = await window.mnemo.theia.setEnabled(true);
  if (!res.success) { setError(res.error ?? 'unknown'); return; }
  setDone(t('ingestGaps.doneImagesOn'));
}

/** The image engine: the sidecar, then its weights. */
async function installImageEngine({ t, setError, setDone }: ActionDeps): Promise<void> {
  // Two steps, in order, because the weights are useless without the
  // sidecar. Each failure is reported as itself: "install failed" and
  // "download failed" send the human to different places.
  const inst = await window.mnemo.theia.install();
  if (!inst.success) { setError(inst.error ?? 'unknown'); return; }
  const dl = await window.mnemo.theia.downloadModel();
  if (!dl.success) { setError(dl.error ?? 'unknown'); return; }
  setDone(t('ingestGaps.doneEngineReady'));
}

/** Reading the words printed on images, from now on. */
async function enableImageOcr({ t, setError, setDone }: ActionDeps): Promise<void> {
  const res = await window.mnemo.theia.setOcrImages(true);
  if (!res.success) { setError(res.error ?? 'unknown'); return; }
  // Says exactly what it did: from now on. Already-ingested images keep
  // the text they were ingested with, and promising otherwise here
  // would be a claim about files this button never touches.
  setDone(t('ingestGaps.doneImageOcrOn'));
}

/** The OCR engine downloaded: the active one, or the heavy one for an upgrade. */
async function downloadOcrEngine(action: 'installOcrEngine' | 'upgradeOcrEngine', { t, engines, setError, setDone }: ActionDeps): Promise<void> {
  const target = action === 'upgradeOcrEngine'
    ? (engines?.heavyOcrId ?? HEAVY_OCR_ID)
    : (engines?.ocrEngineId ?? 'rapidocr');
  const res = await window.mnemo.ocr.download(target);
  if (!res.success) { setError(res.error ?? 'unknown'); return; }
  // Downloading the heavy engine does NOT select it: which engine reads
  // documents is the human's setting, and silently switching it would
  // change every future ingestion from a button labelled "install".
  setDone(t('ingestGaps.doneOcrInstalled'));
}

/** The parked documents queued again, and how many had vanished. */
async function retryPending({ t, vaultId, setError, setDone }: ActionDeps): Promise<void> {
  const res = await window.mnemo.docwatch.retryPending(vaultId);
  if (!res.success || !res.data) { setError(res.error ?? 'unknown'); return; }
  const { queued, vanished } = res.data;
  setDone(
    t('ingestGaps.doneRetried').replace('{count}', String(queued))
    + (vanished > 0
      ? ' ' + t('ingestGaps.doneRetriedVanished').replace('{count}', String(vanished))
      : ''),
  );
}

/** One action, by its id. */
// Not async: it hands back the action's own promise, adding no tick before the refresh.
function runAction(action: GapActionId, d: ActionDeps): Promise<void> {
  switch (action) {
    case 'enableImages': return enableImages(d);
    case 'installImageEngine': return installImageEngine(d);
    case 'enableImageOcr': return enableImageOcr(d);
    case 'installOcrEngine':
    case 'upgradeOcrEngine': return downloadOcrEngine(action, d);
    case 'retryPending': return retryPending(d);
  }
}

/** The first read: the card shows only when a gap needs saying; otherwise the parent drops it. */
function loadCard(
  vaultId: string,
  onEmptyRef: { current: () => void },
  setReport: (v: IngestGapReport) => void,
  setEngines: (v: GapEngineState) => void,
): () => void {
  let alive = true;
  void (async () => {
    try {
      const [gaps, eng] = await Promise.all([
        window.mnemo.docwatch.getIngestGaps(vaultId),
        readEngines(),
      ]);
      if (!alive) return;
      if (!gaps.success || !gaps.data) {
        // A report we could not read is not an empty report, but there is
        // nothing to show either — log it and drop the card silently rather
        // than interrupting the human with our own plumbing.
        console.warn('[GAPS] getIngestGaps failed:', gaps.error);
        onEmptyRef.current();
        return;
      }
      if (!shouldShowCard(gaps.data, eng)) { onEmptyRef.current(); return; }
      setReport(gaps.data);
      setEngines(eng);
    } catch (err) {
      console.warn('[GAPS] card load failed:', err);
      if (alive) onEmptyRef.current();
    }
  })();
  return () => { alive = false; };
}

/** The numbers read again after an action. */
async function runRefresh(
  vaultId: string,
  setReport: (v: IngestGapReport) => void,
  setEngines: (v: GapEngineState) => void,
): Promise<void> {
  try {
    const [gaps, eng] = await Promise.all([
      window.mnemo.docwatch.getIngestGaps(vaultId),
      readEngines(),
    ]);
    if (gaps.success && gaps.data) setReport(gaps.data);
    setEngines(eng);
  } catch (err) {
    console.warn('[GAPS] refresh failed:', err);
  }
}

/** What the parts of the card read. */
interface CardView {
  t: ReturnType<typeof useI18n>['t'];
  busy: GapActionId | null;
  run: (action: GapActionId) => Promise<void>;
  label: (action: GapActionId) => string;
}

/** One gap: its sentence, and the buttons that act on it. */
function gapLine(line: GapLine, view: CardView): JSX.Element {
  const { t, busy, run, label } = view;
  return (
    <div key={line.key} style={{
      display: 'flex', alignItems: 'center', gap: 8,
      padding: '6px 8px', borderRadius: 7, background: 'rgba(255,255,255,0.03)',
    }}>
      <span style={{ flex: 1, fontSize: 11, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
        {Object.entries(line.vars ?? {}).reduce(
          (s, [k, v]) => s.replace(`{${k}}`, v),
          t(`ingestGaps.line.${line.key}${line.vars?.exts ? 'Exts' : ''}`)
            .replace('{count}', String(line.count)),
        )}
      </span>
      {line.also && (
        <button
          disabled={busy !== null}
          onClick={() => void run(line.also as GapActionId)}
          style={lineBtn(false)}
        >{label(line.also)}</button>
      )}
      {line.action && (
        <button
          disabled={busy !== null}
          onClick={() => void run(line.action as GapActionId)}
          style={lineBtn(line.key !== 'ocrRead')}
        >{label(line.action)}</button>
      )}
    </div>
  );
}

/** LICENSE_REQUIRED has its own sentence; any other code is shown raw. */
function errorBox(t: ReturnType<typeof useI18n>['t'], error: string): JSX.Element {
  return (
    <div style={{
      fontSize: 10.5, lineHeight: 1.4, padding: '6px 8px', borderRadius: 6,
      color: 'hsla(0,75%,68%,1)', background: 'rgba(239,68,68,0.10)',
      border: '1px solid rgba(239,68,68,0.35)', wordBreak: 'break-word',
    }}>
      {/* LICENSE_REQUIRED has its own sentence: "the download failed" would
          send someone hunting a network problem they do not have. Any other
          code is shown RAW next to the generic line rather than folded into
          a wording that pretends to know what happened. */}
      {error === 'LICENSE_REQUIRED'
        ? t('ingestGaps.licenseRequired')
        : t('ingestGaps.error').replace('{error}', error)}
    </div>
  );
}


export default function IngestGapCard({ vaultId, vaultName, onDismiss, onEmpty }: Props) {
  const { t } = useI18n();
  const [report, setReport] = useState<IngestGapReport | null>(null);
  const [engines, setEngines] = useState<GapEngineState | null>(null);
  const [busy, setBusy] = useState<GapActionId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // The parent passes inline arrows, so `onEmpty` is a new function on every one
  // of its renders. In the dependency array that would re-run the whole fetch
  // each time a SIBLING card changes; through a ref the effect depends on the
  // vault alone, which is the only thing that actually changes the answer.
  const onEmptyRef = useRef(onEmpty);
  onEmptyRef.current = onEmpty;

  useEffect(() => loadCard(vaultId, onEmptyRef, setReport, setEngines), [vaultId]);

  /**
   * Re-reads the numbers after an action.
   *
   * Without this the card keeps showing the count the action just changed, and
   * a human who pressed "reprendre" watches the same "7 en attente" sit there
   * as if nothing happened.
   */
  const refresh = useCallback(() => runRefresh(vaultId, setReport, setEngines), [vaultId]);

  const run = useCallback(async (action: GapActionId) => {
    setBusy(action);
    setError(null);
    setDone(null);
    try {
      await runAction(action, { t, vaultId, engines, setError, setDone });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }, [engines, refresh, t, vaultId]);

  if (!report || !engines) return null;
  const lines = gapLines(report, engines);
  // Every gap was closed while the card was open. Saying so beats vanishing:
  // a card that disappears reads as the same failure with an animation.
  const cleared = lines.length === 0;

  const label = (action: GapActionId): string =>
    busy === action ? t('ingestGaps.working') : t(`ingestGaps.act.${action}`);

  const view: CardView = { t, busy, run, label };


  return (
    <div style={{
      background: 'var(--bg-menu)', border: '1px solid rgba(251,191,36,0.35)',
      borderRadius: 12, padding: '13px 14px',
      boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 14 }}>◔</span>
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('ingestGaps.title').replace('{vault}', vaultName)}
        </span>
        <button
          onClick={onDismiss}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
          aria-label={t('ingestGaps.dismiss')}
        >×</button>
      </div>

      {cleared
        ? <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'hsla(140,60%,60%,1)' }}>
            {t('ingestGaps.cleared')}
          </div>
        : lines.map(line => gapLine(line, view))}

      {done && (
        <div style={{ fontSize: 10.5, lineHeight: 1.45, color: 'hsla(140,60%,60%,1)' }}>{done}</div>
      )}
      {error && errorBox(t, error)}
    </div>
  );
}
