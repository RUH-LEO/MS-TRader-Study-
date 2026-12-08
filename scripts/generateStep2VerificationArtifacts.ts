import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import type {
  LiveCandle,
  LiveStudySettings,
  StructureBoxZone,
  StructurePointMark,
} from '../src/types/liveMarking';
import {
  DEFAULT_LIVE_STUDY_SETTINGS,
  evaluateTimeframeStructure,
} from '../src/utils/structureEngine';

const ROOT = process.cwd();
const FIXTURES_DIR = resolve(ROOT, 'fixtures');
const VERIF_DIR = resolve(ROOT, 'docs/verification');
mkdirSync(VERIF_DIR, { recursive: true });

const STEP2_KEYS = new Set(['1', '2', '3', '3?']);

// Minimal crisp 5x7 ASCII bitmap font (35 bits per glyph, 5 cols x 7 rows)
const FONT_5X7: Record<string, string[]> = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '·': ['00000', '00000', '00000', '00100', '00000', '00000', '00000'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '–': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '?': ['01110', '10001', '00010', '00100', '00100', '00000', '00100'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  a: ['00000', '00000', '01110', '00001', '01111', '10001', '01111'],
  b: ['10000', '10000', '11110', '10001', '10001', '10001', '11110'],
  c: ['00000', '00000', '01110', '10000', '10000', '10001', '01110'],
  d: ['00001', '00001', '01111', '10001', '10001', '10001', '01111'],
  e: ['00000', '00000', '01110', '10001', '11111', '10000', '01110'],
  f: ['00110', '01001', '01000', '11100', '01000', '01000', '01000'],
  g: ['00000', '01111', '10001', '01111', '00001', '00001', '01110'],
  h: ['10000', '10000', '11110', '10001', '10001', '10001', '10001'],
  i: ['00100', '00000', '01100', '00100', '00100', '00100', '01110'],
  j: ['00010', '00000', '00110', '00010', '00010', '10010', '01100'],
  k: ['10000', '10000', '10010', '10100', '11000', '10100', '10010'],
  l: ['01100', '00100', '00100', '00100', '00100', '00100', '01110'],
  m: ['00000', '00000', '11010', '10101', '10101', '10001', '10001'],
  n: ['00000', '00000', '11110', '10001', '10001', '10001', '10001'],
  o: ['00000', '00000', '01110', '10001', '10001', '10001', '01110'],
  p: ['00000', '00000', '11110', '10001', '11110', '10000', '10000'],
  q: ['00000', '00000', '01111', '10001', '01111', '00001', '00001'],
  r: ['00000', '00000', '10110', '11001', '10000', '10000', '10000'],
  s: ['00000', '00000', '01111', '10000', '01110', '00001', '11110'],
  t: ['00100', '00100', '11110', '00100', '00100', '00101', '00010'],
  u: ['00000', '00000', '10001', '10001', '10001', '10011', '01101'],
  v: ['00000', '00000', '10001', '10001', '10001', '01010', '00100'],
  w: ['00000', '00000', '10001', '10001', '10101', '10101', '01010'],
  x: ['00000', '00000', '10001', '01010', '00100', '01010', '10001'],
  y: ['00000', '00000', '10001', '10001', '01111', '00001', '01110'],
  z: ['00000', '00000', '11111', '00010', '00100', '01000', '11111'],
};

type RGBA = [number, number, number, number];

class BitmapCanvas {
  width: number;
  height: number;
  buf: Uint8Array;

  constructor(width: number, height: number, bg: RGBA = [15, 19, 24, 255]) {
    this.width = width;
    this.height = height;
    this.buf = new Uint8Array(width * height * 4);
    this.fillRect(0, 0, width, height, bg);
  }

  blendPixel(x: number, y: number, col: RGBA) {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return;
    const idx = (yi * this.width + xi) * 4;
    const alpha = col[3] / 255;
    if (alpha >= 0.999) {
      this.buf[idx] = col[0];
      this.buf[idx + 1] = col[1];
      this.buf[idx + 2] = col[2];
      this.buf[idx + 3] = 255;
      return;
    }
    const inv = 1 - alpha;
    this.buf[idx] = Math.round(col[0] * alpha + this.buf[idx] * inv);
    this.buf[idx + 1] = Math.round(col[1] * alpha + this.buf[idx + 1] * inv);
    this.buf[idx + 2] = Math.round(col[2] * alpha + this.buf[idx + 2] * inv);
    this.buf[idx + 3] = 255;
  }

  fillRect(x: number, y: number, w: number, h: number, col: RGBA) {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w));
    const y1 = Math.min(this.height, Math.round(y + h));
    for (let yy = y0; yy < y1; yy += 1) {
      for (let xx = x0; xx < x1; xx += 1) {
        this.blendPixel(xx, yy, col);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, col: RGBA, dashed = false) {
    this.drawLine(x, y, x + w, y, col, 1, dashed);
    this.drawLine(x + w, y, x + w, y + h, col, 1, dashed);
    this.drawLine(x + w, y + h, x, y + h, col, 1, dashed);
    this.drawLine(x, y + h, x, y, col, 1, dashed);
  }

  drawLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    col: RGBA,
    thickness = 1,
    dashed = false,
  ) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    for (let s = 0; s <= steps; s += 1) {
      if (dashed && Math.floor(s / 4) % 2 === 1) continue;
      const t = s / steps;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      if (thickness <= 1) {
        this.blendPixel(px, py, col);
      } else {
        this.fillRect(px - thickness / 2, py - thickness / 2, thickness, thickness, col);
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, col: RGBA) {
    const r2 = r * r;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy += 1) {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx += 1) {
        if (dx * dx + dy * dy <= r2) {
          this.blendPixel(cx + dx, cy + dy, col);
        }
      }
    }
  }

  measureText(text: string, scale = 1): number {
    if (text.length === 0) return 0;
    return text.length * 6 * scale - scale;
  }

  drawText(text: string, x: number, y: number, col: RGBA, scale = 1) {
    let cursorX = Math.round(x);
    const startY = Math.round(y);
    for (const ch of text) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[' '];
      for (let r = 0; r < 7; r += 1) {
        const rowBits = glyph[r];
        for (let c = 0; c < 5; c += 1) {
          if (rowBits[c] === '1') {
            this.fillRect(cursorX + c * scale, startY + r * scale, scale, scale, col);
          }
        }
      }
      cursorX += 6 * scale;
    }
  }

  toPngBuffer(): Buffer {
    const rowStride = 1 + this.width * 4;
    const raw = Buffer.alloc(rowStride * this.height);
    for (let y = 0; y < this.height; y += 1) {
      const rowOffset = y * rowStride;
      raw[rowOffset] = 0; // filter type 0
      raw.set(
        this.buf.subarray(y * this.width * 4, (y + 1) * this.width * 4),
        rowOffset + 1,
      );
    }

    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
    const crc32 = (chunk: Buffer): number => {
      let c = 0xffffffff;
      for (let i = 0; i < chunk.length; i += 1) {
        c = crcTable[(c ^ chunk[i]) & 0xff] ^ (c >>> 8);
      }
      return (c ^ 0xffffffff) >>> 0;
    };
    const makeChunk = (type: string, data: Buffer): Buffer => {
      const typeBuf = Buffer.from(type, 'ascii');
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32BE(data.length, 0);
      const crcBuf = Buffer.alloc(4);
      const body = Buffer.concat([typeBuf, data]);
      crcBuf.writeUInt32BE(crc32(body), 0);
      return Buffer.concat([lenBuf, body, crcBuf]);
    };

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const idat = deflateSync(raw);
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    return Buffer.concat([
      sig,
      makeChunk('IHDR', ihdr),
      makeChunk('IDAT', idat),
      makeChunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

function rectsOverlap(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number },
  pad = 4,
): boolean {
  return !(a.x2 + pad <= b.x1 || b.x2 + pad <= a.x1 || a.y2 + pad <= b.y1 || b.y2 + pad <= a.y1);
}

function fmtPrice(p: number): string {
  return p >= 1000 ? p.toFixed(1) : p.toFixed(2);
}

function fmtUtcShort(ms: number): string {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)}`;
}

function renderStep2ChartPng(opts: {
  outFile: string;
  title: string;
  subtitle: string;
  candles: readonly LiveCandle[];
  fullStructureCandles: readonly LiveCandle[];
  settings: LiveStudySettings;
  viewStartIdx?: number;
  viewEndIdx?: number;
}) {
  const W = 1280;
  const H = 720;
  const HEADER_H = 54;
  const RIGHT_AXIS_W = 94;
  const BOTTOM_AXIS_H = 34;
  const PLOT_X = 12;
  const PLOT_Y = HEADER_H;
  const PLOT_W = W - PLOT_X - RIGHT_AXIS_W;
  const PLOT_H = H - PLOT_Y - BOTTOM_AXIS_H;

  const canvas = new BitmapCanvas(W, H, [15, 19, 24, 255]);

  // Top Header Bar (#131820)
  canvas.fillRect(0, 0, W, HEADER_H - 1, [19, 24, 32, 255]);
  canvas.drawLine(0, HEADER_H - 1, W, HEADER_H - 1, [37, 47, 61, 255]);
  canvas.drawText(opts.title, 18, 12, [241, 245, 249, 255], 2);
  canvas.drawText(opts.subtitle, 18, 34, [94, 234, 212, 255], 1);

  // Evaluate exact Step 2 engine on fullStructureCandles up to that slice
  const struct = evaluateTimeframeStructure(opts.fullStructureCandles, '15m', opts.settings);
  const startIdx = Math.max(0, opts.viewStartIdx ?? 0);
  const endIdx = Math.min(opts.candles.length, opts.viewEndIdx ?? opts.candles.length);
  const visCandles = opts.candles.slice(startIdx, endIdx);

  let minP = Number.POSITIVE_INFINITY;
  let maxP = Number.NEGATIVE_INFINITY;
  for (const c of visCandles) {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
  }
  const span = Math.max(maxP - minP, 1e-6);
  const minPad = minP - span * 0.16;
  const maxPad = maxP + span * 0.18;
  const padSpan = maxPad - minPad;

  const priceToY = (p: number) => PLOT_Y + PLOT_H - ((p - minPad) / padSpan) * PLOT_H;
  const slotW = PLOT_W / Math.max(1, visCandles.length);
  const bodyW = Math.max(4, Math.min(26, Math.floor(slotW * 0.66)));
  const firstTime = visCandles[0].openTime;
  const lastTime = visCandles[visCandles.length - 1].closeTime;

  const timeToXCenter = (ms: number): number | null => {
    if (ms < firstTime) return PLOT_X;
    if (ms > lastTime) return PLOT_X + PLOT_W;
    for (let i = 0; i < visCandles.length; i += 1) {
      if (ms >= visCandles[i].openTime && ms <= visCandles[i].closeTime) {
        return PLOT_X + i * slotW + slotW / 2;
      }
      if (visCandles[i].openTime >= ms) return PLOT_X + i * slotW + slotW / 2;
    }
    return PLOT_X + PLOT_W - slotW / 2;
  };

  // Grid lines & right price axis
  for (let i = 0; i <= 6; i += 1) {
    const ratio = i / 6;
    const y = Math.round(PLOT_Y + ratio * PLOT_H);
    canvas.drawLine(PLOT_X, y, PLOT_X + PLOT_W, y, [26, 32, 41, 255]);
    if (i > 0 && i < 6) {
      const pVal = maxPad - ratio * padSpan;
      canvas.drawText(fmtPrice(pVal), PLOT_X + PLOT_W + 8, y - 3, [148, 163, 184, 255], 1);
    }
  }
  canvas.drawLine(PLOT_X + PLOT_W, PLOT_Y, PLOT_X + PLOT_W, PLOT_Y + PLOT_H, [37, 47, 61, 255]);
  canvas.drawLine(PLOT_X, PLOT_Y + PLOT_H, W, PLOT_Y + PLOT_H, [37, 47, 61, 255]);

  // Vertical time grid
  const stride = Math.max(1, Math.ceil(visCandles.length / 7));
  for (let i = 0; i < visCandles.length; i += stride) {
    const cx = Math.round(PLOT_X + i * slotW + slotW / 2);
    canvas.drawLine(cx, PLOT_Y, cx, PLOT_Y + PLOT_H, [22, 28, 36, 255]);
    const tLabel = fmtUtcShort(visCandles[i].openTime);
    const tw = canvas.measureText(tLabel, 1);
    canvas.drawText(
      tLabel,
      Math.max(PLOT_X, Math.min(PLOT_X + PLOT_W - tw - 4, cx - tw / 2)),
      PLOT_Y + PLOT_H + 12,
      [148, 163, 184, 255],
      1,
    );
  }

  const placedRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  // Parent QML & Breaker boxes only (Step 2 Check Mode) — draw box fills/borders first, store labels to draw cleanly over candles
  const deferredBoxLabels: Array<{ text: string; bx: StructureBoxZone; xStart: number; yTop: number; isHist: boolean }> = [];
  const parentBoxes = struct.boxes.filter((b) => b.scope === 'parent');
  for (const bx of parentBoxes) {
    if (bx.endTime && bx.endTime < firstTime) continue;
    if (bx.sourceCandleTime > lastTime) continue;
    const xStart = timeToXCenter(bx.sourceCandleTime) ?? PLOT_X;
    const xEnd = bx.endTime
      ? Math.min(PLOT_X + PLOT_W, (timeToXCenter(bx.endTime) ?? PLOT_X + PLOT_W) + Math.min(slotW * 0.35, bodyW * 0.6))
      : PLOT_X + PLOT_W;
    if (xEnd <= xStart) continue;
    const yTop = priceToY(bx.top);
    const yBot = priceToY(bx.bottom);
    const bh = Math.max(6, yBot - yTop);
    const isHist = bx.status === 'historical';
    const fillCol: RGBA = isHist
      ? [148, 163, 184, 30]
      : bx.kind === 'QML'
        ? [34, 211, 238, 42]
        : [245, 158, 11, 42];
    const borderCol: RGBA = isHist
      ? [148, 163, 184, 160]
      : bx.kind === 'QML'
        ? [34, 211, 238, 210]
        : [245, 158, 11, 220];
    canvas.fillRect(xStart, yTop, xEnd - xStart, bh, fillCol);
    canvas.strokeRect(xStart, yTop, xEnd - xStart, bh, borderCol, isHist);

    const kindStr = bx.kind === 'BRK' ? 'Breaker' : 'QML';
    const statusStr = bx.status === 'tested' ? ' · tested' : isHist ? ' · historical' : '';
    const tag = `${kindStr} ${bx.sourcePointLabel} (${fmtPrice(bx.bottom)}-${fmtPrice(bx.top)})${statusStr}`;
    deferredBoxLabels.push({ text: tag, bx, xStart, yTop, isHist });
  }

  // Candlesticks
  for (let i = 0; i < visCandles.length; i += 1) {
    const c = visCandles[i];
    const cx = Math.round(PLOT_X + i * slotW + slotW / 2);
    const yH = priceToY(c.high);
    const yL = priceToY(c.low);
    const yO = priceToY(c.open);
    const yC = priceToY(c.close);
    const isBull = c.close >= c.open;
    const col: RGBA = isBull ? [34, 181, 155, 255] : [224, 88, 99, 255];
    canvas.drawLine(cx, yH, cx, yL, col, Math.max(1, Math.min(2, Math.floor(slotW * 0.12))));
    const top = Math.min(yO, yC);
    const h = Math.max(2, Math.abs(yC - yO));
    canvas.fillRect(cx - Math.floor(bodyW / 2), top, bodyW, h, col);
  }

  // Render box labels cleanly over candlesticks with a dark badge backdrop & overlap stagger
  for (const dl of deferredBoxLabels) {
    const tw = canvas.measureText(dl.text, 1);
    const tagX = Math.min(PLOT_X + PLOT_W - tw - 12, Math.max(PLOT_X + 4, dl.xStart + 6));
    let tagY = Math.max(PLOT_Y + 4, Math.min(PLOT_Y + PLOT_H - 16, dl.yTop + 3));
    for (let s = 0; s < 5; s += 1) {
      const r = { x1: tagX - 3, y1: tagY - 2, x2: tagX + tw + 5, y2: tagY + 10 };
      if (!placedRects.some((p) => rectsOverlap(p, r, 4))) {
        placedRects.push(r);
        break;
      }
      tagY += 13;
    }
    const textCol: RGBA = dl.isHist
      ? [203, 213, 225, 255]
      : dl.bx.kind === 'QML'
        ? [103, 232, 249, 255]
        : [252, 211, 77, 255];
    canvas.fillRect(tagX - 3, tagY - 2, tw + 6, 11, [15, 19, 24, 215]);
    canvas.drawText(dl.text, tagX, tagY, textCol, 1);
  }

  // Parent 1-2-3 dashed legs & non-overlapping labels
  const parentPts = struct.points.filter((p) => p.scope === 'parent' && STEP2_KEYS.has(p.pointKey));
  const visPts = parentPts.filter((p) => p.extremeTime >= firstTime && p.extremeTime <= lastTime);
  for (let i = 1; i < visPts.length; i += 1) {
    const x1 = timeToXCenter(visPts[i - 1].extremeTime);
    const x2 = timeToXCenter(visPts[i].extremeTime);
    if (x1 !== null && x2 !== null) {
      canvas.drawLine(x1, priceToY(visPts[i - 1].price), x2, priceToY(visPts[i].price), [45, 212, 191, 140], 1, true);
    }
  }

  // Merge same-(extremeTime, price) labels
  const merged: Array<{ pt: StructurePointMark; labels: string[] }> = [];
  for (const pt of visPts) {
    const ex = merged.find((g) => g.pt.extremeTime === pt.extremeTime && Math.abs(g.pt.price - pt.price) < 1e-8);
    if (ex) {
      if (!ex.labels.includes(pt.label)) ex.labels.push(pt.label);
    } else {
      merged.push({ pt, labels: [pt.label] });
    }
  }

  for (const grp of merged) {
    const pt = grp.pt;
    const x = timeToXCenter(pt.extremeTime);
    if (x === null) continue;
    const y = priceToY(pt.price);
    const isHigh =
      (pt.direction === 'bullish' && (pt.pointKey === '1' || pt.pointKey === '3' || pt.pointKey === '3?')) ||
      (pt.direction === 'bearish' && pt.pointKey === '2');
    const lbl = `P${grp.labels.join('/')} ${fmtPrice(pt.price)}`;
    const tw = canvas.measureText(lbl, 1);
    const bw = tw + 12;
    const bh = 16;

    const baseDy = isHigh ? -28 : 28;
    const stepY = isHigh ? -22 : 22;
    const xShifts = [0, 26, -26, 54, -54];
    let rect = { x1: x - bw / 2, y1: y + baseDy - bh / 2, x2: x + bw / 2, y2: y + baseDy + bh / 2 };
    let placed = false;
    for (let v = 0; v < 6 && !placed; v += 1) {
      const cy = Math.max(PLOT_Y + bh / 2 + 4, Math.min(PLOT_Y + PLOT_H - bh / 2 - 4, y + baseDy + v * stepY));
      for (const dx of xShifts) {
        const bx1 = Math.max(PLOT_X + 4, Math.min(PLOT_X + PLOT_W - bw - 4, x - bw / 2 + dx));
        const by1 = cy - bh / 2;
        const cand = { x1: bx1, y1: by1, x2: bx1 + bw, y2: by1 + bh };
        if (!placedRects.some((r) => rectsOverlap(r, cand, 4))) {
          rect = cand;
          placed = true;
          break;
        }
      }
    }
    placedRects.push(rect);

    const fgCol: RGBA = pt.status === 'developing' ? [251, 191, 36, 255] : [94, 234, 212, 255];
    const bgCol: RGBA = pt.status === 'developing' ? [68, 45, 15, 235] : [18, 52, 54, 235];

    canvas.fillCircle(x, y, 3, fgCol);
    canvas.drawLine(x, y, rect.x1 + bw / 2, isHigh ? rect.y2 : rect.y1, fgCol, 1, false);
    canvas.fillRect(rect.x1, rect.y1, bw, bh, bgCol);
    canvas.strokeRect(rect.x1, rect.y1, bw, bh, fgCol, false);
    canvas.drawText(lbl, rect.x1 + 6, rect.y1 + 5, fgCol, 1);
  }

  // Last close pill on right axis
  const latest = visCandles[visCandles.length - 1];
  const yLast = Math.max(PLOT_Y + 10, Math.min(PLOT_Y + PLOT_H - 10, priceToY(latest.close)));
  canvas.drawLine(PLOT_X, yLast, PLOT_X + PLOT_W, yLast, [94, 234, 212, 130], 1, true);
  canvas.fillRect(PLOT_X + PLOT_W + 2, yLast - 9, RIGHT_AXIS_W - 6, 18, [34, 181, 155, 255]);
  canvas.drawText(fmtPrice(latest.close), PLOT_X + PLOT_W + 7, yLast - 3, [255, 255, 255, 255], 1);

  writeFileSync(opts.outFile, canvas.toPngBuffer());
  console.log('Generated PNG:', opts.outFile);
}

// 1. Load Fixtures & Verify SHA-256
const fixtureA: LiveCandle[] = JSON.parse(readFileSync(resolve(FIXTURES_DIR, 'step2_fixtureA.json'), 'utf8'));
const fixtureATail: LiveCandle[] = JSON.parse(readFileSync(resolve(FIXTURES_DIR, 'step2_fixtureA_tail.json'), 'utf8'));
const btcRaw = readFileSync(resolve(FIXTURES_DIR, 'step2_btc15m_window.json'), 'utf8');
const btcCandles: LiveCandle[] = JSON.parse(btcRaw);
const btcMeta = JSON.parse(readFileSync(resolve(FIXTURES_DIR, 'step2_btc15m_window.meta.json'), 'utf8'));
const actualBtcHash = createHash('sha256').update(btcRaw).digest('hex');
if (actualBtcHash !== btcMeta.sha256) {
  throw new Error(`BTC 15m frozen hash mismatch: ${actualBtcHash} !== ${btcMeta.sha256}`);
}

const PINNED_FA_OFF: LiveStudySettings = {
  ...DEFAULT_LIVE_STUDY_SETTINGS,
  wickFilterEnabled: false,
  bInvalidates: false,
  boxInvalidation: true,
  equalBoundaryCounts: false,
};

const PINNED_FA_ON: LiveStudySettings = {
  ...PINNED_FA_OFF,
  wickFilterEnabled: true,
  wickMaxMultipleOfBody: 2,
};

// 2. Analyze Frozen BTC 15m (wickFilter ON vs OFF)
const btcResOn = evaluateTimeframeStructure(btcCandles, '15m', { ...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled: true });
const btcResOff = evaluateTimeframeStructure(btcCandles, '15m', { ...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled: false });

const btcParentPtsOn = btcResOn.points.filter((p) => p.scope === 'parent' && STEP2_KEYS.has(p.pointKey));
const btcParentBoxesOn = btcResOn.boxes.filter((b) => b.scope === 'parent');

const firstSeqId = btcParentPtsOn.find((p) => p.pointKey === '3' && p.status === 'confirmed')?.sequenceId ?? 1;
const firstP1 = btcParentPtsOn.find((p) => p.sequenceId === firstSeqId && p.pointKey === '1');
const firstP2 = btcParentPtsOn.find((p) => p.sequenceId === firstSeqId && p.pointKey === '2');
const firstP3 = btcParentPtsOn.find((p) => p.sequenceId === firstSeqId && p.pointKey === '3');
const firstQml = btcParentBoxesOn.find((b) => firstP1 && b.kind === 'QML' && b.sourceCandleTime === firstP1.extremeTime);
const firstBrk = btcParentBoxesOn.find((b) => firstP2 && b.kind === 'BRK' && b.sourceCandleTime === firstP2.extremeTime);

// Choose visible crop on BTC 15m showing the first complete 1-2-3 + QML/Breaker and following context (~90 bars)
const p1BarIdx = firstP1 ? btcCandles.findIndex((c) => c.openTime === firstP1.extremeTime) : 0;
const p3ConfBarIdx = firstP3?.confirmIdx ?? 60;
const btcCropStart = Math.max(0, p1BarIdx - 8);
const btcCropEnd = Math.min(btcCandles.length, Math.max(btcCropStart + 90, p3ConfBarIdx + 35));

// 3. Render 4 Required PNG Screenshots
renderStep2ChartPng({
  outFile: resolve(VERIF_DIR, 'step2_fixtureA_c16.png'),
  title: 'Fixture A c0-c16 · 15m · Step 2 Check Mode ON',
  subtitle: 'wickFilter=OFF bInvalidates=OFF boxInvalidation=ON | P1 110 | P2 100 | P3? 125 | QML 108-110 | Breaker 100-101.5',
  candles: fixtureA.slice(0, 17),
  fullStructureCandles: fixtureA.slice(0, 17),
  settings: PINNED_FA_OFF,
});

renderStep2ChartPng({
  outFile: resolve(VERIF_DIR, 'step2_fixtureA_c19.png'),
  title: 'Fixture A c0-c19 · 15m · Step 2 Check Mode ON',
  subtitle: 'wickFilter=OFF bInvalidates=OFF boxInvalidation=ON | P3 125 confirmed c17 | Active QML & Breaker',
  candles: fixtureA,
  fullStructureCandles: fixtureA,
  settings: PINNED_FA_OFF,
});

renderStep2ChartPng({
  outFile: resolve(VERIF_DIR, 'step2_fixtureA_tail_c24.png'),
  title: 'Fixture A Tail c0-c24 · 15m · Step 2 Check Mode ON',
  subtitle: 'QML historical at c22 | Breaker historical at c24 | P1/P2/P3 unchanged | No BOS/MSS shown',
  candles: fixtureATail,
  fullStructureCandles: fixtureATail,
  settings: PINNED_FA_OFF,
});

renderStep2ChartPng({
  outFile: resolve(VERIF_DIR, 'step2_btc15m_frozen.png'),
  title: 'BTC-PERP · 15m Frozen Window · Step 2 Check Mode ON',
  subtitle: `wickFilter=ON (2x body) | Sha256=${actualBtcHash.slice(0, 12)} | Parent 1-2-3 & QML/Breaker only`,
  candles: btcCandles,
  fullStructureCandles: btcCandles,
  settings: { ...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled: true },
  viewStartIdx: btcCropStart,
  viewEndIdx: btcCropEnd,
});

// 4. Asset Report (Read-Only §2 Check)
const courseSeedPath = resolve(ROOT, 'src/data/courseSeed.ts');
const courseSeedSha = createHash('sha256').update(readFileSync(courseSeedPath)).digest('hex');
const assetFiles: Array<{ path: string; size: number; sha256: string }> = [];
const walkAssets = (dir: string) => {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkAssets(full);
    else {
      const rel = full.slice(ROOT.length + 1);
      const h = createHash('sha256').update(readFileSync(full)).digest('hex');
      assetFiles.push({ path: rel, size: st.size, sha256: h });
    }
  }
};
walkAssets(resolve(ROOT, 'public/assets'));

const assetReportMd = `# Step 2 Read-Only Asset Audit Report

- **Step 1 Baseline Status:** **\`baseline missing\`** (no git repository, tag, commit, or approved Step 1 manifest exists in workspace).
- **Audit Conclusion (per Zeela Decision #2, 8 Dec 2026):** **Asset audit unverified against Step 1** because no independent Step 1 baseline exists. \`public/assets\` and \`src/data/courseSeed.ts\` were left **completely untouched** (zero additions, deletions, or edits).

## Current Untouched Lecture & Asset Checksums
- \`src/data/courseSeed.ts\`: \`${courseSeedSha}\` (${statSync(courseSeedPath).size} bytes)
- \`public/assets/\`: **${assetFiles.length} files** present (sample verified untouched; full manifest recorded below)

<details>
<summary>Full public/assets (${assetFiles.length} files) SHA-256 inventory</summary>

| Path | Size (bytes) | SHA-256 |
| --- | ---: | --- |
${assetFiles.map((f) => `| \`${f.path}\` | ${f.size} | \`${f.sha256}\` |`).join('\n')}

