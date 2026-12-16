import './chartWorkspace.css';
import { useChartMarkets } from './useChartMarkets';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { applyTeachingLayout, initialPanelSelections, type ReplayPosition } from '../utils/chartPanelSelections';
import { type LiveTimeframe } from '../types/liveMarking';
import {
  LiveMarkingBottomDock,
  LiveMarkingPanel,
  type LiveMarkingDockState,
  type LiveMarkingViewProps,
} from './LiveMarkingView';

type Sync = { symbol: boolean; time: boolean; replay: boolean; crosshair: boolean };

export interface ChartPanelBinding {
  index: number;
  selected: boolean;
  multiChart?: boolean;
  linkedReplay: boolean;
  coin: string;
  timeframe: LiveTimeframe;
  replay: ReplayPosition;
  setCoin: (coin: string) => void;
  setTimeframe: (tf: LiveTimeframe) => void;
  setReplay: (value: Partial<ReplayPosition>) => void;
  crosshairTime?: number | null;
  onCrosshairTime?: (value: number | null) => void;
  syncedAnchorTime?: number | null;
  onAnchorTimeChange?: (value: number | null) => void;
  popOut: () => void;
  popped: boolean;
}

function initialPanels() {
  try {
    return initialPanelSelections(JSON.parse(localStorage.getItem('ms-study.chart.selections.v1') || '[]'));
  } catch {
    return initialPanelSelections();
  }
}

// A stable portal host keeps the canvas, replay cursor and drawing history mounted
// when the user detaches or reattaches a pane.
function PaneHost({
  index,
  active,
  onActivate,
  children,
}: {
  index: number;
  active: boolean;
  onActivate: () => void;
  children: (toggle: () => void, popped: boolean) => ReactNode;
}) {
  const dock = useRef<HTMLDivElement>(null);
  const popup = useRef<Window | null>(null);
  const [host] = useState(() => document.createElement('div'));
  const [popped, setPopped] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    dock.current?.appendChild(host);
    return () => {
      popup.current?.close();
      host.remove();
    };
  }, [host]);
  const toggle = () => {
    if (popup.current && !popup.current.closed) {
      popup.current.close();
      return;
    }
    const win = window.open('', '_blank', 'popup,width=1120,height=800');
    if (!win) {
      setError('Pop-out was blocked. Allow pop-ups for this preview or use Maximize.');
      return;
    }
    setError('');
    popup.current = win;
    win.document.title = 'Study Desk · Chart ' + (index + 1);
    const base = win.document.createElement('base');
    base.href = document.baseURI;
    win.document.head.append(base);
    document
      .querySelectorAll('style, link[rel="stylesheet"]')
      .forEach((el) => win.document.head.append(el.cloneNode(true)));
    win.document.documentElement.className = document.documentElement.className;
    win.document.body.className = 'study-window';
    win.document.body.append(host);
    setPopped(true);
    win.addEventListener(
      'pagehide',
      () => {
        popup.current = null;
        dock.current?.append(host);
        setPopped(false);
      },
      { once: true },
    );
  };
  return (
    <section
      className={'study-pane' + (active ? ' active' : '')}
      onFocusCapture={onActivate}
      onPointerDownCapture={onActivate}
    >
      <div ref={dock} className="study-dock" />
      {popped && (
        <button className="desk-action" onClick={toggle}>
          Return chart {index + 1} to grid
        </button>
      )}
      {error && <span role="status">{error}</span>}
      {createPortal(children(toggle, popped), host)}
    </section>
  );
}

