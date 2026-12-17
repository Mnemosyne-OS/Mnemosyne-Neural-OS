// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LicenseOfferHost — offers a free licence, once: to an early tester after an
 * update, and since 2026-10-23 to a new profile after onboarding.
 *
 * Mounted by App next to WhatsNewHost, under the same gate (primary window,
 * profile, splash gone). The first launch that finds no mark writes it
 * ELIGIBLE on the spot, with its ORIGIN read from the same `whatsNew:status`
 * the notes use (`originOf`: the notes come up = an update, otherwise a new
 * profile). Written at once because the app may be quit before the offer is
 * answered.
 *
 * It never stacks on another first-launch modal. It waits for the notes of an
 * update to close ({@link WHATS_NEW_CLOSED_EVENT}) and for the far view's
 * introduction that follows onboarding to close
 * ({@link FAR_VIEW_INTRO_DONE_EVENT}); App queues that introduction before
 * the profile flips, so it is already pending when this host mounts.
 *
 * Dev preview (`DEV_FLAG_LICENSE_OFFER`): every machine it is built on is a
 * licence holder or a fresh profile, so nobody could see it. Forced, it
 * ignores what storage remembers, writes nothing, and still waits for the
 * notes if they are on screen.
 *
 * @module components/licenseOffer/LicenseOfferHost
 */
import { Suspense, useCallback, useEffect, useState } from 'react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useI18n } from '../../i18n/useI18n';
import { useDevMode, useDevFlag, DEV_FLAG_LICENSE_OFFER, DEV_FLAG_WHATS_NEW } from '../../lib/devMode';
import { readLicenseVerdict } from '../widgets/wallet/walletShared';
import { useLicensed } from '../../lib/useLicensed';
import { closedForAnotherWindow, WHATS_NEW_CLOSED_EVENT } from '../whatsNew/whatsNewModel';
import { useAfterFirstBoard } from '../../lib/firstBoardClock';
import { FAR_VIEW_INTRO_DONE_EVENT, FAR_VIEW_INTRO_EVENT, farViewIntroPending } from '../canvas/farViewIntroStore';
import {
  LICENSE_OFFER_ACTIVE, LICENSE_OFFER_FIRST_LAUNCH_DELAY_MS, decideOffer, originOf, readOfferMark, readOfferOrigin, writeOfferMark, writeOfferOrigin,
} from './licenseOfferModel';

const LicenseOfferDialog = lazyWithRetry(() => import('./LicenseOfferDialog'), { name: 'LicenseOfferDialog' });

/** Rule 9: the status call gets an end. A silent bridge means no offer this launch. */
const STATUS_TIMEOUT_MS = 15_000;

