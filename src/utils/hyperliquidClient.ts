import {
  LIVE_TIMEFRAMES,
  type DiscoveredAsset,
  type FeedConnectionStatus,
  type LiveCandle,
  type LiveTimeframe,
  type SeriesContinuityReport,
  type TimeBasis,
  type TimeframeCapability,
  type WatchlistSlot,
} from '../types/liveMarking';
import {
  aggregateCandlesUtc,
  buildTimeframeCapabilities,
  detectSeriesDiscontinuities,
  getCloseBoundaryTimeMs,
  getTimeBasisForCapability,
  getUtcBucketBounds,
  isCandleClosedAt,
  mergeCandlesByOpenTime,
  TIMEFRAME_APPROX_MS,
} from './timeframeAggregator';

export const HYPERLIQUID_INFO_URL = 'https://api.hyperliquid.xyz/info';
export const HYPERLIQUID_WS_URL = 'wss://api.hyperliquid.xyz/ws';

export interface HyperliquidRawCandle {
  t: number;
  T: number;
  s?: string;
  i?: string;
  o: string | number;
  c: string | number;
  h: string | number;
  l: string | number;
  v: string | number;
  n?: number;
}

export interface HyperliquidMetaResponse {
  universe?: Array<{
    name: string;
    szDecimals?: number;
    isDelisted?: boolean;
  }>;
}

export interface HyperliquidSpotMetaResponse {
  tokens?: Array<{
    name: string;
    index: number;
    szDecimals?: number;
    fullName?: string | null;
  }>;
  universe?: Array<{
    name: string;
    tokens: number[];
    index: number;
    isCanonical?: boolean;
  }>;
}

export type HyperliquidPerpDexEntry =
  | null
  | string
  | {
      name: string;
      fullName?: string;
    };

export type InfoFetchFn = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<unknown>;

export async function postHyperliquidInfo(
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const res = await fetch(HYPERLIQUID_INFO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    throw new Error(`Hyperliquid info API error (${res.status})`);
  }
  return res.json();
}

export function parseHyperliquidCandle(
  raw: HyperliquidRawCandle,
  nowMs: number = Date.now(),
  timeBasis: TimeBasis = 'provider-native',
): LiveCandle | null {
  const openTime = Number(raw.t);
  const closeTime = Number(raw.T);
  const open = Number(raw.o);
  const high = Number(raw.h);
  const low = Number(raw.l);
  const close = Number(raw.c);
  const volume = typeof raw.v === 'number' || (typeof raw.v === 'string' && raw.v.trim() !== '')
    ? Number(raw.v) : NaN;
  const trades = raw.n ?? NaN;
  const validVolume = Number.isFinite(volume) && volume >= 0;
  const validTrades = Number.isSafeInteger(trades) && trades >= 0;

  if (
    !Number.isFinite(openTime) ||
    !Number.isFinite(closeTime) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    open <= 0 ||
    high <= 0 ||
    low <= 0 ||
    close <= 0 ||
    closeTime < openTime ||
    high < Math.max(open, close) ||
    low > Math.min(open, close)
  ) {
    return null;
  }

  const isClosed = isCandleClosedAt(closeTime, nowMs);
  return {
    openTime,
    closeTime,
    open,
    high,
    low,
    close,
    volume: validVolume ? volume : 0,
    trades: validTrades ? trades : 0,
    ...(!validVolume || !validTrades ? { activityUnknown: true } : {}),
    isClosed,
    timeBasis,
    firstKnownTime: isClosed ? getCloseBoundaryTimeMs(closeTime) : nowMs,
  };
}

/**
 * Pure parser transforming `meta`, `spotMeta`, builder dex `meta` responses, and `allMids`
 * into a deduplicated list of discovered Hyperliquid assets (zero hardcoded symbol guesses).
 */
