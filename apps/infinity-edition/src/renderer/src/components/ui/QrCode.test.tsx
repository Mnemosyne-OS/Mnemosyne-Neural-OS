// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QrCode.test — the square is a real QR, and nothing about it leaves the
 * machine.
 *
 * 🚨 The grid is rebuilt from the rendered rects and checked for the three
 * finder patterns, the rings a camera locks onto. That is the one structural
 * property an encoder cannot fake and a broken renderer cannot keep: a grid
 * drawn one pixel off, or with rows merged wrongly, loses them. It is not a
 * decoder, so it does not prove the payload reads back — only a phone does
 * that.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import QrCode from './QrCode';
import { encode } from '../../lib/vendor/uqr';

afterEach(cleanup);

const URI = 'otpauth://totp/Mnemosyne%20OS:me?secret=JBSWY3DPEHPK3PXP&issuer=Mnemosyne%20OS';

/** The drawn code, back as a grid of booleans. */
function grid(svg: SVGElement): { cells: boolean[][]; size: number } {
  const [, , w] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  const size = w!;
  const cells = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  for (const rect of Array.from(svg.querySelectorAll('rect'))) {
    if (rect.getAttribute('fill') !== '#000000') continue;
    const x = Number(rect.getAttribute('x'));
    const y = Number(rect.getAttribute('y'));
    const len = Number(rect.getAttribute('width'));
    for (let i = 0; i < len; i++) cells[y]![x + i] = true;
  }
  return { cells, size };
}

/** A finder pattern: a 7x7 dark ring, one light ring inside it, a 3x3 core. */
function finderAt(cells: boolean[][], ox: number, oy: number): boolean {
  const at = (x: number, y: number) => cells[oy + y]?.[ox + x] ?? false;
  for (let i = 0; i < 7; i++) {
    if (!at(i, 0) || !at(i, 6) || !at(0, i) || !at(6, i)) return false;   // outer ring
    if (i > 0 && i < 6 && (at(i, 1) !== (i === 1 || i === 5))) {
      // row 1 is light except where it meets the outer ring
      if (at(i, 1)) return false;
    }
  }
  for (let y = 2; y < 5; y++) for (let x = 2; x < 5; x++) if (!at(x, y)) return false; // core
  return true;
}

describe('the square it draws', () => {
  it('is a QR code, with the three rings a camera looks for', () => {
    render(<QrCode text={URI} testId="qr" />);
    const { cells, size } = grid(screen.getByTestId('qr') as unknown as SVGElement);
    const b = 4; // the default quiet zone, in modules
    expect(finderAt(cells, b, b)).toBe(true);                    // top left
    expect(finderAt(cells, size - b - 7, b)).toBe(true);         // top right
    expect(finderAt(cells, b, size - b - 7)).toBe(true);         // bottom left
  });

  it('draws exactly the matrix the encoder produced, cell for cell', () => {
    // 🚨 The finder test above cannot see a TRANSPOSED code: a transpose keeps
    // a ring in each of the three corners and is unscannable. This one
    // compares every cell against the encoder, so an axis swap, a one-module
    // offset or a bad run merge all fail here.
    render(<QrCode text={URI} testId="qr" />);
    const { cells, size } = grid(screen.getByTestId('qr') as unknown as SVGElement);
    const qr = encode(URI, { border: 4 });
    expect(size).toBe(qr.size);
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        expect(cells[y]![x], `cell ${x},${y}`).toBe(qr.data[y]![x]);
      }
    }
  });

  it('keeps the modules that touch the right edge, with no quiet zone', () => {
    // 🪤 Every row of a bordered code ends on a LIGHT module, so the run that
    // closes at the end of a row is never exercised by the test above. With
    // `border: 0` the finder patterns touch the edge, and dropping that run
    // erases a column of the code. A mutation check found this: the cell for
    // cell comparison passed with the closing push deleted.
    render(<QrCode text={URI} testId="qr" border={0} />);
    const { cells, size } = grid(screen.getByTestId('qr') as unknown as SVGElement);
    const qr = encode(URI, { border: 0 });
    expect(size).toBe(qr.size);
    // The premise: something IS dark on the last column, or this proves nothing.
    expect(qr.data.some(row => row[qr.size - 1])).toBe(true);
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        expect(cells[y]![x], `cell ${x},${y}`).toBe(qr.data[y]![x]);
      }
    }
  });

  it('keeps the quiet zone the specification asks for', () => {
    // A scanner wants that white margin more than it wants a big code.
    render(<QrCode text={URI} testId="qr" border={4} />);
    const { cells, size } = grid(screen.getByTestId('qr') as unknown as SVGElement);
    for (let i = 0; i < size; i++) {
      for (let k = 0; k < 4; k++) {
        expect(cells[k]![i], `row ${k}`).toBe(false);
        expect(cells[size - 1 - k]![i], `row ${size - 1 - k}`).toBe(false);
        expect(cells[i]![k], `col ${k}`).toBe(false);
        expect(cells[i]![size - 1 - k], `col ${size - 1 - k}`).toBe(false);
      }
    }
  });

  it('is black on white whatever the theme is doing', () => {
    // 🚨 A camera needs the contrast. Drawn with the app's own colours, the
    // modules would be invisible on the dark surface this panel sits on.
    const svg = render(<QrCode text={URI} testId="qr" />).container.querySelector('svg')!;
    const rects = Array.from(svg.querySelectorAll('rect'));
    expect(rects[0]!.getAttribute('fill')).toBe('#ffffff');
    expect(rects.slice(1).every(r => r.getAttribute('fill') === '#000000')).toBe(true);
    expect(svg.outerHTML).not.toMatch(/var\(--/);
  });

  it('reaches no network, and builds no markup from what it was given', () => {
    render(<QrCode text={URI} testId="qr" />);
    const svg = screen.getByTestId('qr');
    // 🚨 The string is a shared secret. An <img> pointing at a QR service
    // would publish it.
    expect(svg.querySelectorAll('img, image, use').length).toBe(0);
    expect(svg.outerHTML).not.toMatch(/https?:/);
    // Nor does the payload appear as text anywhere in the drawing.
    expect(svg.textContent).toBe('');
  });

  it('draws a different code for a different string', () => {
    const a = render(<QrCode text={URI} testId="qr" />).container.innerHTML;
    cleanup();
    const b = render(<QrCode text={`${URI}&x=1`} testId="qr" />).container.innerHTML;
    expect(a).not.toBe(b);
  });

  it('draws nothing at all for an empty string', () => {
    // 🎭 A blank frame where a QR should be reads as "scan this", and there is
    // nothing to scan.
    const { container } = render(<QrCode text="" testId="qr" />);
    expect(container.querySelector('svg')).toBeNull();
  });
});