export function ChartWorkspace(props: LiveMarkingViewProps) {
  const [panels, setPanels] = useState(initialPanels);
  const [count, setCount] = useState<1 | 2 | 4>(() => {
    try {
      const n = Number(localStorage.getItem('ms-study.chart.layout.v1'));
      return n === 2 || n === 4 ? n : 1;
    } catch {
      return 1;
    }
  });
  const markets = useChartMarkets(panels.slice(0, count).map((p) => p.coin));
  const [active, setActive] = useState(0);
  const [sync, setSync] = useState<Sync>({ symbol: false, time: false, replay: false, crosshair: false });
  const [cursor, setCursor] = useState<{ index: number; time: number | null }>({ index: -1, time: null });
  const [anchorSync, setAnchorSync] = useState<{ index: number; time: number | null }>({ index: -1, time: null });
  const [activeDock, setActiveDock] = useState<LiveMarkingDockState | null>(null);
  const setCursorFor = useCallback((index: number, time: number | null) => {
    setCursor((last) => (last.index === index && last.time === time ? last : { index, time }));
  }, []);
  const setAnchorFor = useCallback((index: number, time: number | null) => {
    setAnchorSync((last) => (last.index === index && last.time === time ? last : { index, time }));
  }, []);
  const handleDockChange = useCallback((index: number, nextDock: LiveMarkingDockState) => {
    setActiveDock((prev) => (prev && prev.panelIndex === index && prev === nextDock ? prev : nextDock));
  }, []);
  const selectCount = (n: 1 | 2 | 4) => {
    if (n > count && (sync.symbol || sync.replay))
      setPanels((old) =>
        old.map((p, i) =>
          i >= count && i < n
            ? {
                ...p,
                coin: sync.symbol ? old[active].coin : p.coin,
                replay: sync.replay ? old[active].replay : p.replay,
              }
            : p,
        ),
      );
    setActive((i) => Math.min(i, n - 1));
    setCount(n);
  };
  const activateTeachingPreset = () => {
    setPanels((old) => applyTeachingLayout(
      old, old[active]?.coin ?? 'BTC', sync.replay ? old[active]?.replay : undefined,
    ));
    setActive(0);
    setCount(4);
  };
  useEffect(() => {
    try {
      localStorage.setItem('ms-study.chart.layout.v1', String(count));
      localStorage.setItem(
        'ms-study.chart.selections.v1',
        JSON.stringify(panels.map(({ coin, tf }) => ({ coin, tf }))),
      );
    } catch {
      /* Chart continues to work without saved preferences. */
    }
  }, [count, panels]);
  const selectCoin = (id: number, coin: string) =>
    setPanels((old) =>
      old.map((p, i) => ((i === id || (sync.symbol && i < count)) && p.coin !== coin ? { ...p, coin } : p)),
    );
  const selectReplay = (id: number, value: Partial<ReplayPosition>) =>
    setPanels((old) =>
      old.map((p, i) =>
        i === id || (sync.replay && i < count) ? { ...p, replay: { ...p.replay, ...value } } : p,
      ),
    );
  const toggleSync = (k: keyof Sync) => {
    const enabled = !sync[k];
    if (enabled && k === 'symbol')
      setPanels((old) => old.map((p, i) => (i < count ? { ...p, coin: old[active].coin } : p)));
    if (enabled && k === 'replay')
      setPanels((old) => old.map((p, i) => (i < count ? { ...p, replay: old[active].replay } : p)));
    if (k === 'crosshair') setCursor({ index: -1, time: null });
    if (k === 'time') setAnchorSync({ index: -1, time: null });
    setSync({ ...sync, [k]: enabled });
  };
  const isTeachingPresetActive =
    count === 4 &&
    panels[0]?.tf === '4h' &&
    panels[1]?.tf === '1h' &&
    panels[2]?.tf === '15m' &&
    panels[3]?.tf === '5m';
  return (
    <div className="study-workspace">
      <nav className="desk-bar layout-bar" aria-label="Chart workspace">
        <strong>Chart layout</strong>
        {([1, 2, 4] as const).map((n) => (
          <button key={n} type="button" aria-pressed={count === n} onClick={() => selectCount(n)}>
            {n} {n === 1 ? 'chart' : 'charts'}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={isTeachingPresetActive}
          onClick={activateTeachingPreset}
          title="Load 4-panel multi-timeframe teaching layout: 4h, 1h, 15m, 5m"
        >
          H4 / H1 / 15m / 5m
        </button>
        {count > 1 && (
          <>
            <span className="desktop-sync">Link panels</span>
            {(['symbol', 'time', 'crosshair', 'replay'] as const).map((k) => (
              <label key={k}>
                <input type="checkbox" checked={sync[k]} onChange={() => toggleSync(k)} />
                {k}
              </label>
            ))}
            <label className="panel-switch">
              Panel{' '}
              <select
                aria-label="Active chart panel"
                value={active}
                onChange={(e) => setActive(Number(e.target.value))}
              >
                {panels.slice(0, count).map((p, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {p.coin} {p.tf}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </nav>
      <div className={'study-layout cols-' + count}>
        {panels.slice(0, count).map((p, i) => (
          <PaneHost key={i} index={i} active={active === i} onActivate={() => setActive(i)}>
            {(popOut, popped) => (
              <LiveMarkingPanel
                {...props}
                markets={markets}
                onDockChange={handleDockChange}
                panel={{
                  index: i,
                  selected: i === active,
                  multiChart: count > 1,
                  linkedReplay: sync.replay && count > 1,
                  coin: p.coin,
                  timeframe: p.tf,
                  replay: p.replay,
                  setCoin: (coin) => selectCoin(i, coin),
                  setTimeframe: (tf) => setPanels((old) => old.map((v, id) => (id === i ? { ...v, tf } : v))),
                  setReplay: (value) => selectReplay(i, value),
                  crosshairTime: sync.crosshair && cursor.index !== i ? cursor.time : undefined,
                  onCrosshairTime: sync.crosshair ? (time) => setCursorFor(i, time) : undefined,
                  syncedAnchorTime: sync.time && anchorSync.index !== i ? anchorSync.time : undefined,
                  onAnchorTimeChange: sync.time ? (time) => setAnchorFor(i, time) : undefined,
                  popOut,
                  popped,
                }}
              />
            )}
          </PaneHost>
        ))}
      </div>
      {activeDock && <LiveMarkingBottomDock dock={activeDock} onJumpToRule={props.onJumpToRule} />}
    </div>
  );
}