export function parseDiscoveredAssets(input: {
  mainMeta?: HyperliquidMetaResponse | null;
  spotMeta?: HyperliquidSpotMetaResponse | null;
  builderDexMetas?: Array<{ dexName: string; meta: HyperliquidMetaResponse }>;
  allMids?: Record<string, string | number> | null;
}): DiscoveredAsset[] {
  const assets: DiscoveredAsset[] = [];
  const seenCoin = new Set<string>();
  const mids = input.allMids ?? {};

  const lookupMid = (coin: string) => validMid(mids[coin]);

  // 1. Main Hyperliquid perpetuals
  for (const item of input.mainMeta?.universe ?? []) {
    if (!item?.name || item.isDelisted) continue;
    if (seenCoin.has(item.name)) continue;
    seenCoin.add(item.name);
    assets.push({
      coin: item.name,
      displaySymbol: `${item.name}-PERP`,
      baseTicker: item.name.toUpperCase(),
      kind: 'perp',
      dexLabel: 'Hyperliquid Perps',
      szDecimals: item.szDecimals ?? 2,
      midPrice: lookupMid(item.name),
    });
  }

  // 2. Builder-deployed perp dexes (HIP-3)
  for (const entry of input.builderDexMetas ?? []) {
    const dex = entry.dexName.trim();
    if (!dex) continue;
    for (const item of entry.meta?.universe ?? []) {
      if (!item?.name || item.isDelisted) continue;
      const coin = item.name.includes(':') ? item.name : `${dex}:${item.name}`;
      if (seenCoin.has(coin)) continue;
      seenCoin.add(coin);
      const baseTicker = coin.includes(':')
        ? coin.split(':').slice(1).join(':').toUpperCase()
        : coin.toUpperCase();
      assets.push({
        coin,
        displaySymbol: `${coin}-PERP`,
        baseTicker,
        kind: 'builder-perp',
        dexLabel: `Builder DEX · ${dex}`,
        szDecimals: item.szDecimals ?? 2,
        midPrice: lookupMid(coin),
      });
    }
  }

  // 3. Spot universe (`tokens` + `universe`)
  const tokenByIndex = new Map<
    number,
    { name: string; szDecimals?: number; fullName?: string | null }
  >();
  for (const t of input.spotMeta?.tokens ?? []) {
    if (typeof t?.index === 'number') {
      tokenByIndex.set(t.index, t);
    }
  }

  for (const pair of input.spotMeta?.universe ?? []) {
    if (!pair?.name || !Array.isArray(pair.tokens) || pair.tokens.length < 2) {
      continue;
    }
    if (seenCoin.has(pair.name)) continue;
    seenCoin.add(pair.name);
    const baseTok = tokenByIndex.get(pair.tokens[0]);
    const quoteTok = tokenByIndex.get(pair.tokens[1]);
    const baseName = baseTok?.name ?? pair.name;
    const quoteName = quoteTok?.name ?? 'USDC';
    const displaySymbol = pair.name.includes('/')
      ? pair.name
      : `${baseName}/${quoteName}`;

    assets.push({
      coin: pair.name,
      displaySymbol,
      baseTicker: baseName.toUpperCase(),
      kind: 'spot',
      dexLabel: 'Hyperliquid Spot',
      szDecimals: baseTok?.szDecimals ?? 2,
      midPrice: lookupMid(pair.name),
    });
  }

  return assets;
}

const GOLD_TICKER_PATTERN = /^(XAU|GOLD|PAXG|XAUT|XAUUSD|XAUTUSD|PAXGUSD)/i;

/**
 * Resolves the default watchlist (BTC, SOL, ETH, plus dynamically discovered Gold asset if any).
 * Never hardcodes a gold symbol; explicitly reports `"not listed on this feed"` when absent.
 */
export function resolveDefaultWatchlist(
  assets: readonly DiscoveredAsset[],
): WatchlistSlot[] {
  const findExactPerpOrSpot = (ticker: string): DiscoveredAsset | undefined => {
    const upper = ticker.toUpperCase();
    return (
      assets.find((a) => a.kind === 'perp' && a.baseTicker === upper) ??
      assets.find((a) => a.kind === 'builder-perp' && a.baseTicker === upper) ??
      assets.find((a) => a.kind === 'spot' && a.baseTicker === upper)
    );
  };

  const findGold = (): DiscoveredAsset | undefined => {
    const matches = assets.filter((a) => GOLD_TICKER_PATTERN.test(a.baseTicker));
    if (matches.length === 0) return undefined;
    // Prefer XAU/GOLD perp, then PAXG/XAUT perp/builder, then spot
    return (
      matches.find((a) => a.kind === 'perp') ??
      matches.find((a) => a.kind === 'builder-perp') ??
      matches[0]
    );
  };

  const btc = findExactPerpOrSpot('BTC');
  const sol = findExactPerpOrSpot('SOL');
  const eth = findExactPerpOrSpot('ETH');
  const gold = findGold();

  return [
    {
      id: 'BTC',
      label: 'BTC',
      listed: Boolean(btc),
      asset: btc,
      statusNote: btc ? `${btc.displaySymbol} · ${btc.dexLabel}` : 'not listed on this feed',
    },
    {
      id: 'SOL',
      label: 'SOL',
      listed: Boolean(sol),
      asset: sol,
      statusNote: sol ? `${sol.displaySymbol} · ${sol.dexLabel}` : 'not listed on this feed',
    },
    {
      id: 'ETH',
      label: 'ETH',
      listed: Boolean(eth),
      asset: eth,
      statusNote: eth ? `${eth.displaySymbol} · ${eth.dexLabel}` : 'not listed on this feed',
    },
    {
      id: 'GOLD',
      label: 'Gold',
      listed: Boolean(gold),
      asset: gold,
      statusNote: gold
        ? `${gold.displaySymbol} · ${gold.dexLabel}`
        : 'not listed on this feed',
    },
  ];
}

