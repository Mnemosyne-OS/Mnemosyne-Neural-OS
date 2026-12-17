// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * bugReportContext — how any window says "something is wrong here".
 *
 * One modal for the whole app rather than one per widget: the surface is a
 * parameter, not a component. A widget only announces WHERE the report comes
 * from, and knows nothing about the payload, the transport, or the wallet.
 *
 * Its own module, with no JSX in it, because a file that exports both a
 * component and a value is the pair React Fast Refresh refuses: every save in it
 * would reload the whole canvas instead of hot-swapping.
 *
 * ⚠️ `available` is false when no provider is mounted. Callers render their
 * button on that, so a shell mounted in a test, or in a window that never got
 * the provider, shows no control that cannot work. A dead button is worse than
 * an absent one.
 *
 * @module components/feedback/bugReportContext
 */
import { createContext, useContext } from 'react';

export interface BugReportTarget {
  /** Widget id, or any stable name for the surface. Travels as `surface`. */
  surface: string;
  /** What the human calls that surface, shown in the modal. */
  title?: string;
}

export interface BugReportApi {
  available: boolean;
  open: (target: BugReportTarget) => void;
}

const NOOP: BugReportApi = { available: false, open: () => { /* no provider */ } };

export const BugReportContext = createContext<BugReportApi>(NOOP);

/** The opener, or an inert one when nothing is mounted to answer. */
export function useBugReport(): BugReportApi {
  return useContext(BugReportContext);
}
