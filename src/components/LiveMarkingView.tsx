import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Database,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  LIVE_TIMEFRAMES,
  type ChartLabelScale,
  type ChartVisualStyle,
  type DiscoveredAsset,
  type FeedConnectionStatus,
  type LiveCandle,
  type LiveChartSettings,
  type LiveTimeframe,
  type TimeframeCapability,
  type WatchlistSlot,
} from '../types/liveMarking';
import type { StudyDeskState } from '../types/study';
import {
  clearCachedCandlesForCoin,
  loadCachedCandlesFromIndexedDb,
  saveCachedCandlesToIndexedDb,
} from '../utils/candleCacheDb';
import {
  discoverHyperliquidAssets,
  fetchCandleHistoryRange,
  HyperliquidWsClient,
  postHyperliquidInfo,
  probeTimeframeCapabilities,
} from '../utils/hyperliquidClient';
import {
  aggregateCandlesUtc,
  buildTimeframeCapabilities,
  mergeCandlesByOpenTime,
} from '../utils/timeframeAggregator';
import { LiveCandlestickChart } from './LiveCandlestickChart';

interface LiveMarkingViewProps {
  studyState: StudyDeskState;
}

const DEFAULT_CHART_SETTINGS: LiveChartSettings = {
  visualStyle: 'classic',
  labelScale: 'S',
  showVolume: true,
  showClosedVsFormingBadge: true,
  showUtcTimestamps: true,
};

const FALLBACK_CAPABILITIES: Record<LiveTimeframe, TimeframeCapability> =
  buildTimeframeCapabilities(new Set<LiveTimeframe>());