function validMid(raw: unknown) {
  if (typeof raw !== 'number' && typeof raw !== 'string') return undefined;
  const price = Number(raw);
  return Number.isFinite(price) && price > 0 ? price : undefined;
}

function parseMids(raw: unknown, dex?: string): Record<string, number> {
  const mids: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return mids;
  for (const [key, value] of Object.entries(raw)) {
    const price = validMid(value);
    if (!key || price == null) continue;
    if (key.includes(':') && (!dex || !key.startsWith(dex + ':'))) continue;
    const coin = dex && !key.includes(':') ? dex + ':' + key : key;
    mids[coin] = price;
  }
  return mids;
}

// A fresh snapshot replaces old quotes, including when one market stops reporting.
export async function refreshMarketMids(
  coins: string[], builderDexNames: string[], fetchInfo: InfoFetchFn = postHyperliquidInfo,
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  const active = builderDexNames.filter(dex => coins.some(coin => coin.startsWith(dex + ':')));
  const snapshots = await Promise.all([undefined, ...new Set(active)].map(async dex => {
    try {
      const raw = await fetchInfo(dex ? { type: 'allMids', dex } : { type: 'allMids' }, signal);
      return parseMids(raw, dex);
    } catch {
      return {};
    }
  }));
  return Object.assign({}, ...snapshots);
}

export interface AssetDiscoveryResult {
  assets: DiscoveredAsset[];
  watchlist: WatchlistSlot[];
  builderDexNames: string[];
  allMids: Record<string, number>;
  fetchedAt: number;
}

/**
 * Discovers all listed Hyperliquid markets (`meta`, `spotMeta`, `perpDexs` + each builder dex `meta`, and `allMids`).
 */
export async function discoverHyperliquidAssets(
  fetchInfo: InfoFetchFn = postHyperliquidInfo,
  signal?: AbortSignal,
): Promise<AssetDiscoveryResult> {
  const [mainMetaRaw, spotMetaRaw, perpDexsRaw, mainMidsRaw] = await Promise.all([
    fetchInfo({ type: 'meta' }, signal),
    fetchInfo({ type: 'spotMeta' }, signal),
    fetchInfo({ type: 'perpDexs' }, signal).catch(() => []),
    fetchInfo({ type: 'allMids' }, signal).catch(() => ({})),
  ]);

  const dexNames: string[] = [];
  if (Array.isArray(perpDexsRaw)) {
    for (const entry of perpDexsRaw as HyperliquidPerpDexEntry[]) {
      if (!entry) continue;
      if (typeof entry === 'string' && entry.trim()) {
        dexNames.push(entry.trim());
      } else if (typeof entry === 'object' && typeof entry.name === 'string' && entry.name.trim()) {
        dexNames.push(entry.name.trim());
      }
    }
  }

  // Query each discovered builder-deployed perp dex in parallel
  const builderDexMetas: Array<{ dexName: string; meta: HyperliquidMetaResponse }> = [];
  const allMids = parseMids(mainMidsRaw);

  if (dexNames.length > 0) {
    const dexResults = await Promise.all(
      dexNames.map(async (dexName) => {
        const [metaRes, midsRes] = await Promise.all([
          fetchInfo({ type: 'meta', dex: dexName }, signal).catch(() => null),
          fetchInfo({ type: 'allMids', dex: dexName }, signal).catch(() => null),
        ]);
        return { dexName, metaRes, midsRes };
      }),
    );
    for (const item of dexResults) {
      if (item.metaRes && typeof item.metaRes === 'object') {
        builderDexMetas.push({
          dexName: item.dexName,
          meta: item.metaRes as HyperliquidMetaResponse,
        });
      }
      if (item.midsRes && typeof item.midsRes === 'object') {
        Object.assign(allMids, parseMids(item.midsRes, item.dexName));
      }
    }
  }

  const assets = parseDiscoveredAssets({
    mainMeta: mainMetaRaw as HyperliquidMetaResponse,
    spotMeta: spotMetaRaw as HyperliquidSpotMetaResponse,
    builderDexMetas,
    allMids,
  });

  return {
    assets,
    watchlist: resolveDefaultWatchlist(assets),
    builderDexNames: dexNames,
    allMids,
    fetchedAt: Date.now(),
  };
}

