export type LiveTimeframe =
  | '1m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '12h'
  | '1d'
  | '1w'
  | '1M';

export const LIVE_TIMEFRAMES: readonly LiveTimeframe[] = [
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '12h',
  '1d',
  '1w',
  '1M',
] as const;

export type AssetMarketKind = 'perp' | 'spot' | 'builder-perp';

export interface DiscoveredAsset {
  /** Exact coin string expected by Hyperliquid `candleSnapshot` / `candle` WS / `allMids` */
  coin: string;
  /** Human-readable display symbol (e.g. BTC, ETH, SOL, PURR/USDC, xyz:GOLD) */
  displaySymbol: string;
  /** Underlying base ticker (e.g. BTC, GOLD, PAXG) */
  baseTicker: string;
  /** Market category */
  kind: AssetMarketKind;
  /** Builder dex name if builder-perp, otherwise "Hyperliquid Main" or "Hyperliquid Spot" */
  dexLabel: string;
  /** Optional szDecimals for formatting */
  szDecimals: number;
  /** Live mid price from allMids if available */
  midPrice?: number;
}

export interface WatchlistSlot {
  id: 'BTC' | 'SOL' | 'ETH' | 'GOLD';
  label: string;
  listed: boolean;
  asset?: DiscoveredAsset;
  statusNote: string;
}

export type TimeframeSupportMode = 'native' | 'aggregated' | 'unavailable';

export interface TimeframeCapability {
  timeframe: LiveTimeframe;
  mode: TimeframeSupportMode;
  sourceTimeframe?: LiveTimeframe;
  label: string;
}

export interface LiveCandle {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  trades: number;
  isClosed: boolean;
  aggregatedFrom?: LiveTimeframe;
}

export type FeedConnectionStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'offline'
  | 'idle';

export interface CandleSeriesState {
  coin: string;
  timeframe: LiveTimeframe;
  effectiveSourceTimeframe: LiveTimeframe | null;
  capability: TimeframeCapability;
  candles: LiveCandle[];
  loading: boolean;
  loadingOlder: boolean;
  hasMoreHistory: boolean;
  error: string | null;
  lastSyncedAt: number | null;
  fromCacheCount: number;
}

export type ChartVisualStyle = 'classic' | 'hollow' | 'bars';
export type ChartLabelScale = 'XS' | 'S' | 'M' | 'L';

export interface LiveChartSettings {
  visualStyle: ChartVisualStyle;
  labelScale: ChartLabelScale;
  showVolume: boolean;
  showClosedVsFormingBadge: boolean;
  showUtcTimestamps: boolean;
}