export default function LicenseOfferHost() {
  const { lang } = useI18n();
  const devMode = useDevMode();
  const offerFlag = useDevFlag(DEV_FLAG_LICENSE_OFFER);
  const notesFlag = useDevFlag(DEV_FLAG_WHATS_NEW);
  const forced = devMode && offerFlag;
  const notesForced = devMode && notesFlag;

  const [mark, setMark] = useState(readOfferMark);
  const [origin, setOrigin] = useState(readOfferOrigin);
  /** The far view's introduction is queued or on screen. */
  const [introUp, setIntroUp] = useState(farViewIntroPending);
  const [walletVerdict, setVerdict] = useState(readLicenseVerdict);
  // 🚨 The wallet's verdict is a localStorage cache: wiped (a corrupt or
  // recreated leveldb, doc 194), it reads `unknown` and the offer came up for a
  // licence holder (02/11). Main holds the real licence: its answer wins.
  const heldByMain = useLicensed();
  const verdict = heldByMain === true ? 'active' : walletVerdict;
  const [version, setVersion] = useState<string | null>(null);
  /** Whether the notes are up this launch: unknown until main answers. */
  const [notesWillShow, setNotesWillShow] = useState<boolean | null>(null);
  const [notesClosed, setNotesClosed] = useState(false);
  const [dismissedNow, setDismissedNow] = useState(false);
  const quietOver = useAfterFirstBoard(LICENSE_OFFER_FIRST_LAUNCH_DELAY_MS);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const fail = (why: unknown): void => {
      const text = `[license-offer] status failed: ${why instanceof Error ? why.message : String(why)}`;
      console.warn(text);
      try { window.mnemo.logs?.error?.(text); } catch (err) { console.warn('[license-offer] journal unreachable:', err); }
    };
    let call: Promise<WhatsNewResult<WhatsNewStatus>>;
    try {
      call = window.mnemo.whatsNew.status(lang);
    } catch (err) {
      fail(err); // a preload without the bridge throws synchronously
      return () => { alive = false; };
    }
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer in ${STATUS_TIMEOUT_MS} ms`)), STATUS_TIMEOUT_MS);
    });
    Promise.race([call, timeout])
      .then(r => {
        if (!alive) return;
        if (!r.success) { fail(r.error); return; }
        const status = r.data;
        setVersion(status.version);
        setNotesWillShow(status.show && status.page !== null);
        // The preview writes nothing, eligibility included.
        if (LICENSE_OFFER_ACTIVE && !forced && readOfferMark() === null) {
          const next = originOf(status);
          writeOfferOrigin(next);
          writeOfferMark('eligible');
          setOrigin(next);
          setMark('eligible');
        }
      })
      .catch(err => { if (alive) fail(err); })
      .finally(() => { if (timer) clearTimeout(timer); });
    return () => { alive = false; if (timer) clearTimeout(timer); };
    // Asked once per launch: the eligibility is about THIS launch, not the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onClosed = (e: Event): void => { if (!closedForAnotherWindow(e)) setNotesClosed(true); };
    window.addEventListener(WHATS_NEW_CLOSED_EVENT, onClosed);
    return () => window.removeEventListener(WHATS_NEW_CLOSED_EVENT, onClosed);
  }, []);

  // The far view's introduction: queued (re-read the store) or closed.
  useEffect(() => {
    const onQueued = (): void => setIntroUp(farViewIntroPending());
    const onDone = (): void => setIntroUp(false);
    window.addEventListener(FAR_VIEW_INTRO_EVENT, onQueued);
    window.addEventListener(FAR_VIEW_INTRO_DONE_EVENT, onDone);
    return () => {
      window.removeEventListener(FAR_VIEW_INTRO_EVENT, onQueued);
      window.removeEventListener(FAR_VIEW_INTRO_DONE_EVENT, onDone);
    };
  }, []);

  // The verdict is written by the wallet widget: a licence bought in this very
  // session takes the offer down.
  useEffect(() => {
    const sync = (): void => setVerdict(readLicenseVerdict());
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);

  // A licence holder is never asked, and the mark is retired so a verdict that
  // goes quiet later cannot bring the offer back.
  useEffect(() => {
    if (!forced && mark === 'eligible' && verdict === 'active') {
      writeOfferMark('retired');
      setMark('retired');
    }
  }, [forced, mark, verdict]);

  // Flipping the preview on brings the offer back after a close in this session.
  useEffect(() => { if (forced) setDismissedNow(false); }, [forced]);

  const retire = useCallback(() => {
    if (forced) return; // display only — nothing is written
    writeOfferMark('retired');
    setMark('retired');
  }, [forced]);

  const close = useCallback((opts?: { declined: boolean }) => {
    retire();
    setDismissedNow(true);
    // "Not interested" → one empty ping to the gate's counter. The preview
    // sends nothing, like it writes nothing.
    if (opts?.declined && !forced) {
      try {
        void window.mnemo.licenseRequest.offerDeclined()
          .then(r => { if (!r.success) console.warn('[license-offer] decline not counted:', r.error); })
          .catch(err => console.warn('[license-offer] decline not counted:', err));
      } catch (err) {
        console.warn('[license-offer] decline bridge missing:', err); // older preload throws synchronously
      }
    }
  }, [retire, forced]);

  const notesUp = notesForced || notesWillShow === true;
  const whatsNewGone = notesWillShow !== null && (!notesUp || notesClosed);
  const show = !dismissedNow && (forced
    ? (!notesForced || notesClosed)
    : decideOffer({ active: LICENSE_OFFER_ACTIVE, mark, verdict, whatsNewGone, introUp, quietOver }));

  // Latched: answering retires the mark, and the form must stay up to say
  // "sent" until the human closes it.
  const [opened, setOpened] = useState(false);
  useEffect(() => { if (show) setOpened(true); }, [show]);

  if (dismissedNow || !(show || opened)) return null;

  return (
    <Suspense fallback={null}>
      <ErrorBoundary fallbackLabel="LicenseOfferDialog" surface="shell:license-offer" wrapFallback={() => null}>
        <LicenseOfferDialog version={version} origin={origin} onAnswered={retire} onClose={close} />
      </ErrorBoundary>
    </Suspense>
  );
}
