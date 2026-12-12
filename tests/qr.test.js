import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { dataCodewords, encodeQr, lightningQrText, qrSvg } from "../src/lib/qr.js";

// Data capacity of versions 1-40 at error-correction level L, from ISO/IEC 18004 table 7.
const CAPACITY_L = [
  19, 34, 55, 80, 108, 136, 156, 194, 232, 274, 324, 370, 428, 461, 523, 589, 647, 721, 795, 861, 932, 1006, 1094, 1174, 1276, 1370, 1468,
  1531, 1631, 1735, 1843, 1955, 2071, 2191, 2306, 2434, 2566, 2702, 2812, 2956,
];
const fingerprint = (text) => {
  const code = encodeQr(text);
  const hash = createHash("sha256").update(code.modules.map((row) => row.map((c) => (c ? "1" : "0")).join("")).join("\n")).digest("hex");
  return `${hash.slice(0, 16)} v${code.version}`;
};

test("QR data capacity matches the standard for every version", () => {
  assert.deepEqual(Array.from({ length: 40 }, (_, i) => dataCodewords(i + 1)), CAPACITY_L);
});

test("QR codes have the structure a scanner looks for", () => {
  for (const text of ["HELLO WORLD", "x".repeat(400), lightningQrText("lnbc" + "q".repeat(900))]) {
    const { size, version, modules } = encodeQr(text);
    assert.equal(size, version * 4 + 17);
    // 7×7 finder pattern at three corners: dark ring, light ring, dark 3×3 centre.
    for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      for (let i = 0; i < 7; i++) {
        assert.ok(modules[oy][ox + i] && modules[oy + 6][ox + i] && modules[oy + i][ox] && modules[oy + i][ox + 6]);
      }
      assert.ok(!modules[oy + 1][ox + 1] && !modules[oy + 5][ox + 5] && modules[oy + 3][ox + 3]);
    }
    for (let i = 8; i < size - 8; i++) assert.equal(modules[6][i], i % 2 === 0, "timing row");
    for (let i = 8; i < size - 8; i++) assert.equal(modules[i][6], i % 2 === 0, "timing column");
    assert.ok(modules[size - 8][8], "dark module");
  }
});

// Fingerprints of matrices that zbar read back. The two ASCII inputs decode to the exact text; the UTF-8 one
// decodes to the same bytes as libqrencode's code for it (zbar guesses the charset, which is its quirk).
test("QR output is stable for inputs that were decoded successfully", () => {
  assert.equal(fingerprint("HELLO WORLD"), "88090f5719c23b8b v1");
  assert.equal(fingerprint(lightningQrText("lnbc21n1pabcdefghijklmnopqrstuvwxyz0123456789")), "b0aba1b4a64ddc2e v3");
  assert.equal(fingerprint("Ciao ⚡ mondo"), "fd8996e0668410c1 v1");
});

test("a long invoice uses alphanumeric mode, and oversized text is refused", () => {
  const invoice = "lnbc" + "q".repeat(600);
  const upper = encodeQr(lightningQrText(invoice));
  const lower = encodeQr("lightning:" + invoice);
  assert.ok(upper.version < lower.version, "capitals pack tighter than lower case");
  assert.throws(() => encodeQr("x".repeat(3000)), RangeError);
  assert.throws(() => encodeQr(""), TypeError);
});

test("the QR SVG is attribute-only markup with a white quiet zone", () => {
  const svg = qrSvg("HELLO WORLD", { label: 'Fattura "x" <b>' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 29 29"/); // 21 modules + 4-module margin each side
  assert.ok(!/style=|<script|<image|href=/.test(svg), "nothing a strict CSP would block");
  assert.ok(svg.includes('fill="#fff"') && svg.includes('fill="#000"'));
  assert.match(svg, /<path d="m \d+ \d+ h \d+ v 1 h -\d+ z( m -?\d+ -?\d+ h \d+ v 1 h -\d+ z)*" fill="#000"\/>/);
  assert.ok(!svg.includes("<b>") && !svg.includes('"x"'), "label is sanitised");
});
