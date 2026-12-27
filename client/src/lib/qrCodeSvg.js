/**
 * Pure-JS Local ISO-18004 QR Code Matrix & SVG Path Encoder (Byte Mode, EC Level L/M)
 * Generates crisp inline SVG QR codes locally without external network requests.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Version specs (Level M: error correction ~15%): [version, dataCodewords, ecPerBlock, blocksG1, dcG1, blocksG2, dcG2, alignCoords]
const VERSION_SPECS_M = [
  null,
  { ver: 1, totalDc: 16, ecPerBlock: 10, g1Blocks: 1, g1Dc: 16, g2Blocks: 0, g2Dc: 0, align: [] },
  { ver: 2, totalDc: 28, ecPerBlock: 16, g1Blocks: 1, g1Dc: 28, g2Blocks: 0, g2Dc: 0, align: [6, 18] },
  { ver: 3, totalDc: 44, ecPerBlock: 26, g1Blocks: 1, g1Dc: 44, g2Blocks: 0, g2Dc: 0, align: [6, 22] },
  { ver: 4, totalDc: 64, ecPerBlock: 18, g1Blocks: 2, g1Dc: 32, g2Blocks: 0, g2Dc: 0, align: [6, 26] },
  { ver: 5, totalDc: 86, ecPerBlock: 24, g1Blocks: 2, g1Dc: 43, g2Blocks: 0, g2Dc: 0, align: [6, 30] },
  { ver: 6, totalDc: 108, ecPerBlock: 16, g1Blocks: 4, g1Dc: 27, g2Blocks: 0, g2Dc: 0, align: [6, 34] },
  { ver: 7, totalDc: 124, ecPerBlock: 18, g1Blocks: 4, g1Dc: 31, g2Blocks: 0, g2Dc: 0, align: [6, 22, 38] },
  { ver: 8, totalDc: 154, ecPerBlock: 22, g1Blocks: 2, g1Dc: 38, g2Blocks: 2, g2Dc: 39, align: [6, 24, 42] },
  { ver: 9, totalDc: 182, ecPerBlock: 22, g1Blocks: 3, g1Dc: 36, g2Blocks: 2, g2Dc: 37, align: [6, 26, 46] },
  { ver: 10, totalDc: 216, ecPerBlock: 26, g1Blocks: 4, g1Dc: 43, g2Blocks: 1, g2Dc: 44, align: [6, 28, 50] },
];

function encodeByteData(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let spec = null;
  for (let v = 1; v < VERSION_SPECS_M.length; v += 1) {
    const s = VERSION_SPECS_M[v];
    const headerBits = 4 + (v < 10 ? 8 : 16);
    if (headerBits + bytes.length * 8 <= s.totalDc * 8) {
      spec = s;
      break;
    }
  }
  if (!spec) return null;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, spec.ver < 10 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.totalDc * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminator; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx += 1;
  }

  const dataBytes = new Uint8Array(spec.totalDc);
  for (let i = 0; i < spec.totalDc; i += 1) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) val = (val << 1) | bits[i * 8 + b];
    dataBytes[i] = val;
  }

  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const block = dataBytes.slice(offset, offset + spec.g1Dc);
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ecPerBlock));
    offset += spec.g1Dc;
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const block = dataBytes.slice(offset, offset + spec.g2Dc);
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ecPerBlock));
    offset += spec.g2Dc;
  }

  const interleaved = [];
  const maxDataLen = Math.max(spec.g1Dc, spec.g2Dc || 0);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) interleaved.push(ec[i]);
  }

  return { spec, codewords: interleaved };
}

function buildMatrix(spec) {
  const size = 17 + spec.ver * 4;
  const grid = Array.from({ length: size }, () => new Int8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setModule = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    grid[r][c] = dark ? 1 : 0;
    reserved[r][c] = 1;
  };

  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inSquare = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isDark =
          inSquare &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, isDark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  const coords = spec.align;
  for (const r of coords) {
    for (const c of coords) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const isDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(r + dr, c + dc, isDark);
        }
      }
    }
  }

  setModule(size - 8, 8, true);

  // Reserve format info strips
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    reserved[8][i] = 1;
    reserved[i][8] = 1;
  }

  // Reserve version info if ver >= 7
  if (spec.ver >= 7) {
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        reserved[i][size - 11 + j] = 1;
        reserved[size - 11 + j][i] = 1;
      }
    }
  }

  return { size, grid, reserved };
}

function drawFormatBits(grid, size, maskId) {
  // Format for EC Level M = 00
  const data = (0b00 << 3) | maskId;
  let rem = data << 10;
  const poly = 0x537;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >> bit) & 1) rem ^= poly << (bit - 10);
  }
  const format = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i < 15; i += 1) {
    const dark = (format >> i) & 1;
    // Strip 1
    if (i < 6) grid[8][i] = dark;
    else if (i === 6) grid[8][7] = dark;
    else if (i === 7) grid[8][8] = dark;
    else if (i === 8) grid[7][8] = dark;
    else grid[14 - i][8] = dark;

    // Strip 2
    if (i < 8) grid[size - 1 - i][8] = dark;
    else grid[8][size - 15 + i] = dark;
  }
}

function drawVersionBits(grid, size, ver) {
  if (ver < 7) return;
  let rem = ver << 12;
  const poly = 0x1f25;
  for (let bit = 17; bit >= 12; bit -= 1) {
    if ((rem >> bit) & 1) rem ^= poly << (bit - 12);
  }
  const bits = (ver << 12) | rem;
  for (let i = 0; i < 18; i += 1) {
    const dark = (bits >> i) & 1;
    const r = Math.floor(i / 3);
    const c = size - 11 + (i % 3);
    grid[r][c] = dark;
    grid[c][r] = dark;
  }
}

function applyMaskCondition(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid, size) {
  let score = 0;
  for (let r = 0; r < size; r += 1) {
    let run = 1;
    for (let c = 1; c < size; c += 1) {
      if (grid[r][c] === grid[r][c - 1]) run += 1;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let run = 1;
    for (let r = 1; r < size; r += 1) {
      if (grid[r][c] === grid[r - 1][c]) run += 1;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const sum = grid[r][c] + grid[r][c + 1] + grid[r + 1][c] + grid[r + 1][c + 1];
      if (sum === 0 || sum === 4) score += 3;
    }
  }
  return score;
}

export function generateQrMatrix(text) {
  const encoded = encodeByteData(text);
  if (!encoded) return null;
  const { spec, codewords } = encoded;
  const { size, grid, reserved } = buildMatrix(spec);

  const bitStream = [];
  for (const byte of codewords) {
    for (let b = 7; b >= 0; b -= 1) bitStream.push((byte >> b) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const row = upward ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (!reserved[row][c]) {
          grid[row][c] = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = null;

  for (let maskId = 0; maskId < 8; maskId += 1) {
    const candidate = grid.map((row) => new Int8Array(row));
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!reserved[r][c] && applyMaskCondition(maskId, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    drawFormatBits(candidate, size, maskId);
    drawVersionBits(candidate, size, spec.ver);
    const score = penaltyScore(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      bestMask = maskId;
      bestGrid = candidate;
    }
  }

  return { size, mask: bestMask, modules: bestGrid };
}

export function qrMatrixToSvgPath(matrix) {
  if (!matrix?.modules) return '';
  const { size, modules } = matrix;
  const parts = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        parts.push(`M${c},${r}h1v1h-1z`);
      }
    }
  }
  return parts.join('');
}
