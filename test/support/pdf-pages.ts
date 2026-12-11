/**
 * Reads the text back out of a stored invoice PDF, page by page, with where each piece sits.
 *
 * Deliberately independent of the layout: it parses the file's own content streams, so it checks what was actually
 * written and not what the renderer meant to write. It understands only what `PdfPainter` produces: uncompressed
 * streams, one `BT … Tm (text) Tj ET` per string, WinAnsi bytes.
 */

import { WINANSI, FONTS, type FontFace } from "../../src/lib/invoices/pdf/fonts.generated";

export type PdfText = { x: number; y: number; face: FontFace; size: number; text: string; width: number };

const FROM_WINANSI = new Map(Object.entries(WINANSI).map(([codePoint, byte]) => [byte, Number(codePoint)]));

function decode(literal: string): string {
  let out = "";
  for (let i = 0; i < literal.length; i += 1) {
    if (literal[i] === "\\") i += 1;
    const byte = literal.charCodeAt(i);
    out += String.fromCodePoint(byte < 128 ? byte : (FROM_WINANSI.get(byte) ?? byte));
  }
  return out;
}

function widthOf(face: FontFace, literal: string, size: number): number {
  let total = 0;
  for (let i = 0; i < literal.length; i += 1) {
    if (literal[i] === "\\") i += 1;
    total += FONTS[face].w[literal.charCodeAt(i) - 32] ?? 0;
  }
  return (total * size) / 1000;
}

export function pdfPages(bytes: Uint8Array): { count: number; pages: PdfText[][] } {
  const file = Buffer.from(bytes).toString("latin1");
  const count = Number(/\/Type \/Pages [^>]*\/Count (\d+)/.exec(file)?.[1] ?? 0);
  const pages: PdfText[][] = [];
  const operator = /BT \/(\w+) ([\d.]+) Tf [^\n]*? 1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm \(((?:\\.|[^\\)])*)\) Tj ET/g;
  for (const match of file.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = match.index + match[0].length;
    const stream = file.slice(start, start + Number(match[1]));
    pages.push(
      [...stream.matchAll(operator)].map(([, face, size, x, y, literal]) => ({
        face: face as FontFace,
        size: Number(size),
        x: Number(x),
        y: Number(y),
        text: decode(literal),
        width: widthOf(face as FontFace, literal, Number(size)),
      })),
    );
  }
  return { count, pages };
}
