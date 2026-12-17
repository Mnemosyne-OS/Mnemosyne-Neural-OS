// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QrCode — a QR code drawn from a string, on this machine.
 *
 * Field report, 2026-09-17, about the second-factor setup: « faut le QR code
 * voyons, personne rentre à la main ». The screen printed a 32-character
 * base32 secret and asked people to type it into their phone.
 *
 * 🚨 Nothing leaves the machine. The obvious way to put a QR on a screen is an
 * `<img>` pointing at a QR service, and the string here is a TOTP secret: that
 * request would publish it. The encoder is local (see lib/vendor/uqr).
 *
 * 🚨 No markup is built from the text either. The encoder returns a matrix of
 * booleans and this component draws `<rect>` elements from it, so nothing the
 * caller passes can become an element.
 *
 * @module components/ui/QrCode
 */
import { useMemo } from 'react';
import { encode } from '../../lib/vendor/uqr';

interface Props {
  /** What the scanner should read. */
  text: string;
  /** Drawn size in CSS pixels. */
  size?: number;
  /**
   * Quiet zone, in modules.
   *
   * Four is what the specification asks for. Scanners want that white margin
   * more than they want the code to be big.
   */
  border?: number;
  /** For the test, and for a caller that wants to point at it. */
  testId?: string;
}

/** One `<rect>` per RUN of dark modules on a row, rather than per module. A
 *  version-4 code is 33 by 33, which is around 500 dark squares; merged into
 *  runs it is closer to 150 elements. */
function rowRuns(row: readonly boolean[]): { from: number; len: number }[] {
  const runs: { from: number; len: number }[] = [];
  let from = -1;
  row.forEach((dark, x) => {
    if (dark && from < 0) from = x;
    if (!dark && from >= 0) { runs.push({ from, len: x - from }); from = -1; }
  });
  if (from >= 0) runs.push({ from, len: row.length - from });
  return runs;
}

export default function QrCode({ text, size = 156, border = 4, testId }: Props) {
  const qr = useMemo(() => {
    if (!text) return null;
    try {
      return encode(text, { border });
    } catch {
      // 🎭 Nothing rather than an empty square. A blank frame where a QR
      // should be reads as "scan this", and there is nothing to scan.
      return null;
    }
  }, [text, border]);

  if (!qr) return null;

  return (
    <svg
      data-testid={testId}
      width={size}
      height={size}
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      shapeRendering="crispEdges"
      role="img"
      style={{ display: 'block', borderRadius: 6 }}
    >
      {/* 🚨 Black on white, whatever the theme is doing. A camera needs the
          contrast, and the app's own dark surface would make the modules
          invisible — a QR is a measurement device, not decoration. */}
      <rect x={0} y={0} width={qr.size} height={qr.size} fill="#ffffff" />
      {qr.data.map((row, y) => rowRuns(row).map(run => (
        <rect
          key={`${y}-${run.from}`}
          x={run.from}
          y={y}
          width={run.len}
          height={1}
          fill="#000000"
        />
      )))}
    </svg>
  );
}