/**
 * Probes which of the 11 target intervals (`1m`..`1M`) Hyperliquid supports natively for a coin,
 * then builds the complete capability map (`native`, `aggregated from X`, or `unavailable`).
 */
export async function probeTimeframeCapabilities(
  coin: string,
  fetchInfo: InfoFetchFn = postHyperliquidInfo,
  nowMs: number = Date.now(),
  signal?: AbortSignal,
): Promise<Record<LiveTimeframe, TimeframeCapability>> {
  const nativeSupported = new Set<LiveTimeframe>();

  await Promise.all(
    LIVE_TIMEFRAMES.map(async (tf) => {
      const lookbackMs = Math.max(
        TIMEFRAME_APPROX_MS[tf] * 12,
        tf === '1M' || tf === '1w' ? 400 * 86_400_000 : 2 * 86_400_000,
      );
      try {
        const res = await fetchInfo(
          {
            type: 'candleSnapshot',
            req: {
              coin,
              interval: tf,
              startTime: Math.max(0, nowMs - lookbackMs),
              endTime: nowMs,
            },
          },
          signal,
        );
        if (Array.isArray(res) && res.some(row => parseSeriesRow(row, coin, tf, nowMs))) {
          nativeSupported.add(tf);
        }
      } catch {
        // Not supported natively or transient probe error
      }
    }),
  );

  return buildTimeframeCapabilities(nativeSupported);
}

// Some history fixtures predate the optional instrument and interval fields.
// Never relabel a response that explicitly identifies a different series.
function parseSeriesRow(
  row: HyperliquidRawCandle,
  coin: string,
  interval: LiveTimeframe,
  nowMs: number,
): LiveCandle | null {
  if (!row || (row.s != null && row.s !== coin) || (row.i != null && row.i !== interval)) return null;
  const bar = parseHyperliquidCandle(row, nowMs);
  if (!bar || !Number.isSafeInteger(bar.openTime) || !Number.isSafeInteger(bar.closeTime) ||
      bar.openTime < 0 || bar.openTime > nowMs) return null;
  const duration = bar.closeTime + 1 - bar.openTime;
  // Native monthly candles can run for 30 days independently of calendar boundaries.
  if (duration === TIMEFRAME_APPROX_MS[interval]) return bar;
  if (interval === '1M') {
    const month = getUtcBucketBounds(bar.openTime, '1M');
    if (month.start === bar.openTime && month.endExclusive === bar.closeTime + 1) return bar;
  }
  return null;
}

/** Fetch a single native interval without accepting rows from another series. */
export async function fetchNativeCandleSnapshot(
  params: {
    coin: string;
    interval: LiveTimeframe;
    startTime: number;
    endTime: number;
  },
  fetchInfo: InfoFetchFn = postHyperliquidInfo,
  nowMs: number = Date.now(),
  signal?: AbortSignal,
): Promise<LiveCandle[]> {
  const res = await fetchInfo(
    {
      type: 'candleSnapshot',
      req: {
        coin: params.coin,
        interval: params.interval,
        startTime: Math.max(0, Math.floor(params.startTime)),
        endTime: Math.max(0, Math.floor(params.endTime)),
      },
    },
    signal,
  );

  if (!Array.isArray(res)) return [];
  const parsed: LiveCandle[] = [];
  for (const row of res as HyperliquidRawCandle[]) {
    const candle = parseSeriesRow(row, params.coin, params.interval, nowMs);
    if (candle && candle.openTime <= params.endTime && candle.closeTime >= params.startTime) {
      parsed.push(candle);
    }
  }
  return parsed.sort((a, b) => a.openTime - b.openTime);
}

/**
 * Fetches backward-paged candles for either a native or aggregated timeframe.
 * Returns normalized candles (with `aggregatedFrom` set if aggregated) + `hasMoreHistory`.
 */
