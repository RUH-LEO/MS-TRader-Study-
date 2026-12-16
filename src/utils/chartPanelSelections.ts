import { LIVE_TIMEFRAMES, type LiveTimeframe } from '../types/liveMarking';
import { barAtOrBefore } from '../components/chartNavigation';

export type ReplayPosition = { active: boolean; cutoff: number };
export type PanelSelection = { coin: string; tf: LiveTimeframe; replay: ReplayPosition };

export const TEACHING_TIMEFRAMES: readonly [LiveTimeframe, LiveTimeframe, LiveTimeframe, LiveTimeframe] = [
  '4h',
  '1h',
  '15m',
  '5m',
] as const;

export function initialPanelSelections(input: unknown = []): PanelSelection[] {
  const saved: Partial<PanelSelection>[] = Array.isArray(input) ? input : [];
  return (['15m', '1h', '5m', '4h'] as LiveTimeframe[]).map((tf, i) => ({
    coin: typeof saved[i]?.coin === 'string' && saved[i].coin!.length > 0 ? saved[i].coin! : 'BTC',
    tf: LIVE_TIMEFRAMES.includes(saved[i]?.tf as LiveTimeframe) ? saved[i].tf! : tf,
    replay: { active: false, cutoff: 0 },
  }));
}

export function applyTeachingLayout(
  panels: readonly PanelSelection[],
  activeCoin: string,
  linkedReplay?: ReplayPosition,
): PanelSelection[] {
  const coin = activeCoin || 'BTC';
  return TEACHING_TIMEFRAMES.map((tf, index) => ({
    coin,
    tf,
    replay: linkedReplay ?? panels[index]?.replay ?? { active: false, cutoff: 0 },
  }));
}

export function resolveSyncedCandleAnchor<T extends { openTime: number }>(
  candles: readonly T[],
  targetTimeMs: number | null,
): number | null {
  if (targetTimeMs == null || !Number.isFinite(targetTimeMs) || candles.length === 0) {
    return null;
  }
  const idx = barAtOrBefore(candles, targetTimeMs);
  if (idx < 0) return candles[0].openTime;
  return candles[idx].openTime;
}