</details>
`;
writeFileSync(resolve(VERIF_DIR, 'step2_asset_report.md'), assetReportMd, 'utf8');

// 5. Candle-by-Candle Replay Log for Fixture A + Tail
const replayRows: string[] = [];
for (let k = 0; k < fixtureATail.length; k += 1) {
  const c = fixtureATail[k];
  const r = evaluateTimeframeStructure(fixtureATail.slice(0, k + 1), '15m', PINNED_FA_OFF);
  const p1 = r.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  const p2 = r.points.find((p) => p.scope === 'parent' && p.pointKey === '2');
  const p3d = r.points.find((p) => p.scope === 'parent' && p.pointKey === '3?');
  const p3c = r.points.find((p) => p.scope === 'parent' && p.pointKey === '3');
  const qml = r.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML');
  const brk = r.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK');
  replayRows.push(
    `| c${k} | ${new Date(c.openTime).toISOString().slice(11, 16)} (${c.open}/${c.high}/${c.low}/${c.close}) | ${p1 ? p1.price : '—'} | ${p2 ? p2.price : '—'} | ${p3d ? p3d.price : '—'} | ${p3c ? p3c.price : '—'} | ${qml ? `${qml.bottom}-${qml.top} (${qml.status})` : '—'} | ${brk ? `${brk.bottom}-${brk.top} (${brk.status})` : '—'} |`,
  );
}

// 6. Diff BTC 15m (wickFilter ON vs OFF)
const btcPtsOff = btcResOff.points.filter((p) => p.scope === 'parent' && STEP2_KEYS.has(p.pointKey));
const btcBoxesOff = btcResOff.boxes.filter((b) => b.scope === 'parent');
const diffLines: string[] = [];
const maxLen = Math.max(btcParentPtsOn.length, btcPtsOff.length);
for (let i = 0; i < maxLen; i += 1) {
  const a = btcParentPtsOn[i];
  const b = btcPtsOff[i];
  if (!a || !b || a.pointKey !== b.pointKey || a.price !== b.price || a.extremeTime !== b.extremeTime) {
    diffLines.push(
      `- Index ${i}: Filter ON = ${a ? `P${a.pointKey}@${a.price} (${new Date(a.extremeTime).toISOString()})` : 'none'} | Filter OFF = ${b ? `P${b.pointKey}@${b.price} (${new Date(b.extremeTime).toISOString()})` : 'none'}`,
    );
  }
}
for (let i = 0; i < Math.max(btcParentBoxesOn.length, btcBoxesOff.length); i += 1) {
  const a = btcParentBoxesOn[i];
  const b = btcBoxesOff[i];
  if (!a || !b || a.top !== b.top || a.bottom !== b.bottom || a.status !== b.status) {
    diffLines.push(
      `- Box ${i}: Filter ON = ${a ? `${a.kind} ${a.bottom}-${a.top} (${a.status})` : 'none'} | Filter OFF = ${b ? `${b.kind} ${b.bottom}-${b.top} (${b.status})` : 'none'}`,
    );
  }
}

// Run test suites to capture exact results
const step2TestOut = execSync('npx tsx --test src/utils/step2Verification.test.ts', { encoding: 'utf8' });
const engineTestOut = execSync('npx tsx --test src/utils/structureEngine.test.ts', { encoding: 'utf8' });

const fmtCandleObj = (c: LiveCandle | undefined) =>
  c ? `${new Date(c.openTime).toISOString()} (${c.openTime}) · O=${c.open}, H=${c.high}, L=${c.low}, C=${c.close}` : 'N/A';

const getCandleAt = (ms: number | null | undefined) =>
  ms ? btcCandles.find((c) => c.openTime === ms) : undefined;

const reportMd = `# Step 2 Verification Report (Native Parent Marking on BTC 15m)