export async function fetchCandleHistoryRange(
  params: {
    coin: string;
    targetTimeframe: LiveTimeframe;
    capability: TimeframeCapability;
    endTimeMs: number;
    targetBars: number;
  },
  fetchInfo: InfoFetchFn = postHyperliquidInfo,
  nowMs: number = Date.now(),
  signal?: AbortSignal,
): Promise<{
  candles: LiveCandle[];
  rawSourceCandles: LiveCandle[];
  hasMoreHistory: boolean;
  timeBasis: TimeBasis;
  continuity: SeriesContinuityReport;
}> {
  const sourceTf = params.capability.sourceTimeframe;
  const timeBasis = getTimeBasisForCapability(params.capability);
  if (params.capability.mode === 'unavailable' || !sourceTf) {
    return {
      candles: [],
      rawSourceCandles: [],
      hasMoreHistory: false,
      timeBasis,
      continuity: detectSeriesDiscontinuities([], params.targetTimeframe, timeBasis, 'hyperliquid', params.coin),
    };
  }

  const ratio =
    params.capability.mode === 'aggregated'
      ? Math.max(
          1,
          Math.ceil(
            TIMEFRAME_APPROX_MS[params.targetTimeframe] / TIMEFRAME_APPROX_MS[sourceTf],
          ),
        )
      : 1;

  const desiredSourceBars = Math.min(4800, params.targetBars * ratio);
  const chunkBars = 480;
  const sourceStepMs = TIMEFRAME_APPROX_MS[sourceTf];

  let collectedRaw: LiveCandle[] = [];
  let cursorEnd = params.endTimeMs;
  let hasMoreHistory = true;
  const maxRequests = Math.min(10, Math.max(1, Math.ceil(desiredSourceBars / chunkBars)));

  for (let page = 0; page < maxRequests; page++) {
    // Include the complete left bucket before aggregating. Otherwise paging from
    // its target open skips the missing leading source candles permanently.
    const requestedStart = Math.max(0, cursorEnd - chunkBars * sourceStepMs);
    const chunkStart = params.capability.mode === 'aggregated'
      ? Math.max(0, getUtcBucketBounds(requestedStart, params.targetTimeframe).start)
      : requestedStart;
    const batch = await fetchNativeCandleSnapshot(
      {
        coin: params.coin,
        interval: sourceTf,
        startTime: chunkStart,
        endTime: cursorEnd,
      },
      fetchInfo,
      nowMs,
      signal,
    );

    if (batch.length === 0) {
      hasMoreHistory = false;
      break;
    }

    const beforeCount = collectedRaw.length;
    collectedRaw = mergeCandlesByOpenTime(collectedRaw, batch, nowMs);

    if (collectedRaw.length === beforeCount && page > 0) {
      hasMoreHistory = false;
      break;
    }

    const earliestOpen = batch[0].openTime;
    cursorEnd = earliestOpen - 1;
    if (cursorEnd <= 0 || batch.length < 3) {
      hasMoreHistory = false;
      break;
    }
    if (collectedRaw.length >= desiredSourceBars) {
      break;
    }
  }

  if (params.capability.mode === 'aggregated') {
    const aggregated = aggregateCandlesUtc(
      collectedRaw,
      params.targetTimeframe,
      sourceTf,
      nowMs,
    );
    return {
      candles: aggregated,
      rawSourceCandles: collectedRaw,
      hasMoreHistory,
      timeBasis,
      continuity: detectSeriesDiscontinuities(
        aggregated,
        params.targetTimeframe,
        timeBasis,
        'hyperliquid',
        params.coin,
      ),
    };
  }

  return {
    candles: collectedRaw,
    rawSourceCandles: collectedRaw,
    hasMoreHistory,
    timeBasis,
    continuity: detectSeriesDiscontinuities(
      collectedRaw,
      params.targetTimeframe,
      timeBasis,
      'hyperliquid',
      params.coin,
    ),
  };
}

export interface CandleWsHandlers {
  onStatusChange: (status: FeedConnectionStatus) => void;
  onCandle: (candle: LiveCandle, coin: string, interval: LiveTimeframe) => void;
  onCandleHistoryRefill: (coin: string, interval: LiveTimeframe, reason: 'reconnect' | 'rollover') => void;
  onError?: (message: string) => void;
}

/**
 * WebSocket candle subscription manager with exponential backoff reconnect
 * and automatic snapshot gap-refill notification after reconnect.
 */
