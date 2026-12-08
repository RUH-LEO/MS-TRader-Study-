import { LIVE_TIMEFRAMES, type LiveTimeframe } from '../types/liveMarking';

export type ReplayPosition = { active: boolean; cutoff: number };
export type PanelSelection = { coin: string; tf: LiveTimeframe; replay: ReplayPosition };

export function initialPanelSelections(input: unknown = []): PanelSelection[] {
  const saved: Partial<PanelSelection>[] = Array.isArray(input) ? input : [];
  return (['15m', '1h', '5m', '4h'] as LiveTimeframe[]).map((tf, i) => ({
    coin: typeof saved[i]?.coin === 'string' && saved[i].coin!.length > 0 ? saved[i].coin! : 'BTC',
    tf: LIVE_TIMEFRAMES.includes(saved[i]?.tf as LiveTimeframe) ? saved[i].tf! : tf,
    replay: { active: false, cutoff: 0 },
  }));
}
