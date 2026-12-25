import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { encodeQr, formatBits, MASKS, multiply, qrPath } from "./qr";

/** ISO 18004 level M: check bytes per block, then the data length of each block. */
const LAYOUT: Record<number, { check: number; blocks: number[]; align: number[] }> = {
  1: { check: 10, blocks: [16], align: [] },
  2: { check: 16, blocks: [28], align: [6, 18] },
  3: { check: 26, blocks: [44], align: [6, 22] },
  4: { check: 18, blocks: [32, 32], align: [6, 26] },
  5: { check: 24, blocks: [43, 43], align: [6, 30] },
  6: { check: 16, blocks: [27, 27, 27, 27], align: [6, 34] },
  7: { check: 18, blocks: [31, 31, 31, 31], align: [6, 22, 38] },
  8: { check: 22, blocks: [38, 38, 39, 39], align: [6, 24, 42] },
  9: { check: 22, blocks: [36, 36, 36, 37, 37], align: [6, 26, 46] },
  10: { check: 26, blocks: [43, 43, 43, 43, 44], align: [6, 28, 50] },
};

/** Reads a finished code the way a scanner does: format, unmask, walk, un-interleave, check sums, text. */
function read(m: boolean[][]): { text: string; version: number } {
  const size = m.length;
  const version = (size - 17) / 4;
  const layout = LAYOUT[version];
  assert.ok(layout, `version ${version}`);

  const spots: [number, number][] = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]];
  const copy: [number, number][] = [...Array.from({ length: 8 }, (_, i) => [8, size - 1 - i] as [number, number]), ...Array.from({ length: 7 }, (_, i) => [size - 7 + i, 8] as [number, number])];
  const bits = (list: [number, number][]) => list.reduce((sum, [r, c], i) => sum | (Number(m[r][c]) << i), 0);
  assert.equal(bits(spots), bits(copy), "both copies of the format agree");
  const mask = MASKS.findIndex((_, i) => formatBits(i) === bits(spots));
  assert.ok(mask >= 0, "the format is a level M one");
  assert.equal(m[size - 8][8], true, "the dark module");

  const reserved = (r: number, c: number) => {
    if (r === 6 || c === 6) return true;
    if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 8) || (r >= size - 8 && c <= 8)) return true;
    if (version >= 7 && ((r < 6 && c >= size - 11) || (c < 6 && r >= size - 11))) return true;
    return layout.align.some((ar) => layout.align.some((ac) => {
      const corner = (ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6);
      return !corner && Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2;
    }));
  };
  const stream: number[] = [];
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1;
    for (let i = 0; i < size; i += 1) {
      const r = up ? size - 1 - i : i;
      for (const c of [right, right - 1]) if (!reserved(r, c)) stream.push(Number(m[r][c] !== MASKS[mask](r, c)));
    }
    up = !up;
  }
  const words: number[] = [];
  for (let i = 0; i + 8 <= stream.length; i += 8) words.push(parseInt(stream.slice(i, i + 8).join(""), 2));

  const blocks = layout.blocks.map(() => [] as number[]);
  let at = 0;
  for (let i = 0; i < Math.max(...layout.blocks); i += 1) layout.blocks.forEach((length, b) => { if (i < length) blocks[b].push(words[at++]); });
  const data = blocks.map((b) => [...b]);
  for (let i = 0; i < layout.check; i += 1) blocks.forEach((b) => b.push(words[at++]));
  assert.equal(at, words.length, "every codeword is accounted for");
  for (const block of blocks) {
    for (let power = 0, x = 1; power < layout.check; power += 1, x = multiply(x, 2)) {
      assert.equal(block.reduce((sum, byte) => multiply(sum, x) ^ byte, 0), 0, `check sum ${power}`);
    }
  }
  const flat = data.flat().map((b) => b.toString(2).padStart(8, "0")).join("");
  assert.equal(flat.slice(0, 4), "0100", "byte mode");
  const lengthBits = version < 10 ? 8 : 16;
  const length = parseInt(flat.slice(4, 4 + lengthBits), 2);
  const bytes = Array.from({ length }, (_, i) => parseInt(flat.slice(4 + lengthBits + i * 8, 12 + lengthBits + i * 8), 2));
  return { text: Buffer.from(bytes).toString("utf8"), version };
}

describe("the QR encoder", () => {
  test("format bits match the published level M values", () => {
    assert.deepEqual(MASKS.map((_, i) => formatBits(i)), [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0]);
  });

  test("every length from nothing to full reads back, with every check sum right, in all ten versions", () => {
    const seen = new Set<number>();
    for (let length = 0; length <= 213; length += 1) {
      const text = Array.from({ length }, (_, i) => String.fromCharCode(33 + ((i * 7 + length) % 90))).join("");
      const result = read(encodeQr(text)!);
      assert.equal(result.text, text);
      seen.add(result.version);
    }
    assert.equal(seen.size, 10);
  });

  test("an authenticator link reads back exactly", () => {
    const uri = "otpauth://totp/BSCJ%20Office:owner%40fixture.example.invalid?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=BSCJ%20Office&algorithm=SHA1&digits=6&period=30";
    assert.equal(read(encodeQr(uri)!).text, uri);
  });

  test("too long gives nothing, so the caller shows the typed key", () => {
    assert.equal(encodeQr("x".repeat(214)), null);
    assert.equal(qrPath("x".repeat(214)), null);
  });
});