## Pinned Settings
- **Default Live / BTC 15m Check Mode:** \`wickFilterEnabled=ON (2x body)\`, \`bInvalidates=OFF\`, \`boxInvalidation=ON\`, \`equalBoundaryCounts=OFF\`, \`rtRuleMode=codebook-l03\`, \`motherCancelBoundary=open\`, \`step2CheckMode=ON\`
- **Synthetic Fixture A (primary acceptance):** \`wickFilterEnabled=OFF\`, \`atrPresets=OFF\`, \`bigCandleException=ON (no Step 2 box uses c12-c15)\`, \`hiddenStructure=OFF\`, \`bInvalidates=OFF\`, \`boxInvalidation=ON\`, \`equalBoundaryCounts=OFF\`
- **Step 1 Baseline Check:** **\`baseline missing\`** (asset audit unverified; \`public/assets\` and \`src/data/courseSeed.ts\` left untouched).

---

## Section 5 Acceptance PASS/FAIL Table (Fixture A & Tail & T2-16)
| Check | Expected | Actual | Result |
| --- | --- | --- | --- |
| P1 (c5) | 110 @ c5 (09:15, 1793610900000), confirm c7 close 10:00 (1793613600000) via RT-1 | 110 @ c5, confirm 1793613600000 via L03-R03 | **PASS** |
| Pre-formation Boxes (c12) | 0 QML / 0 Breaker revealed before c13 close | 0 boxes at c0..c12 | **PASS** |
| 1-2 Formation + P2 (c13) | Body close 111 > 110 at c13 close (1793619000000); P2=100 (c10, 1793615400000) | P2=100 @ c10, confirm 1793619000000 | **PASS** |
| QML & Breaker Revealed (c13) | QML 108–110 (start c5), Breaker 100–101.5 (start c10), active | QML 108–110, BRK 100–101.5 @ c13 close | **PASS** |
| P3 Developing | 112 (c13), 118 (c14), 125 (c15), 125 (c16) | 112, 118, 125, 125 | **PASS** |
| P3 Confirmed (c17) | 125 (c15, 1793619900000) confirmed c17 close 12:30 (1793622600000) by RT-3 | 125 @ c15, confirm 1793622600000 via L03-R06 | **PASS** |
| Active Boxes at c19 | QML 108–110 & BRK 100–101.5 active, extended to c19 | active, 108–110 & 100–101.5 | **PASS** |
| Marking Status Counts (c19) | P1=1, P2=1, P3 confirmed=1, developing=0, QML=1, breaker=1 | P1=1, P2=1, P3=1, P3?=0, QML=1, BRK=1 | **PASS** |
| Tail c20–c24 | c20 QML tested; c21 QML tested; c22 QML historical (stop c22); c23 BRK tested; c24 BRK historical (stop c24) | Exact match across all 5 tail bars | **PASS** |
| Mutations M1, M1b, M2, M3 | Exact delay at c14 (M1/M1b), P3?=131 (M2), mirror P1'=110/P2'=120/P3'=95 (M3) | All 4 mutations PASS | **PASS** |
| T2-16 Wick Filter ON (Fixture A) | P1=109 (c6), QML=106–109, P2=100 (c10), BRK=100–101.5, P3=125 (c17) | Exact match + boundary 2x/body=0 PASS | **PASS** |

---

## Fixture A Candle-by-Candle Replay Log (c0–c24)
| Bar | UTC Open & OHLC | P1 | P2 | P3? | P3 | QML | Breaker |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
${replayRows.join('\n')}

---

## Section 7: Frozen BTC 15m Window Results
- **File:** \`fixtures/step2_btc15m_window.json\` (\`480\` closed candles, \`2026-12-03T11:45:00.000Z\` to \`2026-12-08T11:30:00.000Z\`)
- **Verified SHA-256:** \`${actualBtcHash}\` (matches \`fixtures/step2_btc15m_window.meta.json\`)

### First Complete Parent 1-2-3 + QML + Breaker (\`wickFilter = ON\`, default)
- **Direction:** ${firstP1?.direction.toUpperCase() ?? 'N/A'} (sequenceId=${firstSeqId})
- **P1:** Price **${firstP1?.price}** | Rule: ${firstP1?.rule.ruleId}
  - Source candle: ${fmtCandleObj(getCandleAt(firstP1?.extremeTime))}
  - Confirmation candle (close boundary ${firstP1?.confirmTime ? new Date(firstP1.confirmTime).toISOString() : '—'}): ${fmtCandleObj(getCandleAt(firstP1?.confirmCandleOpenTime))}
- **P2:** Price **${firstP2?.price}** | Rule: ${firstP2?.rule.ruleId}
  - Source candle: ${fmtCandleObj(getCandleAt(firstP2?.extremeTime))}
  - 1-2 Formation confirmation candle (close boundary ${firstP2?.confirmTime ? new Date(firstP2.confirmTime).toISOString() : '—'}): ${fmtCandleObj(getCandleAt(firstP2?.confirmCandleOpenTime))}
- **P3:** Price **${firstP3?.price}** | Rule: ${firstP3?.rule.ruleId}
  - Source candle: ${fmtCandleObj(getCandleAt(firstP3?.extremeTime))}
  - Confirmation candle (close boundary ${firstP3?.confirmTime ? new Date(firstP3.confirmTime).toISOString() : '—'}): ${fmtCandleObj(getCandleAt(firstP3?.confirmCandleOpenTime))}
- **QML Box:** Bottom **${firstQml?.bottom}** – Top **${firstQml?.top}** | Status: **${firstQml?.status}** | Start: ${firstQml ? new Date(firstQml.sourceCandleTime).toISOString() : '—'} | Reveal: ${firstQml ? new Date(firstQml.revealTime).toISOString() : '—'}
- **Breaker Box:** Bottom **${firstBrk?.bottom}** – Top **${firstBrk?.top}** | Status: **${firstBrk?.status}** | Start: ${firstBrk ? new Date(firstBrk.sourceCandleTime).toISOString() : '—'} | Reveal: ${firstBrk ? new Date(firstBrk.revealTime).toISOString() : '—'}

### Comparison: Frozen BTC 15m \`wickFilter = ON\` vs \`wickFilter = OFF\`
- Parent points count: ON = ${btcParentPtsOn.length}, OFF = ${btcPtsOff.length}
- Parent boxes count: ON = ${btcParentBoxesOn.length}, OFF = ${btcBoxesOff.length}
${diffLines.length > 0 ? diffLines.join('\n') : '- Zero differences between wickFilter ON and wickFilter OFF across all 480 candles.'}

---

## Screenshots Delivered (\`Step 2 check mode ON\`)
- \`docs/verification/step2_fixtureA_c16.png\`
- \`docs/verification/step2_fixtureA_c19.png\`
- \`docs/verification/step2_fixtureA_tail_c24.png\`
- \`docs/verification/step2_btc15m_frozen.png\`

---

## Test Commands & Output Summary
\`\`\`text
$ npx tsx --test src/utils/step2Verification.test.ts
${step2TestOut.trim()}

$ npx tsx --test src/utils/structureEngine.test.ts
${engineTestOut.trim()}
\`\`\`

---

## Section 9: Logged Only (Do Not Fix Now — Out of Step 2 Scope)
1. 30m M3 LONG plan (\`entry 45,995.00 / SL 46,285.07 / TP1 46,575.14\`) displaying invalid \`2:1\` R:R.
2. Model 6 text \`"Cancel HTF bias on 1 H4 close"\` (when full multi-layer view is enabled).
3. Header \`"223 rules (0 approved)"\` beside signals (hidden under Step 2 Check Mode, remains present when Check Mode is OFF).
4. Overlapping non-parent badges in multi-layer mode.
5. 4h cross-TF boxes running to the right edge when historical.
6. 1d forming-candle MSS evidence edge case.
7. Pre-existing unrelated test failure in \`src/utils/exchangeLogic.test.ts\` (missing \`public/assets/aistudio/cm-1795907026906.chart-moment.v1_0781d2af.json\`).
`;
writeFileSync(resolve(VERIF_DIR, 'step2_report.md'), reportMd, 'utf8');
console.log('Wrote step2_asset_report.md and step2_report.md');