export class HyperliquidWsClient {
  private ws: WebSocket | null = null;
  private status: FeedConnectionStatus = 'idle';
  private coin: string | null = null;
  private interval: LiveTimeframe | null = null;
  private handlers: CandleWsHandlers;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private hasConnectedOnce = false;
  private latestCandle: LiveCandle | undefined;
  private disposed = false;

  constructor(handlers: CandleWsHandlers) {
    this.handlers = handlers;
  }

  private setStatus(next: FeedConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    this.handlers.onStatusChange(next);
  }

  public subscribe(coin: string, interval: LiveTimeframe) {
    if (this.disposed) return;
    if (this.coin === coin && this.interval === interval && this.ws && this.ws.readyState <= 1) {
      return;
    }

    this.latestCandle = undefined;
    // If socket is already open and only subscription changed, swap cleanly
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.coin && this.interval) {
      this.sendJson({
        method: 'unsubscribe',
        subscription: { type: 'candle', coin: this.coin, interval: this.interval },
      });
      this.coin = coin;
      this.interval = interval;
      this.sendJson({
        method: 'subscribe',
        subscription: { type: 'candle', coin, interval },
      });
      return;
    }

    this.coin = coin;
    this.interval = interval;
    this.hasConnectedOnce = false;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  public dispose() {
    this.disposed = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close(1000, 'dispose');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.setStatus('idle');
  }

  public requestCloseRefill(coin: string, interval: LiveTimeframe) {
    if (!this.disposed && this.status === 'live' && coin === this.coin && interval === this.interval) {
      this.handlers.onCandleHistoryRefill(coin, interval, 'rollover');
    }
  }

  private clearTimers() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private sendJson(payload: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // Ignore transient send errors
    }
  }

  private openSocket() {
    if (this.disposed || !this.coin || !this.interval) return;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }

    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(HYPERLIQUID_WS_URL);
    } catch (err) {
      this.handlers.onError?.(
        err instanceof Error ? err.message : 'Unable to open WebSocket connection.',
      );
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    socket.onopen = () => {
      if (this.disposed || this.ws !== socket) return;
      const wasReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.reconnectAttempt = 0;
      this.setStatus('live');

      if (this.coin && this.interval) {
        this.sendJson({
          method: 'subscribe',
          subscription: {
            type: 'candle',
            coin: this.coin,
            interval: this.interval,
          },
        });
        if (wasReconnect) {
          this.handlers.onCandleHistoryRefill(this.coin, this.interval, 'reconnect');
        }
      }

      this.heartbeatTimer = window.setInterval(() => {
        this.sendJson({ method: 'ping' });
      }, 45_000);
    };

    socket.onmessage = (evt) => {
      if (this.disposed || this.ws !== socket) return;
      try {
        const msg = JSON.parse(String(evt.data)) as {
          channel?: string;
          data?: HyperliquidRawCandle | HyperliquidRawCandle[];
        };
        if (msg.channel !== 'candle' || !msg.data) return;
        const rows = Array.isArray(msg.data) ? msg.data : [msg.data];
        const nowMs = Date.now();
        for (const row of rows) {
          if (!this.coin || !this.interval) continue;
          const candle = parseSeriesRow(row, this.coin, this.interval, nowMs);
          if (candle) {
            const prior = this.latestCandle;
            const rolledWithoutClose = prior && !prior.isClosed && candle.openTime > prior.openTime &&
              candle.openTime > prior.closeTime && isCandleClosedAt(prior.closeTime, nowMs);
            if (!prior || candle.openTime > prior.openTime ||
                (candle.openTime === prior.openTime && (candle.isClosed || !prior.isClosed))) {
              this.latestCandle = candle;
            }
            this.handlers.onCandle(candle, this.coin, this.interval);
            if (rolledWithoutClose) this.handlers.onCandleHistoryRefill(this.coin, this.interval, 'rollover');
          }
        }
      } catch {
        // Ignore unparseable WS frames (pong, subscriptionResponse)
      }
    };

    socket.onerror = () => {
      if (this.disposed || this.ws !== socket) return;
      this.handlers.onError?.('Hyperliquid WebSocket stream interrupted.');
    };

    socket.onclose = () => {
      if (this.disposed || this.ws !== socket) return;
      this.clearTimers();
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.disposed || !this.coin || !this.interval) return;
    this.reconnectAttempt += 1;
    const delayMs = Math.min(30_000, 1000 * Math.pow(2, Math.min(5, this.reconnectAttempt - 1)));
    this.setStatus(navigator.onLine === false ? 'offline' : 'reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.openSocket();
    }, delayMs);
  }
}