export function LiveMarkingView({ studyState }: LiveMarkingViewProps) {
  const [discovering, setDiscovering] = useState(true);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [assets, setAssets] = useState<DiscoveredAsset[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistSlot[]>([]);
  const [builderDexNames, setBuilderDexNames] = useState<string[]>([]);
  const [allMids, setAllMids] = useState<Record<string, number>>({});

  const [selectedCoin, setSelectedCoin] = useState<string>('BTC');
  const [selectedTimeframe, setSelectedTimeframe] = useState<LiveTimeframe>('15m');

  const [capabilitiesByCoin, setCapabilitiesByCoin] = useState<
    Record<string, Record<LiveTimeframe, TimeframeCapability>>
  >({});
  const [probingCoin, setProbingCoin] = useState<string | null>(null);

  const [candles, setCandles] = useState<LiveCandle[]>([]);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(true);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [cachedLoadedCount, setCachedLoadedCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const [wsStatus, setWsStatus] = useState<FeedConnectionStatus>('idle');
  const [wsNote, setWsNote] = useState<string | null>(null);

  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chartSettings, setChartSettings] = useState<LiveChartSettings>(
    DEFAULT_CHART_SETTINGS,
  );
  const [reloadNonce, setReloadNonce] = useState(0);

  // Store raw source candles for live WS updates when viewing an aggregated timeframe
  const rawSourceCandlesRef = useRef<LiveCandle[]>([]);
  const activeContextRef = useRef<{
    coin: string;
    tf: LiveTimeframe;
    capability: TimeframeCapability;
  }>({
    coin: 'BTC',
    tf: '15m',
    capability: FALLBACK_CAPABILITIES['15m'],
  });
  const wsClientRef = useRef<HyperliquidWsClient | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setAssetPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Discover all Hyperliquid assets (perp, spot, builder-dex) on mount
  const runDiscovery = useCallback(async (signal?: AbortSignal) => {
    setDiscovering(true);
    setDiscoveryError(null);
    try {
      const result = await discoverHyperliquidAssets(postHyperliquidInfo, signal);
      if (signal?.aborted) return;
      setAssets(result.assets);
      setWatchlist(result.watchlist);
      setBuilderDexNames(result.builderDexNames);
      setAllMids(result.allMids);

      setSelectedCoin((prev) => {
        if (result.assets.some((a) => a.coin === prev)) return prev;
        const btcSlot = result.watchlist.find((w) => w.id === 'BTC' && w.asset);
        return btcSlot?.asset?.coin ?? result.assets[0]?.coin ?? prev;
      });
    } catch (err) {
      if (signal?.aborted) return;
      setDiscoveryError(
        err instanceof Error
          ? err.message
          : 'Failed to discover Hyperliquid public markets.',
      );
    } finally {
      if (!signal?.aborted) setDiscovering(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void runDiscovery(controller.signal);
    return () => controller.abort();
  }, [runDiscovery]);

  // Periodically refresh allMids live reference prices (every 20s)
  useEffect(() => {
    const timer = window.setInterval(async () => {
      try {
        const mids = (await postHyperliquidInfo({ type: 'allMids' })) as Record<
          string,
          string | number
        >;
        if (!mids || typeof mids !== 'object') return;
        const parsed: Record<string, number> = {};
        for (const [k, v] of Object.entries(mids)) {
          const n = Number(v);
          if (Number.isFinite(n)) parsed[k] = n;
        }
        setAllMids((prev) => ({ ...prev, ...parsed }));
      } catch {
        // Non-fatal background mid price refresh
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeAsset = useMemo(
    () => assets.find((a) => a.coin === selectedCoin) ?? null,
    [assets, selectedCoin],
  );

  // Startup / per-asset capability probe across all 11 timeframes
  useEffect(() => {
    if (!selectedCoin || assets.length === 0) return;
    if (capabilitiesByCoin[selectedCoin]) return;

    const controller = new AbortController();
    setProbingCoin(selectedCoin);
    probeTimeframeCapabilities(
      selectedCoin,
      postHyperliquidInfo,
      Date.now(),
      controller.signal,
    )
      .then((capMap) => {
        if (controller.signal.aborted) return;
        setCapabilitiesByCoin((prev) => ({
          ...prev,
          [selectedCoin]: capMap,
        }));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setProbingCoin((curr) => (curr === selectedCoin ? null : curr));
        }
      });

    return () => controller.abort();
  }, [assets.length, capabilitiesByCoin, selectedCoin]);

  const currentCapabilities =
    capabilitiesByCoin[selectedCoin] ?? FALLBACK_CAPABILITIES;
  const activeCapability = currentCapabilities[selectedTimeframe];

  activeContextRef.current = {
    coin: selectedCoin,
    tf: selectedTimeframe,
    capability: activeCapability,
  };

  // Lazy-load ONLY the currently visible (selectedCoin, selectedTimeframe) from IndexedDB + Hyperliquid snapshot,
  // then stream live updates via WebSocket with automatic gap refill on reconnect.
  useEffect(() => {
    if (!selectedCoin || !capabilitiesByCoin[selectedCoin]) return;
    const cap = capabilitiesByCoin[selectedCoin][selectedTimeframe];
    if (!cap) return;

    const controller = new AbortController();
    let disposed = false;

    setSeriesError(null);
    setHasMoreHistory(cap.mode !== 'unavailable');
    setCachedLoadedCount(0);

    if (cap.mode === 'unavailable' || !cap.sourceTimeframe) {
      setCandles([]);
      rawSourceCandlesRef.current = [];
      setLoadingSeries(false);
      return;
    }

    const loadSeries = async () => {
      setLoadingSeries(true);

      // 1. Hydrate immediately from IndexedDB cache
      const cached = await loadCachedCandlesFromIndexedDb(
        selectedCoin,
        selectedTimeframe,
      );
      if (disposed || controller.signal.aborted) return;

      let baseCandles: LiveCandle[] = [];
      if (cached && cached.candles.length > 0) {
        baseCandles = mergeCandlesByOpenTime([], cached.candles, Date.now());
        setCandles(baseCandles);
        setCachedLoadedCount(baseCandles.length);
      } else {
        setCandles([]);
      }

      // 2. Fetch fresh snapshot + recent history from Hyperliquid public Info API
      try {
        const res = await fetchCandleHistoryRange(
          {
            coin: selectedCoin,
            targetTimeframe: selectedTimeframe,
            capability: cap,
            endTimeMs: Date.now(),
            targetBars: 300,
          },
          postHyperliquidInfo,
          Date.now(),
          controller.signal,
        );
        if (disposed || controller.signal.aborted) return;

        rawSourceCandlesRef.current = res.rawSourceCandles;
        const merged = mergeCandlesByOpenTime(
          baseCandles,
          res.candles,
          Date.now(),
        );
        setCandles(merged);
        setHasMoreHistory(res.hasMoreHistory);
        setLastSyncedAt(Date.now());
        setLoadingSeries(false);

        // Persist closed candles to IndexedDB
        void saveCachedCandlesToIndexedDb(
          selectedCoin,
          selectedTimeframe,
          merged,
        );
      } catch (err) {
        if (disposed || controller.signal.aborted) return;
        setLoadingSeries(false);
        setSeriesError(
          err instanceof Error
            ? err.message
            : 'Error loading Hyperliquid candle snapshot.',
        );
      }
    };

    void loadSeries();

    return () => {
      disposed = true;
      controller.abort();
    };
  }, [capabilitiesByCoin, reloadNonce, selectedCoin, selectedTimeframe]);

  // Persistent WebSocket manager for active coin + sourceTimeframe
  useEffect(() => {
    const client = new HyperliquidWsClient({
      onStatusChange: (st) => {
        setWsStatus(st);
        if (st === 'live') setWsNote(null);
      },
      onError: (msg) => {
        setWsNote(msg);
      },
      onCandle: (incoming) => {
        const ctx = activeContextRef.current;
        if (!ctx.capability || ctx.capability.mode === 'unavailable') return;
        const nowMs = Date.now();

        if (ctx.capability.mode === 'aggregated' && ctx.capability.sourceTimeframe) {
          const updatedRaw = mergeCandlesByOpenTime(
            rawSourceCandlesRef.current,
            [incoming],
            nowMs,
          );
          rawSourceCandlesRef.current = updatedRaw;
          const reAgg = aggregateCandlesUtc(
            updatedRaw,
            ctx.tf,
            ctx.capability.sourceTimeframe,
            nowMs,
          );
          setCandles((prev) => {
            const next = mergeCandlesByOpenTime(prev, reAgg, nowMs);
            if (incoming.isClosed) {
              void saveCachedCandlesToIndexedDb(ctx.coin, ctx.tf, next);
            }
            return next;
          });
        } else {
          setCandles((prev) => {
            const next = mergeCandlesByOpenTime(prev, [incoming], nowMs);
            if (incoming.isClosed) {
              void saveCachedCandlesToIndexedDb(ctx.coin, ctx.tf, next);
            }
            return next;
          });
        }
        setLastSyncedAt(nowMs);
      },
      onReconnectGapRefill: (coin, _sourceTf) => {
        const ctx = activeContextRef.current;
        if (ctx.coin !== coin || ctx.capability.mode === 'unavailable') return;
        void fetchCandleHistoryRange(
          {
            coin: ctx.coin,
            targetTimeframe: ctx.tf,
            capability: ctx.capability,
            endTimeMs: Date.now(),
            targetBars: 60,
          },
          postHyperliquidInfo,
          Date.now(),
        )
          .then((res) => {
            if (activeContextRef.current.coin !== coin) return;
            const nowMs = Date.now();
            rawSourceCandlesRef.current = mergeCandlesByOpenTime(
              rawSourceCandlesRef.current,
              res.rawSourceCandles,
              nowMs,
            );
            setCandles((prev) => {
              const next = mergeCandlesByOpenTime(prev, res.candles, nowMs);
              void saveCachedCandlesToIndexedDb(ctx.coin, ctx.tf, next);
              return next;
            });
            setLastSyncedAt(nowMs);
          })
          .catch(() => {
            // Silently ignore transient gap-refill failure
          });
      },
    });
    wsClientRef.current = client;
    return () => {
      client.dispose();
      wsClientRef.current = null;
    };
  }, []);

  // Keep WS subscription synced to current coin & sourceTimeframe
  useEffect(() => {
    const client = wsClientRef.current;
    if (!client) return;
    if (
      !selectedCoin ||
      !activeCapability ||
      activeCapability.mode === 'unavailable' ||
      !activeCapability.sourceTimeframe
    ) {
      return;
    }
    client.subscribe(selectedCoin, activeCapability.sourceTimeframe);
  }, [activeCapability, selectedCoin]);

  const handleRequestOlderHistory = useCallback(async () => {
    if (loadingOlder || !hasMoreHistory || candles.length === 0) return;
    if (activeCapability.mode === 'unavailable' || !activeCapability.sourceTimeframe) {
      return;
    }
    setLoadingOlder(true);
    try {
      const earliestOpen = candles[0].openTime;
      const endMs = earliestOpen - 1;
      const res = await fetchCandleHistoryRange(
        {
          coin: selectedCoin,
          targetTimeframe: selectedTimeframe,
          capability: activeCapability,
          endTimeMs: endMs,
          targetBars: 240,
        },
        postHyperliquidInfo,
        Date.now(),
      );

      const nowMs = Date.now();
      rawSourceCandlesRef.current = mergeCandlesByOpenTime(
        res.rawSourceCandles,
        rawSourceCandlesRef.current,
        nowMs,
      );
      setCandles((prev) => {
        const merged = mergeCandlesByOpenTime(res.candles, prev, nowMs);
        void saveCachedCandlesToIndexedDb(
          selectedCoin,
          selectedTimeframe,
          merged,
        );
        return merged;
      });
      setHasMoreHistory(res.hasMoreHistory && res.candles.length > 0);
    } catch {
      // Allow retrying older fetch on next scroll
    } finally {
      setLoadingOlder(false);
    }
  }, [
    activeCapability,
    candles,
    hasMoreHistory,
    loadingOlder,
    selectedCoin,
    selectedTimeframe,
  ]);

  const filteredSearchAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    const list = q
      ? assets.filter(
          (a) =>
            a.displaySymbol.toLowerCase().includes(q) ||
            a.coin.toLowerCase().includes(q) ||
            a.baseTicker.toLowerCase().includes(q) ||
            a.dexLabel.toLowerCase().includes(q),
        )
      : assets;
    return list.slice(0, 80);
  }, [assetSearch, assets]);

  const activeMidPrice =
    allMids[selectedCoin] ??
    activeAsset?.midPrice ??
    candles[candles.length - 1]?.close;

  const approvedCodebookCount = studyState.rules.filter(
    (r) => r.approvedForCodebook,
  ).length;

  const liveStreamHealthy = wsStatus === 'live';
  const latestCandle = candles[candles.length - 1];
  const nextCloseLabel = useMemo(() => {
    if (!latestCandle || latestCandle.isClosed) return null;
    const remainMs = Math.max(0, latestCandle.closeTime - Date.now());
    const sec = Math.floor(remainMs / 1000);
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const remSec = sec % 60;
    if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m`;
    return `${mins}m ${String(remSec).padStart(2, '0')}s`;
  }, [latestCandle, lastSyncedAt]);

  return (
    <div className="space-y-4">
      {/* Hard Limit §0 Fixed Read-Only Banner */}
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber/35 bg-amber-soft px-4 py-2.5 text-xs text-ink"
      >
        <div className="flex items-center gap-2 font-semibold">
          <ShieldCheck className="h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
          <span>Study signals – not trade advice – no orders are sent.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
          <span>Hyperliquid public read-only feed</span>
          <span aria-hidden="true">·</span>
          <span>No wallet or keys</span>
          <span aria-hidden="true">·</span>
          <span>
            Codebook: {studyState.rules.length} rules ({approvedCodebookCount} approved)
          </span>
        </div>
      </div>

      {/* Market & Timeframe Control Strip */}
      <div className="rounded-lg border border-ivory-line bg-white p-3.5 space-y-3">
        {/* Row 1: Watchlist + Dynamic Search + Connection Readout */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Default Watchlist (BTC, SOL, ETH, dynamically discovered Gold) */}
            <div className="flex flex-wrap items-center gap-1 rounded-md border border-ivory-line bg-ivory p-1">
              {watchlist.length === 0 && discovering ? (
                <span className="px-2.5 py-1 text-xs text-ink-muted">
                  Discovering Hyperliquid markets...
                </span>
              ) : (
                watchlist.map((slot) => {
                  const isActive = slot.asset && slot.asset.coin === selectedCoin;
                  const slotPrice = slot.asset
                    ? allMids[slot.asset.coin] ?? slot.asset.midPrice
                    : undefined;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      disabled={!slot.listed || !slot.asset}
                      onClick={() => {
                        if (slot.asset) setSelectedCoin(slot.asset.coin);
                      }}
                      title={slot.statusNote}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        isActive
                          ? 'bg-charcoal text-white'
                          : slot.listed
                            ? 'text-ink hover:bg-white'
                            : 'cursor-not-allowed text-ink-muted/60 bg-ivory-muted/50'
                      }`}
                    >
                      <span>{slot.label}</span>
                      {slot.listed && slotPrice !== undefined ? (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            isActive ? 'text-teal-200' : 'text-ink-muted'
                          }`}
                        >
                          {slotPrice.toLocaleString('en-US', {
                            maximumFractionDigits: slotPrice >= 100 ? 2 : 3,
                          })}
                        </span>
                      ) : !slot.listed ? (
                        <span className="font-mono text-[10px] text-ink-muted">
                          not listed on this feed
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            {/* Searchable Dropdown over ALL discovered perp / spot / builder-dex assets */}
            <div ref={pickerRef} className="relative">
              <button
                type="button"
                onClick={() => setAssetPickerOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-white px-3 py-1.5 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted"
              >
                <Search className="h-3.5 w-3.5 text-teal" />
                <span>
                  {activeAsset ? activeAsset.displaySymbol : selectedCoin}
                </span>
                <span className="text-ink-muted font-normal">
                  ({assets.length} listed)
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
              </button>

              {assetPickerOpen && (
                <div className="absolute left-0 top-full z-40 mt-1.5 w-80 rounded-lg border border-ivory-line bg-white shadow-lg">
                  <div className="border-b border-ivory-line p-2">
                    <input
                      type="text"
                      value={assetSearch}
                      onChange={(e) => setAssetSearch(e.target.value)}
                      placeholder="Search perp, spot, or builder dex..."
                      autoFocus
                      className="w-full rounded border border-ivory-line bg-ivory px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-teal focus:outline-none"
                    />
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-ivory-line/60">
                    {filteredSearchAssets.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-ink-muted">
                        No matching asset listed on Hyperliquid public feeds.
                      </div>
                    ) : (
                      filteredSearchAssets.map((a) => {
                        const mid = allMids[a.coin] ?? a.midPrice;
                        const selected = a.coin === selectedCoin;
                        return (
                          <button
                            key={a.coin}
                            type="button"
                            onClick={() => {
                              setSelectedCoin(a.coin);
                              setAssetPickerOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-ivory ${
                              selected ? 'bg-teal-soft/50 font-semibold' : ''
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate text-ink">
                                {a.displaySymbol}
                              </div>
                              <div className="truncate text-[11px] text-ink-muted">
                                {a.dexLabel} · key <span className="font-mono">{a.coin}</span>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-ink-muted tabular-nums">
                              {mid !== undefined
                                ? mid.toLocaleString('en-US', {
                                    maximumFractionDigits: mid >= 100 ? 2 : 4,
                                  })
                                : '—'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void runDiscovery()}
              className="inline-flex items-center gap-1 rounded border border-ivory-line bg-white px-2.5 py-1.5 text-xs font-medium text-ink-muted whitespace-nowrap shrink-0 hover:bg-ivory-muted hover:text-ink"
              title="Refresh Hyperliquid perp, spot, and builder-dex listings"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${discovering ? 'animate-spin text-teal' : ''}`}
              />
              <span>Refresh feed</span>
            </button>
          </div>

          {/* Right side: Live WebSocket status + Chart Settings */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  liveStreamHealthy
                    ? 'bg-emerald-600'
                    : wsStatus === 'reconnecting' || wsStatus === 'connecting'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="font-semibold text-ink">
                WS:{' '}
                {wsStatus === 'live'
                  ? 'Streaming'
                  : wsStatus === 'reconnecting'
                    ? 'Reconnecting'
                    : wsStatus === 'connecting'
                      ? 'Connecting'
                      : wsStatus === 'offline'
                        ? 'Offline'
                        : 'Idle'}
              </span>
              {activeMidPrice !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-ink">
                    Mid{' '}
                    <strong>
                      {activeMidPrice.toLocaleString('en-US', {
                        maximumFractionDigits: activeMidPrice >= 100 ? 2 : 4,
                      })}
                    </strong>
                  </span>
                </>
              )}
              {nextCloseLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Closes in {nextCloseLabel}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                settingsOpen
                  ? 'border-charcoal bg-charcoal text-white'
                  : 'border-ivory-line bg-white text-ink hover:bg-ivory-muted'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Chart Settings</span>
            </button>
          </div>
        </div>

        {discoveryError && (
          <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            Market discovery error: {discoveryError}
          </div>
        )}

        {/* Row 2: All 11 Timeframes (`1m`..`1M`) with Native / Aggregated / Unavailable clarity */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ivory-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {LIVE_TIMEFRAMES.map((tf) => {
              const cap = currentCapabilities[tf];
              const isSelected = tf === selectedTimeframe;
              const isUnavailable =
                probingCoin !== selectedCoin &&
                Boolean(capabilitiesByCoin[selectedCoin]) &&
                cap.mode === 'unavailable';
              return (
                <button
                  key={tf}
                  type="button"
                  disabled={isUnavailable}
                  onClick={() => setSelectedTimeframe(tf)}
                  title={
                    isUnavailable
                      ? `${tf}: unavailable on Hyperliquid for ${selectedCoin}`
                      : `${tf}: ${cap.label}`
                  }
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-mono font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isUnavailable
                      ? 'cursor-not-allowed bg-ivory-muted text-ink-muted/45 line-through'
                      : isSelected
                        ? 'bg-teal text-white'
                        : 'border border-ivory-line bg-ivory/60 text-ink hover:bg-ivory-muted'
                  }`}
                >
                  <span>{tf}</span>
                  {cap.mode === 'aggregated' && cap.sourceTimeframe && (
                    <span
                      className={`text-[10px] font-sans ${
                        isSelected ? 'text-teal-100' : 'text-amber'
                      }`}
                    >
                      agg {cap.sourceTimeframe}
                    </span>
                  )}
                  {isUnavailable && (
                    <span className="text-[10px] font-sans no-underline">
                      unavailable
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted font-mono tabular-nums">
            {probingCoin === selectedCoin ? (
              <span>Probing TF support for {selectedCoin}...</span>
            ) : (
              <span>
                TF source: <strong className="text-ink">{activeCapability.label}</strong>
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Database className="h-3 w-3 text-teal" aria-hidden="true" />
              <span>
                {cachedLoadedCount > 0
                  ? `${cachedLoadedCount} cached`
                  : 'IndexedDB ready'}
              </span>
            </span>
            <button
              type="button"
              onClick={async () => {
                await clearCachedCandlesForCoin(selectedCoin);
                setReloadNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-1 rounded border border-ivory-line px-2 py-0.5 text-[11px] font-sans font-medium text-ink-muted hover:bg-ivory-muted hover:text-ink"
              title={`Clear IndexedDB candle cache for ${selectedCoin}`}
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear cache</span>
            </button>
          </div>
        </div>

        {/* User Display Settings Drawer (§0: clearly labeled "user setting – not a teacher rule") */}
        {settingsOpen && (
          <div className="border-t border-ivory-line pt-3 text-xs">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-ink">
                Chart Display Controls
              </span>
              <span className="font-mono text-[11px] text-amber">
                user setting – not a teacher rule
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5">
                <span className="text-ink-muted">Style:</span>
                {(['classic', 'hollow', 'bars'] as ChartVisualStyle[]).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() =>
                      setChartSettings((s) => ({ ...s, visualStyle: style }))
                    }
                    className={`rounded px-2 py-1 text-xs font-medium capitalize ${
                      chartSettings.visualStyle === style
                        ? 'bg-charcoal text-white'
                        : 'border border-ivory-line bg-ivory text-ink'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-ink-muted">Text size:</span>
                {(['XS', 'S', 'M', 'L'] as ChartLabelScale[]).map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    onClick={() =>
                      setChartSettings((s) => ({ ...s, labelScale: scale }))
                    }
                    className={`rounded px-2 py-1 text-xs font-mono font-semibold ${
                      chartSettings.labelScale === scale
                        ? 'bg-charcoal text-white'
                        : 'border border-ivory-line bg-ivory text-ink'
                    }`}
                  >
                    {scale}
                  </button>
                ))}
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink">
                <input
                  type="checkbox"
                  checked={chartSettings.showVolume}
                  onChange={(e) =>
                    setChartSettings((s) => ({ ...s, showVolume: e.target.checked }))
                  }
                />
                <span>Volume histogram</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink">
                <input
                  type="checkbox"
                  checked={chartSettings.showUtcTimestamps}
                  onChange={(e) =>
                    setChartSettings((s) => ({
                      ...s,
                      showUtcTimestamps: e.target.checked,
                    }))
                  }
                />
                <span>UTC timestamps</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink">
                <input
                  type="checkbox"
                  checked={chartSettings.showClosedVsFormingBadge}
                  onChange={(e) =>
                    setChartSettings((s) => ({
                      ...s,
                      showClosedVsFormingBadge: e.target.checked,
                    }))
                  }
                />
                <span>Show FORMING candle badge</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Main Interactive Candlestick Chart */}
      <LiveCandlestickChart
        coinLabel={activeAsset?.displaySymbol ?? selectedCoin}
        timeframe={selectedTimeframe}
        capability={activeCapability}
        candles={candles}
        loading={loadingSeries}
        loadingOlder={loadingOlder}
        hasMoreHistory={hasMoreHistory}
        error={seriesError}
        settings={chartSettings}
        onRequestOlderHistory={() => void handleRequestOlderHistory()}
        onRetryLoad={() => setReloadNonce((n) => n + 1)}
      />

      {/* Step 1 Verification & Build Stage Summary */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-ivory-line bg-white p-4 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-ink">
              Step 1 Active: Public Hyperliquid Feed &amp; All-TF Chart
            </h2>
            <span className="font-mono text-xs font-semibold text-teal">
              Stage 1 / 7 Ready
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
            Asset discovery queries <span className="font-mono text-ink">meta</span>,{' '}
            <span className="font-mono text-ink">spotMeta</span>, and{' '}
            <span className="font-mono text-ink">perpDexs</span> (
            {builderDexNames.length > 0
              ? `builder dexes: ${builderDexNames.join(', ')}`
              : 'no active builder dex markets returned'}
            ) with zero hardcoded symbols. Gold resolves dynamically and displays{' '}
            <span className="font-mono text-ink">&quot;not listed on this feed&quot;</span> if absent.
            Hidden timeframes stay lazy-loaded until selected; closed candles cache in IndexedDB;
            and the forming candle stays visibly marked <span className="font-mono text-amber">FORMING</span>{' '}
            so confirmations never fire mid-bar.
          </p>
          {wsNote && (
            <p className="mt-2 text-xs text-amber">
              Stream notice: {wsNote} (automatic backoff reconnect + snapshot gap refill active).
            </p>
          )}
        </div>

        <div className="rounded-lg border border-ivory-line bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Activity className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
            <span>Incremental Build Stages</span>
          </div>
          <ol className="mt-2 space-y-1 text-xs text-ink-muted font-mono">
            <li className="text-teal font-semibold">1. Data + all-TF chart (Done)</li>
            <li>2. Parent 1-2-3 + QML/Breaker boxes</li>
            <li>3. Local A–E + C→1 / D→2 handoff</li>
            <li>4. BOS 3·1 roll + 2-close MSS</li>
            <li>5. Cross-TF event matrix + alerts</li>
            <li>6. Models 1–8 + trade rules</li>
            <li>7. Candle-by-candle replay + tests</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
