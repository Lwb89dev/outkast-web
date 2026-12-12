// QR Code encoder (ISO/IEC 18004), written for one job: showing a Lightning invoice that a phone wallet scans.
// Error correction level L (the largest modules for a long text), alphanumeric or byte mode, versions 1-40.
// The text never leaves the page: the result is a plain matrix plus an inline SVG string.

// Per version 1..40 at level L (index 0 unused): error-correction codewords per block, and number of blocks.
const ECC_PER_BLOCK = [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const BLOCKS = [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];
// The alphanumeric-mode alphabet, in code order (ISO/IEC 18004 table 5).
const ALNUM = Array.from({ length: 10 }, (_, i) => i).join("") + Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)).join("") + " $%*+-./:";
const FORMAT_L = 1; // the two format bits that mean "level L"

export const MAX_VERSION = 40;

function rawModules(version) {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    n -= (25 * align - 10) * align - 55;
    if (version >= 7) n -= 36;
  }
  return n;
}
export function dataCodewords(version) {
  return Math.floor(rawModules(version) / 8) - ECC_PER_BLOCK[version] * BLOCKS[version];
}

const countBits = (version, alnum) => (version <= 9 ? (alnum ? 9 : 8) : version <= 26 ? (alnum ? 11 : 16) : alnum ? 13 : 16);

function segmentBits(text, alnum) {
  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  return { bits, push, alnum, text };
}

function encodeData(text) {
  const alnum = [...text].every((c) => ALNUM.includes(c));
  const bytes = alnum ? null : new TextEncoder().encode(text);
  const length = alnum ? text.length : bytes.length;
  for (let version = 1; version <= MAX_VERSION; version++) {
    const countLength = countBits(version, alnum);
    if (length >= 2 ** countLength) continue;
    const dataBits = alnum ? Math.floor(length / 2) * 11 + (length % 2) * 6 : length * 8;
    if (4 + countLength + dataBits > dataCodewords(version) * 8) continue;
    const seg = segmentBits(text, alnum);
    seg.push(alnum ? 0b0010 : 0b0100, 4);
    seg.push(length, countLength);
    if (alnum) {
      for (let i = 0; i + 1 < length; i += 2) seg.push(ALNUM.indexOf(text[i]) * 45 + ALNUM.indexOf(text[i + 1]), 11);
      if (length % 2) seg.push(ALNUM.indexOf(text[length - 1]), 6);
    } else for (const b of bytes) seg.push(b, 8);
    const capacity = dataCodewords(version) * 8;
    seg.push(0, Math.min(4, capacity - seg.bits.length));
    seg.push(0, (8 - (seg.bits.length % 8)) % 8);
    const out = [];
    for (let i = 0; i < seg.bits.length; i += 8) out.push(parseInt(seg.bits.slice(i, i + 8).join(""), 2));
    for (let pad = 0xec; out.length < dataCodewords(version); pad ^= 0xec ^ 0x11) out.push(pad);
    return { version, data: out };
  }
  throw new RangeError("qr-text-too-long");
}

// --- Reed-Solomon over GF(256), polynomial 0x11D ------------------------------------------------
function gfMultiply(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function divisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 2);
  }
  return result;
}
function remainder(data, div) {
  const result = div.map(() => 0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    div.forEach((coef, i) => (result[i] ^= gfMultiply(coef, factor)));
  }
  return result;
}

function addEcc(data, version) {
  const blocks = BLOCKS[version],
    eccLength = ECC_PER_BLOCK[version],
    raw = Math.floor(rawModules(version) / 8),
    short = blocks - (raw % blocks),
    shortLength = Math.floor(raw / blocks),
    div = divisor(eccLength),
    rows = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const part = data.slice(k, k + shortLength - eccLength + (i < short ? 0 : 1));
    k += part.length;
    const ecc = remainder(part, div);
    if (i < short) part.push(0); // placeholder so every block has the same length; skipped below
    rows.push(part.concat(ecc));
  }
  const out = [];
  for (let i = 0; i < rows[0].length; i++)
    rows.forEach((block, j) => {
      if (i !== shortLength - eccLength || j >= short) out.push(block[i]);
    });
  return out;
}

// --- Matrix ---------------------------------------------------------------------------------------
function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2,
    step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2,
    size = version * 4 + 17,
    result = [6];
  for (let pos = size - 7; result.length < count; pos -= step) result.splice(1, 0, pos);
  return result;
}

