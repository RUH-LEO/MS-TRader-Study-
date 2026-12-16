import { LIVE_TIMEFRAMES, type LiveCandle, type LiveTimeframe, type TimeframeCapability, type TimeframeStructureResult } from '../types/liveMarking';
import { evaluateDeskStructure, initialStudyBars, nextStudyClose, referenceStart, studyWindow } from './studyHistory';
import {
  areContiguousStudyEvidenceBars, getTimeBasisForCapability, getUtcBucketBounds, isCompleteStudyEvidenceBar,
  mergeCandlesByOpenTime, TIMEFRAME_APPROX_MS,
} from './timeframeAggregator';

/** Both timestamps are exclusive close boundaries. A still-open higher bar
 * does not make the preceding close stale until another close is due. */
export function linkedHistoryIssue(tf: LiveTimeframe, structure: TimeframeStructureResult | undefined,
  cap: TimeframeCapability | undefined, cutoff: number) {
  if (cap?.mode === 'unavailable') return 'Unavailable';
  if (!structure?.closedCandleCount) return 'Not loaded at cutoff';
  const last = structure.lastClosedTime;
  if (last == null || last > cutoff) return 'No comparable snapshot at this cutoff';
  const basis = cap ? getTimeBasisForCapability(cap) : structure.timeBasis;
  if (cutoff >= nextStudyClose(tf, last, basis, structure.history)) return 'Stale · missing expected close';
  if (structure.history?.limited) return structure.history.start > structure.history.referenceStart
    ? 'Limited history · missing starting bars' : 'Limited history · gap or incomplete bars';
  return null;
}

export function linkedSeriesKey(coin: string, tf: LiveTimeframe, cap: TimeframeCapability) {
  return `${coin}::${tf}::${getTimeBasisForCapability(cap)}`;
}

function matchesSource(bar: LiveCandle, cap: TimeframeCapability) {
  return cap.mode === 'aggregated' ? bar.aggregatedFrom === cap.sourceTimeframe : !bar.aggregatedFrom;
}

/** Keep private pages outside the live cache. Clip before choosing the study
 * checkpoint, since a later candle can select an entirely different window. */
export function linkedStudyWindow(key: string, tf: LiveTimeframe, cap: TimeframeCapability, cutoff: number,
  live: readonly LiveCandle[], page: readonly LiveCandle[] = []) {
  const eligible = (bar: LiveCandle) => bar.closeTime < cutoff && matchesSource(bar,cap);
  const prefix = live.filter(eligible);
  const combined = page.length ? mergeCandlesByOpenTime(page.filter(eligible), prefix, cutoff) : prefix;
  return studyWindow(combined, tf, key);
}

/** One request per source close, including unsuccessful requests. A missing
 * weekly source on a 1m chart must not cause another query every minute. */
export function linkedHistoryRequest(coin: string, tf: LiveTimeframe, cap: TimeframeCapability,
  cutoff: number, last: number | null | undefined, reload: number) {
  const key = linkedSeriesKey(coin, tf, cap);
  const step = TIMEFRAME_APPROX_MS[tf];
  const anchor = last ?? 0;
  const due = cap.mode === 'aggregated' ? getUtcBucketBounds(cutoff, tf).start :
    anchor + Math.floor((cutoff - anchor) / step) * step;
  const seed = referenceStart(cap.mode === 'aggregated' ? getUtcBucketBounds(due-1,tf).start : due-step,tf,key);
  return {
    id: [key, cap.sourceTimeframe, due, seed, reload].join('/'),
    params: { coin, targetTimeframe:tf, capability:cap, endTimeMs:cutoff - 1, targetBars:initialStudyBars(tf, cutoff, key) },
  };
}

/** A cached count alone says nothing about whether the latest close is present. */
export function hasCurrentAuxiliaryHistory(bars: LiveCandle[], key: string, tf: LiveTimeframe, now: number,
  cap?: TimeframeCapability) {
  const complete = studyWindow(bars,tf,key).filter(isCompleteStudyEvidenceBar);
  const last = complete.at(-1);
  if (!last) return false;
  const start = complete[0].openTime;
  const expected = referenceStart(last.openTime,tf,key);
  if (start > expected || complete[0].closeTime < expected) return false;
  const through = last.closeTime + 1;
  return through <= now && now < nextStudyClose(tf,through,last.timeBasis,{start,count:complete.length}) &&
    complete.every((bar,i) => (!cap || matchesSource(bar,cap)) && (!i || areContiguousStudyEvidenceBars(complete[i-1],bar)));
}

type PerSource<T> = Partial<Record<LiveTimeframe, T>>;
export type LinkedPage = { id: string; candles: LiveCandle[]; failed: boolean };
export type LinkedInput = {
  coin: string; primary: LiveTimeframe; cutoff: number; reload: number;
  sources: readonly LiveTimeframe[]; capabilities: PerSource<TimeframeCapability>;
  series: Record<string, LiveCandle[]>; windows: PerSource<LiveCandle[]>; structures: PerSource<TimeframeStructureResult>;
  settings: Parameters<typeof evaluateDeskStructure>[2]; rules: Parameters<typeof evaluateDeskStructure>[3];
};

/** Source rows can report why they are unavailable. Only verified snapshots
 * and their own matching windows can supply overlays, confirmations or zones. */
export function linkedStudyHistory(input: LinkedInput, pages: PerSource<LinkedPage>) {
  const { coin, primary, cutoff, reload, capabilities, series, settings, rules } = input;
  const snapshots = { ...input.structures };
  const verified: PerSource<TimeframeStructureResult> = { [primary]: snapshots[primary] };
  const windows: PerSource<LiveCandle[]> = { [primary]: input.windows[primary]?.filter(bar => bar.closeTime < cutoff) };
  const requests: ReturnType<typeof linkedHistoryRequest>[] = [];
  const failures: PerSource<string> = {};
  for (const tf of LIVE_TIMEFRAMES) {
    if (tf === primary) continue;
    const cap = capabilities[tf];
    if (cap && !linkedHistoryIssue(tf, snapshots[tf], cap, cutoff) &&
        input.windows[tf]?.every(bar => matchesSource(bar,cap))) {
      verified[tf] = snapshots[tf];
      windows[tf] = input.windows[tf]?.filter(bar => bar.closeTime < cutoff);
      continue;
    }
    if (!input.sources.includes(tf) || !cutoff || !cap?.sourceTimeframe || cap.mode === 'unavailable') continue;
    const key = linkedSeriesKey(coin, tf, cap);
    const request = linkedHistoryRequest(coin,tf,cap,cutoff,snapshots[tf]?.lastClosedTime,reload);
    const page = pages[tf]?.id === request.id ? pages[tf] : undefined;
    const bars = linkedStudyWindow(key, tf, cap, cutoff, series[key] ?? [], page?.candles);
    if (bars.length) {
      const source = evaluateDeskStructure(bars, tf, settings, rules, {
        feed:'hyperliquid', instrument:coin, timeBasis:getTimeBasisForCapability(cap),
      });
      snapshots[tf] = source;
      if (!linkedHistoryIssue(tf, source, cap, cutoff)) {
        verified[tf] = source;
        windows[tf] = bars;
        continue;
      }
    } else delete snapshots[tf];
    if (!page) requests.push(request);
    else if (page.failed) failures[tf] = 'History request failed';
    else if (!page.candles.length) failures[tf] = 'No source candles returned';
  }
  return {snapshots, verified, windows, requests, failures};
}
