import type { LiveCandle, LiveTimeframe, TimeBasis } from '../types/liveMarking';

const CANDLE_DB_NAME = 'ms-trader-live-candles-v2';
const CANDLE_STORE_NAME = 'candle-series';
const CANDLE_DB_VERSION = 1;
// A reopened chart must be able to recover the complete calculation window.
const MAX_CACHED_CANDLES_PER_SERIES = 4800;
const DEFAULT_FEED = 'hyperliquid';

export interface CachedCandleSeriesRecord {
  key: string;
  feed: string;
  coin: string;
  timeframe: LiveTimeframe;
  timeBasis: TimeBasis;
  candles: LiveCandle[];
  updatedAt: number;
}

export function candleCacheSeriesKey(
  coin: string,
  timeframe: LiveTimeframe,
  timeBasis: TimeBasis = 'provider-native',
  feed: string = DEFAULT_FEED,
): string {
  // Keep old rows intact, but never mix carry-forward OHLC from earlier
  // resampling with the trade-based bars produced by this version.
  const key = `${feed}::${coin}::${timeframe}::${timeBasis}`;
  return timeBasis === 'calendar-resampled' ? key + '::v2' : key;
}

function openCandleDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(CANDLE_DB_NAME, CANDLE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CANDLE_STORE_NAME)) {
          db.createObjectStore(CANDLE_STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCachedCandlesFromIndexedDb(
  coin: string,
  timeframe: LiveTimeframe,
  timeBasis: TimeBasis = 'provider-native',
  feed: string = DEFAULT_FEED,
): Promise<CachedCandleSeriesRecord | null> {
  const db = await openCandleDb();
  if (!db) return null;
  try {
    const rec = await new Promise<CachedCandleSeriesRecord | null>((resolve) => {
      const tx = db.transaction(CANDLE_STORE_NAME, 'readonly');
      const store = tx.objectStore(CANDLE_STORE_NAME);
      const req = store.get(candleCacheSeriesKey(coin, timeframe, timeBasis, feed));
      req.onsuccess = () => {
        const rec = (req.result as CachedCandleSeriesRecord | undefined) ?? null;
        if (!rec) {
          resolve(null);
          return;
        }
        resolve({
          ...rec,
          candles: rec.candles.filter((c) => c.isClosed && !c.isPartial),
        });
      };
      req.onerror = () => resolve(null);
    });
    return rec;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function saveCachedCandlesToIndexedDb(
  coin: string,
  timeframe: LiveTimeframe,
  candles: readonly LiveCandle[],
  timeBasis: TimeBasis = 'provider-native',
  feed: string = DEFAULT_FEED,
): Promise<void> {
  // Only persist closed complete candles so forming/partial states never masquerade as finalized cache rows
  const closedCandles = candles
    .filter((c) => c.isClosed && !c.isPartial)
    .slice(-MAX_CACHED_CANDLES_PER_SERIES);
  if (closedCandles.length === 0) return;

  const db = await openCandleDb();
  if (!db) return;

  try {
    const tx = db.transaction(CANDLE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CANDLE_STORE_NAME);
    store.put({
      key: candleCacheSeriesKey(coin, timeframe, timeBasis, feed),
      feed,
      coin,
      timeframe,
      timeBasis,
      candles: closedCandles,
      updatedAt: Date.now(),
    } satisfies CachedCandleSeriesRecord);

    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore IDB quota/privacy mode failures gracefully
  } finally {
    db.close();
  }
}

export async function clearCachedCandlesForCoin(coin: string): Promise<void> {
  const db = await openCandleDb();
  if (!db) return;
  try {
    const tx = db.transaction(CANDLE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CANDLE_STORE_NAME);
    const all = await new Promise<CachedCandleSeriesRecord[]>((resolve) => {
      const req = store.getAll();
      req.onsuccess = () =>
        resolve((req.result as CachedCandleSeriesRecord[]) ?? []);
      req.onerror = () => resolve([]);
    });
    for (const row of all) {
      if (row.coin === coin) {
        store.delete(row.key);
      }
    }
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore IDB cleanup errors
  } finally {
    db.close();
  }
}
