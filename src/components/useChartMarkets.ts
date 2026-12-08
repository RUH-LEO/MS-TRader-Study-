import { useCallback, useEffect, useRef, useState } from 'react';
import {
  discoverHyperliquidAssets,
  postHyperliquidInfo,
  probeTimeframeCapabilities,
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
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setInterval(async () => {
      try {
        const raw = (await postHyperliquidInfo({ type: 'allMids' }, controller.signal)) as Record<
          string,
          unknown
        >;
        const mids = Object.fromEntries(
          Object.entries(raw)
            .map(([k, v]) => [k, Number(v)])
            .filter(([, v]) => Number.isFinite(v)),
        );
        if (!controller.signal.aborted)
          setDiscovery((old) => (old ? { ...old, allMids: { ...old.allMids, ...mids } } : null));
      } catch {
        /* Retry on the next price update. */
      }
    }, 20000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, []);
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
