import { useCallback, useEffect, useRef, useState } from 'react';
import {
  discoverHyperliquidAssets,
  postHyperliquidInfo,
  probeTimeframeCapabilities,
  refreshMarketMids,
  type AssetDiscoveryResult,
} from '../utils/hyperliquidClient';
import type { LiveTimeframe, TimeframeCapability } from '../types/liveMarking';

// Market listings and interval probes are shared even when four panels show the same coin.
export function useChartMarkets(coins: string[]) {
  const [discovery, setDiscovery] = useState<AssetDiscoveryResult | null>(null);
  const [discovering, setDiscovering] = useState(true);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [capabilitiesByCoin, setCaps] = useState<Record<string, Record<LiveTimeframe, TimeframeCapability>>>(
    {},
  );
  const capabilitiesRef = useRef(capabilitiesByCoin);
  const runDiscovery = useCallback(() => setRefresh((n) => n + 1), []);
  const coinKey = JSON.stringify([...new Set(coins)].sort());
  useEffect(() => {
    const controller = new AbortController();
    setDiscovering(true);
    setDiscoveryError(null);
    discoverHyperliquidAssets(postHyperliquidInfo, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDiscovery(result);
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setDiscoveryError(err instanceof Error ? err.message : 'Could not load market listings.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setDiscovering(false);
      });
    return () => controller.abort();
  }, [refresh]);
  const hasDiscovery = !!discovery;
  useEffect(() => {
    if (!hasDiscovery) return;
    const controller = new AbortController();
    for (const coin of JSON.parse(coinKey) as string[]) {
      if (
        capabilitiesRef.current[coin] &&
        Object.values(capabilitiesRef.current[coin]).some((c) => c.mode !== 'unavailable')
      )
        continue;
      probeTimeframeCapabilities(coin, postHyperliquidInfo, Date.now(), controller.signal).then((map) => {
        if (controller.signal.aborted) return;
        const next = { ...capabilitiesRef.current, [coin]: map };
        capabilitiesRef.current = next;
        setCaps(next);
      });
    }
    return () => controller.abort();
  }, [coinKey, hasDiscovery, refresh]);
  const dexNames = discovery?.builderDexNames;
  const watchlist = discovery?.watchlist;
  useEffect(() => {
    if (!dexNames || !watchlist) return;
    const selected: string[] = JSON.parse(coinKey);
    const visible = [...selected, ...watchlist.map(slot => slot.asset?.coin ?? '')];
    let pending: AbortController | undefined;
    const poll = async () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      // Settle even a hanging market before the next refresh. Keep successful
      // quotes from the same poll but never restore an old market or selection.
      const timeout = window.setTimeout(() => controller.abort(), 12000);
      const allMids = await refreshMarketMids(visible, dexNames, postHyperliquidInfo, controller.signal);
      window.clearTimeout(timeout);
      if (pending === controller)
        setDiscovery(old => old?.builderDexNames === dexNames ? { ...old, allMids } : old);
    };
    void poll();
    const timer = window.setInterval(poll, 20000);
    return () => {
      clearInterval(timer);
      pending?.abort();
      pending = undefined;
    };
  }, [coinKey, dexNames, watchlist]);
  return {
    assets: discovery?.assets ?? [],
    watchlist: discovery?.watchlist ?? [],
    allMids: discovery?.allMids ?? {},
    builderDexNames: discovery?.builderDexNames ?? [],
    discovering,
    discoveryError,
    runDiscovery,
    capabilitiesByCoin,
  };
}
export type ChartMarkets = ReturnType<typeof useChartMarkets>;