function build(version, codewords) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const setFixed = (x, y, dark) => {
    modules[y][x] = dark;
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy)),
          x = cx + dx,
          y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) setFixed(x, y, dist !== 2 && dist !== 4);
      }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  const align = alignmentPositions(version);
  align.forEach((cx, i) =>
    align.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFixed(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  const formatBits = (mask) => {
    const data = (FORMAT_L << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i) => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFixed(8, i, bit(i));
    setFixed(8, 7, bit(6));
    setFixed(8, 8, bit(7));
    setFixed(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFixed(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setFixed(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFixed(8, size - 15 + i, bit(i));
    setFixed(8, size - 8, true);
  };
  formatBits(0); // reserve the area; rewritten once the mask is known
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0,
        a = size - 11 + (i % 3),
        b = Math.floor(i / 3);
      setFixed(a, b, dark);
      setFixed(b, a, dark);
    }
  }
  // Data, zig-zag from the bottom right.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j,
          upward = ((right + 1) & 2) === 0,
          y = upward ? size - 1 - vert : vert;
        if (!fixed[y][x] && i < codewords.length * 8) {
          modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
          i++;
        }
      }
  }
  return { size, modules, fixed, formatBits };
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
function applyMask(m, mask) {
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (!m.fixed[y][x] && MASKS[mask](x, y)) m.modules[y][x] = !m.modules[y][x];
}

function penalty(m) {
  const { size, modules } = m;
  let result = 0;
  const history = (run, h) => {
    if (h[0] === 0) run += size;
    h.pop();
    h.unshift(run);
  };
  const patterns = (h) => {
    const n = h[1],
      core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n;
    return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0);
  };
  const scan = (get) => {
    for (let a = 0; a < size; a++) {
      let color = false,
        run = 0;
      const h = [0, 0, 0, 0, 0, 0, 0];
      for (let b = 0; b < size; b++) {
        if (get(a, b) === color) {
          run++;
          if (run === 5) result += 3;
          else if (run > 5) result++;
        } else {
          history(run, h);
          if (!color) result += patterns(h) * 40;
          color = get(a, b);
          run = 1;
        }
      }
      if (color) {
        history(run, h);
        run = 0;
      }
      run += size;
      history(run, h);
      result += patterns(h) * 40;
    }
  };
  scan((y, x) => modules[y][x]);
  scan((x, y) => modules[y][x]);
  for (let y = 0; y < size - 1; y++)
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) result += 3;
    }
  let dark = 0;
  for (const row of modules) for (const c of row) if (c) dark++;
  const total = size * size;
  result += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return result;
}

/** Encode text into a QR matrix: `{ version, size, modules }` with modules[y][x] true for a dark square. */
export function encodeQr(text) {
  if (typeof text !== "string" || !text) throw new TypeError("qr-text-missing");
  const { version, data } = encodeData(text);
  const m = build(version, addEcc(data, version));
  let best = 0,
    lowest = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(m, mask);
    m.formatBits(mask);
    const score = penalty(m);
    if (score < lowest) {
      best = mask;
      lowest = score;
    }
    applyMask(m, mask); // undo
  }
  applyMask(m, best);
  m.formatBits(best);
  return { version, size: m.size, modules: m.modules };
}

/**
 * Inline SVG of the code: black squares on a white page with the four-square quiet zone scanners need,
 * whatever the surrounding theme. Attributes only (no style), so it works under a strict CSP.
 */
export function qrSvg(text, { margin = 4, label = "Codice QR" } = {}) {
  const { size, modules } = encodeQr(text);
  const span = size + margin * 2;
  // One closed rectangle per horizontal run of dark squares. Relative moves (each starts where the previous
  // rectangle began, because `z` returns there) keep the path short.
  const parts = [];
  let px = 0,
    py = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!modules[y][x]) continue;
      let end = x;
      while (end + 1 < size && modules[y][end + 1]) end++;
      parts.push("m", x + margin - px, y + margin - py, "h", end - x + 1, "v", 1, "h", x - end - 1, "z");
      px = x + margin;
      py = y + margin;
      x = end;
    }
  }
  const path = parts.join(" ");
  const safe = String(label).replace(/[&<>"']/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${span} ${span}" role="img" aria-label="${safe}" shape-rendering="crispEdges"><rect width="${span}" height="${span}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

/** What a wallet expects behind a Lightning QR: the BOLT11 invoice in capitals (alphanumeric mode, a smaller code). */
export const lightningQrText = (invoice) => ("lightning:" + String(invoice).trim()).toUpperCase();
