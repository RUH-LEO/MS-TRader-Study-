import { useEffect, useMemo, useRef, useState } from 'react';
import type { LiveTimeframe } from '../types/liveMarking';
import { fetchCandleHistoryRange, postHyperliquidInfo } from '../utils/hyperliquidClient';
import { linkedStudyHistory, type LinkedInput, type LinkedPage } from '../utils/linkedHistory';

/** One private page per interval. Re-rendering or refreshing the live series
 * does not restart a pending request, and the page never enters live storage. */
export function useLinkedStudyHistory(input: LinkedInput, loadMissing: boolean) {
  const [pages, setPages] = useState<Partial<Record<LiveTimeframe, LinkedPage>>>({});
  const pending = useRef(new Map<string, AbortController>());
  const linked = useMemo(() => linkedStudyHistory(input, pages), [input, pages]);

  useEffect(() => {
    const active = pending.current;
    return () => {
      active.forEach(controller => controller.abort());
      active.clear();
    };
  }, []);

  useEffect(() => {
    const active = pending.current;
    const wanted = loadMissing ? linked.requests : [];
    for (const [id, controller] of active) {
      if (!wanted.some(request => request.id === id)) {
        controller.abort();
        active.delete(id);
      }
    }
    for (const { id, params } of wanted) {
      if (active.size >= 3) break;
      if (active.has(id)) continue;
      const controller = new AbortController();
      active.set(id, controller);
      const { signal } = controller;
      // Allow the initial live fetch to satisfy a request first. Quick replay
      // scrubs cancel this timer without making a network request.
      const timer = window.setTimeout(async () => {
        const page: LinkedPage = { id, candles: [], failed:false };
        try {
          const result = await fetchCandleHistoryRange(params, postHyperliquidInfo, Date.now(), signal);
          page.candles = result.candles;
        } catch {
          page.failed = true;
        }
        if (signal.aborted) return;
        active.delete(id);
        setPages(previous => ({ ...previous, [params.targetTimeframe]:page }));
      }, 600);
      signal.addEventListener('abort', () => window.clearTimeout(timer), { once:true });
    }
  }, [linked.requests, loadMissing]);

  return linked;
}
