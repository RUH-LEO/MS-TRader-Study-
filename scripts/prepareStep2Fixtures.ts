import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LiveCandle } from '../src/types/liveMarking';
import { DEFAULT_LIVE_STUDY_SETTINGS } from '../src/utils/structureEngine';

const FIXTURES_DIR = resolve(process.cwd(), 'fixtures');
mkdirSync(FIXTURES_DIR, { recursive: true });

const C0_OPEN = Date.UTC(2026, 10, 2, 8, 0, 0); // 1793606400000
const FIFTEEN_MIN = 15 * 60 * 1000;

function makeBar(idx: number, open: number, high: number, low: number, close: number): LiveCandle {
  const openTime = C0_OPEN + idx * FIFTEEN_MIN;
  return {
    openTime,
    closeTime: openTime + FIFTEEN_MIN - 1,
    open,
    high,
    low,
    close,
    volume: 1000 + idx * 10,
    trades: 10,
    isClosed: true,
  };
}

const rawFixtureA: Array<[number, number, number, number]> = [
  [100, 102, 99, 101],
  [101, 103, 100, 102.5],
  [102.5, 105, 102, 104.5],
  [104.5, 107, 104, 106.5],
  [106.5, 108, 106, 107.5],
  [107.5, 110, 105, 108],
  [108, 109, 105.5, 106],
  [106, 107, 103, 104],
  [104, 105, 101, 102],
  [102, 103, 100.5, 101],
  [101.5, 102, 100, 100.5],
  [100.8, 103, 100.6, 102.5],
  [102.5, 106, 102, 105.5],
  [105.5, 112, 105, 111],
  [111, 118, 110.5, 117],
  [117, 125, 116.5, 123],
  [123, 124.5, 121.5, 124],
  [124, 124.5, 119, 120],
  [120, 121, 117, 118],
  [118, 119, 116, 117.5],
];

const rawTailExtra: Array<[number, number, number, number]> = [
  [117.5, 118, 109.5, 110.5],
  [110.5, 111, 107.5, 109],
  [109, 109.5, 106.5, 107.5],
  [107.5, 108, 99, 101],
  [101, 101.5, 98.5, 99.5],
];

const fixtureA = rawFixtureA.map(([o, h, l, c], idx) => makeBar(idx, o, h, l, c));
const fixtureATail = [...rawFixtureA, ...rawTailExtra].map(([o, h, l, c], idx) =>
  makeBar(idx, o, h, l, c),
);

writeFileSync(
  resolve(FIXTURES_DIR, 'step2_fixtureA.json'),
  JSON.stringify(fixtureA, null, 2) + '\n',
  'utf8',
);
writeFileSync(
  resolve(FIXTURES_DIR, 'step2_fixtureA_tail.json'),
  JSON.stringify(fixtureATail, null, 2) + '\n',
  'utf8',
);
console.log('Wrote step2_fixtureA.json (c0 openTime =', fixtureA[0].openTime, ') and step2_fixtureA_tail.json (len =', fixtureATail.length, ')');

const btcDataPath = resolve(FIXTURES_DIR, 'step2_btc15m_window.json');
const btcMetaPath = resolve(FIXTURES_DIR, 'step2_btc15m_window.meta.json');

if (existsSync(btcDataPath)) {
  const raw = readFileSync(btcDataPath, 'utf8');
  const hash = createHash('sha256').update(raw).digest('hex');
  if (existsSync(btcMetaPath)) {
    const meta = JSON.parse(readFileSync(btcMetaPath, 'utf8'));
    if (meta.sha256 !== hash) {
      throw new Error(`Frozen BTC hash mismatch! meta=${meta.sha256}, actual=${hash}`);
    }
    console.log('Verified existing frozen BTC 15m window:', hash);
  } else {
    throw new Error('step2_btc15m_window.json exists without meta file!');
  }
} else {
  const nowMs = Date.now();
  const lookbackBars = 520;
  const startTime = nowMs - lookbackBars * FIFTEEN_MIN;
  const res = await fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'candleSnapshot',
      req: {
        coin: 'BTC',
        interval: '15m',
        startTime,
        endTime: nowMs,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Hyperliquid candleSnapshot failed: HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<{
    t: number;
    T: number;
    o: string;
    h: string;
    l: string;
    c: string;
    v: string;
  }>;
  const normalized: LiveCandle[] = rows
    .map((r) => {
      const openTime = Number(r.t);
      const closeTime = Number(r.T) || openTime + FIFTEEN_MIN - 1;
      return {
        openTime,
        closeTime,
        open: Number(r.o),
        high: Number(r.h),
        low: Number(r.l),
        close: Number(r.c),
        volume: Number(r.v) || 0,
        trades: 0,
        isClosed: closeTime < nowMs,
      };
    })
    .filter((c) => c.isClosed)
    .sort((a, b) => a.openTime - b.openTime)
    .slice(-480);

  if (normalized.length < 480) {
    throw new Error(`Expected 480 closed BTC 15m candles, received ${normalized.length}`);
  }

  const serialized = JSON.stringify(normalized, null, 2) + '\n';
  const sha256 = createHash('sha256').update(serialized).digest('hex');
  const meta = {
    market: {
      exchange: 'Hyperliquid public read-only',
      coin: 'BTC',
      dex: 'main',
      interval: '15m',
    },
    count: normalized.length,
    firstOpenTimeMs: normalized[0].openTime,
    firstOpenTimeIso: new Date(normalized[0].openTime).toISOString(),
    lastOpenTimeMs: normalized[normalized.length - 1].openTime,
    lastOpenTimeIso: new Date(normalized[normalized.length - 1].openTime).toISOString(),
    sha256,
    fetchedAtIso: new Date(nowMs).toISOString(),
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  };

  writeFileSync(btcDataPath, serialized, 'utf8');
  writeFileSync(btcMetaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  console.log('Fetched & froze 480 closed BTC 15m candles -> sha256:', sha256);
}
