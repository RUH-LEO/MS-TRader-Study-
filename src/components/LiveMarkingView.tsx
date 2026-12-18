import { planScenario, stopSummary } from '../utils/studyScenario';
import { requiresStopReview } from '../utils/signalsAndOverlays';
import { passesManualStudyFloor, manualStudyCandidates, manualStudyEvidenceStatus, manualStudyStructureLinks, replayEntrySeries, replayEvidenceBars, replayHistoryWindow, replayTimeline } from '../utils/manualStudyDisplay';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hasCurrentAuxiliaryHistory, linkedHistoryIssue, type LinkedInput } from '../utils/linkedHistory';
import { useLinkedStudyHistory } from './useLinkedStudyHistory';
import { Model6Evidence } from './Model6Evidence';
import {
  Bell,
  ChevronDown,
  Database,
  Eye,
  FastForward,
  History,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  DEFAULT_CROSS_TF_OVERLAY_SOURCES,
  LIVE_TIMEFRAMES,
  type ChartLabelScale,
  type ChartVisualStyle,
  type FeedConnectionStatus,
  type LiveCandle,
  type LiveChartSettings,
  type LiveDisplayMode,
  type LiveOverlayVisibility,
  type LiveStudySettings,
  type LiveTimeframe,
  type LiveToastNotification,
  type SeriesContinuityReport,
  type StudyTradeSignal,
  type TimeBasis,
  type TimeframeCapability,
  type TimeframeStructureResult,
  type WhyMarkTarget,
} from '../types/liveMarking';
import type { StudyDeskState, StudyRule } from '../types/study';
import {
  clearCachedCandlesForCoin,
  loadCachedCandlesFromIndexedDb,
  saveCachedCandlesToIndexedDb,
} from '../utils/candleCacheDb';
import {
  fetchCandleHistoryRange,
  HyperliquidWsClient,
  postHyperliquidInfo,
} from '../utils/hyperliquidClient';
import {
  buildCrossTfOverlays,
  evaluateModel6Context,
  evaluateSbtStudySignals,
  isSignalCurrentLifecycleState,
  resolveSignalApprovalStatus,
  parentRegimeStart,
  selectFreshStudyPlan,
  selectContextAreas,
  studyPlanContext,
  type Model6HtfContext,
} from '../utils/signalsAndOverlays';
import {
  DISPLAY_MODE_CONFIGS,
  canFollowH1,
  chartPrices,
  MARKET_REFERENCE_LABEL,
  MARKET_REFERENCE_DESCRIPTION,
  displayStructureText,
  importedStructureLabels,
  applyDisplayModeToAppearance,
  applyDisplayModeToOverlays,
  getCoreStructureOverlays,
  resolveEffectiveOverlayStates,
  autoFibPurpose,
  type OverlayViewport,
  resolveInitialDisplayMode,
  describeZoneReference,
  lastReferenceCandle,
  resolveSelectedMarkFromSourcesAtCutoff,
  selectContextScenario,
  visibleContextAreas,
} from '../utils/chartDisplayModes';
import {
  DEFAULT_LIVE_STUDY_SETTINGS,
} from '../utils/structureEngine';
import { auditRecord, downloadStudyAudit, evaluateDeskStructure, expectedStudyClose, historyLines, historyRevision, initialStudyBars, rememberStudyOrigin, studyWindow } from '../utils/studyHistory';
import { latestReturnShift, returnView, returnName, returnPrice, returnSummary, returnGroupStatus } from '../utils/returnDisplay';
import { enabledFibKinds, FIB_KINDS } from '../utils/autoFibs';
import { explainEmptySetup } from '../utils/setupExplanation';
import {
  aggregateCandlesUtc,
  buildTimeframeCapabilities,
  detectSeriesDiscontinuities,
  getCloseBoundaryTimeMs,
  getTimeBasisForCapability,
  isCompleteStudyEvidenceBar,
  mergeCandlesByOpenTime,
  scheduleCloseRefill,
} from '../utils/timeframeAggregator';
import { LiveCandlestickChart } from './LiveCandlestickChart';
import {
  CrossTfMatrixPanel,
  getSelectedMarkId,
  StudySettingsDrawer,
  StudySignalsPanel,
  WhyMarkInspectorPanel,
} from './LiveMarkingPanels';

import { ChartStyleEditor, readPanelPreference, savePanelPreference, type Preset } from './ChartStyleEditor';
import {
  DEFAULT_APPEARANCE,
  MIDNIGHT_NAVY_CANVAS,
  WARM_PEARL_CANVAS,
  chartLayers,
  type ChartAppearance,
} from './chartAppearance';
import type { ChartMarkets } from './useChartMarkets';
import type { ChartPanelBinding } from './ChartWorkspace';
import { useChartScreen } from './useChartScreen';

export interface LiveMarkingViewProps {
  studyState: StudyDeskState;
  onJumpToRule?: (ruleId: string) => void;
}

export interface LiveMarkingDockState {
  panelIndex: number;
  selectedCoin: string;
  selectedTimeframe: LiveTimeframe;
  setSelectedTimeframe: (tf: LiveTimeframe) => void;
  selectedMark: WhyMarkTarget | null;
  setSelectedMark: (target: WhyMarkTarget | null) => void;
  primaryStructure: TimeframeStructureResult | null;
  primarySignals: StudyTradeSignal[];
  freshPlan?: StudyTradeSignal;
  signalsHiddenBySettings?: boolean;
  model6Context: Model6HtfContext;
  continuityByTf: Partial<Record<LiveTimeframe, SeriesContinuityReport>>;
  currentCapabilities: Record<LiveTimeframe, TimeframeCapability>;
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>;
  signalsByTf: Partial<Record<LiveTimeframe, StudyTradeSignal[]>>;
  syncingMatrix: boolean;
  matrixSyncError: string | null;
  onSyncAllMatrix: () => void;
  studySettings: LiveStudySettings;
  overlays: LiveOverlayVisibility;
  compact: 'full' | 'slim' | 'chart';
  maximized: boolean;
  fullscreen: boolean;
  codebookRules: readonly StudyRule[];
}

export function LiveMarkingBottomDock({
  dock,
  onJumpToRule,
}: {
  dock: LiveMarkingDockState;
  onJumpToRule?: (ruleId: string) => void;
}) {
  if (dock.compact === 'chart' || dock.maximized || dock.fullscreen) {
    return null;
  }
  const {
    selectedCoin,
    selectedTimeframe,
    setSelectedTimeframe,
    selectedMark,
    setSelectedMark,
    primaryStructure,
    primarySignals,
    freshPlan,
    signalsHiddenBySettings,
    model6Context,
    continuityByTf,
    currentCapabilities,
    structuresByTf,
    signalsByTf,
    syncingMatrix,
    matrixSyncError,
    onSyncAllMatrix,
    studySettings,
    overlays,
    codebookRules,
  } = dock;

  return (
    <div className="study-shared-dock">
      <div className="desk-regular grid gap-4 lg:grid-cols-2">
        <WhyMarkInspectorPanel
          selectedMark={selectedMark}
          limitedHistory={selectedMark && selectedMark.kind !== 'signal'
            ? structuresByTf[selectedMark.item.sourceTf]?.history?.limited
            : primaryStructure?.history?.limited}
          codebookRules={codebookRules}
          recentEvents={primaryStructure?.events}
          studySettings={studySettings}
          selectedCoin={selectedCoin}
          onClearSelection={() => setSelectedMark(null)}
          onSelectEvent={(evt) => setSelectedMark({ kind: 'event', item: evt })}
          onJumpToRule={onJumpToRule}
        />

        {overlays.step2CheckMode ? (
          <div className="rounded-lg border border-ivory-line bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-ink">
                Step 2 Check Mode · Parent 1-2-3 &amp; Boxes ({selectedCoin} {selectedTimeframe})
              </h3>
              <span className="font-mono text-[11px] font-semibold text-teal">
                {primaryStructure?.parentDirection?.toUpperCase() ?? 'NEUTRAL'}
              </span>
            </div>
            <div className="rounded border border-ivory-line bg-ivory px-3 py-2 font-mono text-[11px] text-ink-muted">
              Settings: wickFilter={studySettings.wickFilterEnabled ? `ON (${studySettings.wickMaxMultipleOfBody}x)` : 'OFF'} · bInvalidates={studySettings.bInvalidates ? 'ON' : 'OFF'} · boxInvalidation={studySettings.boxInvalidation ? 'ON' : 'OFF'}
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-ivory-line/60 rounded border border-ivory-line">
              {(() => {
                const parentPts = (primaryStructure?.points ?? []).filter(
                  (p) => p.scope === 'parent' && (p.pointKey === '1' || p.pointKey === '2' || p.pointKey === '3' || p.pointKey === '3?'),
                );
                const parentBoxes = (primaryStructure?.boxes ?? []).filter(
                  (b) => b.scope === 'parent',
                );
                if (parentPts.length === 0 && parentBoxes.length === 0) {
                  return (
                    <div className="px-3 py-4 text-center text-xs text-ink-muted">
                      {primaryStructure?.emptyReason ?? 'Waiting for closed parent marks.'}
                    </div>
                  );
                }
                return (
                  <>
                    {parentPts.map((pt) => (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => setSelectedMark({ kind: 'point', item: pt })}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-[11px] hover:bg-ivory ${
                          selectedMark?.item.id === pt.id ? 'bg-teal-soft/50 font-semibold' : ''
                        }`}
                      >
                        <span className="text-ink">
                          P{pt.label} ({pt.status})
                        </span>
                        <span className="text-ink tabular-nums">
                          {pt.price.toLocaleString('en-US', { maximumFractionDigits: 2 })} · {new Date(pt.extremeTime).toISOString().slice(0, 16).replace('T', ' ')} UTC
                        </span>
                      </button>
                    ))}
                    {parentBoxes.map((bx) => (
                      <button
                        key={bx.id}
                        type="button"
                        onClick={() => setSelectedMark({ kind: 'box', item: bx })}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-[11px] hover:bg-ivory ${
                          selectedMark?.item.id === bx.id ? 'bg-teal-soft/50 font-semibold' : ''
                        }`}
                      >
                        <span className="text-ink">
                          {bx.kind === 'BRK' ? 'Breaker' : 'QML'} {displayStructureText(bx.sourcePointLabel, primaryStructure?.history?.limited)} ({bx.status})
                        </span>
                        <span className="text-ink tabular-nums">
                          {bx.bottom.toLocaleString('en-US', { maximumFractionDigits: 2 })}–{bx.top.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        </span>
                      </button>
                    ))}
                  </>
                );
              })()}
            </div>
          </div>
        ) : (
          <StudySignalsPanel
            primaryTf={selectedTimeframe}
            model6Context={model6Context}
            signals={primarySignals}
            currentPlan={freshPlan ?? null}
            signalsHiddenBySettings={Boolean(signalsHiddenBySettings)}
            continuityReport={continuityByTf[selectedTimeframe] ?? null}
            selectedMarkId={getSelectedMarkId(selectedMark)}
            onSelectSignal={(sig) => setSelectedMark({ kind: 'signal', item: sig })}
          />
        )}
      </div>

      {!overlays.step2CheckMode && (
        <>
        {matrixSyncError && <p role="status" className="text-xs text-amber">{matrixSyncError}</p>}
        <CrossTfMatrixPanel
          selectedTimeframe={selectedTimeframe}
          capabilities={currentCapabilities}
          structuresByTf={structuresByTf}
          signalsByTf={signalsByTf}
          continuityByTf={continuityByTf}
          syncingMatrix={syncingMatrix}
          onSelectTimeframe={setSelectedTimeframe}
          onSyncAllMatrix={onSyncAllMatrix}
        />
        </>
      )}
    </div>
  );
}

const DEFAULT_CHART_SETTINGS: LiveChartSettings = {
  visualStyle: 'classic',
  labelScale: 'S',
  showVolume: true,
  showClosedVsFormingBadge: true,
  showUtcTimestamps: true,
  soundAlerts: false,
  browserAlerts: false,
};

const DEFAULT_OVERLAY_VISIBILITY: LiveOverlayVisibility = {
  step2CheckMode: true,
  showParent123: true,
  showLocalAE: true,
  showQmlBoxes: true,
  showBreakerBoxes: true,
  showHistoricalBoxes: true,
  showBos: true,
  showMss: true,
  showSweepsAndFailedMss: true,
  showMotherCandles: false,
  showCrossTfOverlays: true,
  crossTfSources: [...DEFAULT_CROSS_TF_OVERLAY_SOURCES],
  showSignals: true,
  showFibs: false,
};

const FALLBACK_CAPABILITIES: Record<LiveTimeframe, TimeframeCapability> =
  buildTimeframeCapabilities(new Set<LiveTimeframe>());
const EMPTY_CANDLES: LiveCandle[] = [];
const utcCutoff = (n: number | null | undefined) => n != null && Number.isFinite(n)
  ? new Date(n).toISOString().slice(0,16).replace('T',' ') + ' UTC' : 'Pending';

const EMPTY_SIGNALS: StudyTradeSignal[] = [];

// Update only the clock between feed messages, without recomputing the chart.
function CloseCountdown({ due }: { due: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.ceil((due - now) / 1000);
  if (seconds <= 0) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const label = hrs > 0 ? `${hrs}h ${String(mins).padStart(2, '0')}m`
    : `${mins}m ${String(seconds % 60).padStart(2, '0')}s`;
  return <span>Closes in {label}</span>;
}

function playSubtleChime(tone: 'bull' | 'bear' | 'neutral') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = tone === 'bull' ? 660 : tone === 'bear' ? 440 : 523;
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    setTimeout(() => void ctx.close().catch(() => {}), 260);
  } catch {
    // Audio playback blocked or unavailable
  }
}

function parseNewsTimestampsInput(input: string): number[] {
  if (!input.trim()) return [];
  return input
    .split(/[,\s]+/)
    .map((part) => Date.parse(part.trim()))
    .filter((ms) => Number.isFinite(ms));
}

export function LiveMarkingPanel({
  studyState,
  onJumpToRule,
  panel,
  markets,
  onDockChange,
}: LiveMarkingViewProps & {
  panel: ChartPanelBinding;
  markets: ChartMarkets;
  onDockChange?: (index: number, state: LiveMarkingDockState) => void;
}) {
  const {panelRef,maximized,setMaximized,fullscreen,toggleFullscreen}=useChartScreen(panel.selected,panel.popped);
  const [compact,setCompact]=useState<'full'|'slim'|'chart'>(()=>readPanelPreference(panel.index,'compact',panel.index === 0 ? 'full' : 'slim'));
  const [compactMenu,setCompactMenu]=useState(false);
  const [showTfStrip,setShowTfStrip]=useState(()=>readPanelPreference(panel.index,'strip',false));
  const [fitRequest,setFitRequest]=useState(0);
  const [toolsRequest,setToolsRequest]=useState(0);
  const hasStoredOverlays = (() => {
    try {
      return localStorage.getItem('ms-study.chart.v1.' + panel.index + '.overlays') !== null;
    } catch {
      return false;
    }
  })();
  const initialMode = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem('ms-study.chart.v1.' + panel.index + '.displayMode') || 'null');
      return resolveInitialDisplayMode(raw, hasStoredOverlays);
    } catch {
      return resolveInitialDisplayMode(null, hasStoredOverlays);
    }
  })();
  const hasStoredMode = (() => {
    try {
      return localStorage.getItem('ms-study.chart.v1.' + panel.index + '.displayMode') !== null;
    } catch {
      return false;
    }
  })();
  const isFreshUserPanel = !hasStoredOverlays && !hasStoredMode;
  const [displayMode, setDisplayMode] = useState<LiveDisplayMode>(initialMode);
  const [appearance,setAppearance]=useState<ChartAppearance>(()=>{
    const isDarkTheme =
      typeof document === 'undefined' || document.documentElement.classList.contains('dark');
    const themeCanvas = isDarkTheme ? MIDNIGHT_NAVY_CANVAS : WARM_PEARL_CANVAS;
    if (isFreshUserPanel) {
      return { ...applyDisplayModeToAppearance('teacher-marking', DEFAULT_APPEARANCE), ...themeCanvas };
    }
    const saved = readPanelPreference<ChartAppearance>(panel.index,'appearance',{ ...DEFAULT_APPEARANCE, fibPreferenceVersion: 0, ...themeCanvas });
    return { ...saved, fibPreferenceVersion: 1, fibSelection: saved.fibSelection ?? 'auto',
      fibKinds: saved.fibPreferenceVersion === 0 && saved.fibKinds?.length === 3 && !saved.fibKinds.includes('FIB-P3')
        ? [...FIB_KINDS] : saved.fibKinds };
  });
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncCanvasTheme = () => {
      const isDarkTheme = document.documentElement.classList.contains('dark');
      const target = isDarkTheme ? MIDNIGHT_NAVY_CANVAS : WARM_PEARL_CANVAS;
      setAppearance((prev) => {
        const bgLower = prev.background.toLowerCase();
        const isBuiltIn =
          bgLower === MIDNIGHT_NAVY_CANVAS.background ||
          bgLower === WARM_PEARL_CANVAS.background;
        if (!isBuiltIn || bgLower === target.background) return prev;
        return { ...prev, ...target };
      });
    };
    syncCanvasTheme();
    const observer = new MutationObserver(syncCanvasTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  const {coin:selectedCoin,timeframe:selectedTimeframe,setCoin:setSelectedCoin,setTimeframe:setSelectedTimeframe}=panel;
  const {assets,watchlist,allMids,builderDexNames,discovering,discoveryError,runDiscovery,capabilitiesByCoin}=markets;
  const probingCoin=!capabilitiesByCoin[selectedCoin] && assets.length ? selectedCoin : null;

  // Candle storage keyed by `${coin}::${tf}` so switching/cross-TF stays cached in memory too
  const [candlesBySeriesKey, setCandlesBySeriesKey] = useState<
    Record<string, LiveCandle[]>
  >({});
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(true);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [cachedLoadedCount, setCachedLoadedCount] = useState(0);
  const [syncingMatrix, setSyncingMatrix] = useState(false);

  const [wsStatus, setWsStatus] = useState<FeedConnectionStatus>('idle');
  const [wsNote, setWsNote] = useState<string | null>(null);

  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'layers' | 'study' | 'chart'>('none');

  const [chartSettings, setChartSettings] = useState<LiveChartSettings>(()=>readPanelPreference(panel.index,'chart',DEFAULT_CHART_SETTINGS));
  const [studySettings, setStudySettings] = useState<LiveStudySettings>(() =>
    readPanelPreference(panel.index,'rules',DEFAULT_LIVE_STUDY_SETTINGS));
  const [overlays, setOverlays] = useState<LiveOverlayVisibility>(()=>{
    if (isFreshUserPanel) {
      return applyDisplayModeToOverlays('teacher-marking', getCoreStructureOverlays(DEFAULT_CROSS_TF_OVERLAY_SOURCES));
    }
    return readPanelPreference(panel.index,'overlays',DEFAULT_OVERLAY_VISIBILITY);
  });
  const [showProjection, setShowProjection] = useState<boolean>(() =>
    readPanelPreference(panel.index, 'projection', false),
  );
  const [newsWindowsInput, setNewsWindowsInput] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Stage 7: Replay & Inspector state
  const replayActive = panel.replay.active;
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayNextOpenPreview, setReplayNextOpenPreview] = useState(false);
  const replayCutoffMs = panel.replay.cutoff;
  const [preferH1Parent, setFollowH1Parent] = useState(false);
  const h1Eligible = canFollowH1(selectedTimeframe);
  const followH1Parent = h1Eligible && preferH1Parent;
  const setReplayCutoffMs = (cutoff:number) => panel.setReplay({cutoff});
  useEffect(()=>{
    savePanelPreference(panel.index,'displayMode',displayMode);
    savePanelPreference(panel.index,'appearance',appearance);
    savePanelPreference(panel.index,'chart',chartSettings);
    savePanelPreference(panel.index,'overlays',overlays);
    savePanelPreference(panel.index,'rules',studySettings);
    savePanelPreference(panel.index,'projection',showProjection);
    savePanelPreference(panel.index,'compact',compact);
    savePanelPreference(panel.index,'strip',showTfStrip);
  },[displayMode,appearance,chartSettings,overlays,studySettings,showProjection,compact,showTfStrip,panel.index]);

  const selectDisplayMode = useCallback((mode: LiveDisplayMode) => {
    setDisplayMode(mode);
    setOverlays((prev) => applyDisplayModeToOverlays(mode, prev));
    setAppearance((prev) => applyDisplayModeToAppearance(mode, prev));
  }, []);

  const applyPreset=(preset:Preset)=>{
    if (preset === 'Parent only') {
      setOverlays((prev) => ({
        ...DEFAULT_OVERLAY_VISIBILITY,
        step2CheckMode: true,
        crossTfSources: prev.crossTfSources,
        showLocalAE: false,
        showHistoricalBoxes: false,
        showSignals: false,
        showCrossTfOverlays: false,
        showFibs: false,
      }));
      setAppearance((prev) => ({
        ...prev,
        layers: Object.fromEntries(
          chartLayers.map((k) => [k, { ...prev.layers[k], visible: DEFAULT_APPEARANCE.layers[k].visible }]),
        ) as ChartAppearance['layers'],
      }));
      return;
    }
    const modeMap: Record<Exclude<Preset, 'Parent only'>, LiveDisplayMode> = {
      'Clean chart': 'clean-chart',
      'Core structure': 'core-structure',
      'Teacher marking': 'teacher-marking',
      'Setup analysis': 'setup-analysis',
      'Full research': 'full-research',
    };
    selectDisplayMode(modeMap[preset]);
  };
  const [selectedMark, setSelectedMark] = useState<WhyMarkTarget | null>(null);

  // Stage 5: Non-blocking toast alerts for newly closed live events
  const [toasts, setToasts] = useState<LiveToastNotification[]>([]);
  const seenLiveAlertIdsRef = useRef<Set<string>>(new Set());
  const alertBaselineCoinTfRef = useRef<string>('');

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

  const activeAsset = useMemo(
    () => assets.find((a) => a.coin === selectedCoin) ?? null,
    [assets, selectedCoin],
  );

  const currentCapabilities =
    capabilitiesByCoin[selectedCoin] ?? FALLBACK_CAPABILITIES;
  const activeCapability = currentCapabilities[selectedTimeframe];
  const activeTimeBasis = getTimeBasisForCapability(activeCapability);
  const seriesKeyFor = useCallback(
    (coin: string, tf: LiveTimeframe, timeBasis: TimeBasis) => `${coin}::${tf}::${timeBasis}`,
    [],
  );
  const primarySeriesKey = seriesKeyFor(selectedCoin, selectedTimeframe, activeTimeBasis);
  const rawPrimaryCandles = candlesBySeriesKey[primarySeriesKey] ?? EMPTY_CANDLES;

  // Close search dropdown when clicking outside
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setAssetPickerOpen(false);
      }
    };
    const owner=panelRef.current?.ownerDocument ?? document;
    owner.addEventListener('mousedown',onDocClick);
    return ()=>owner.removeEventListener('mousedown',onDocClick);
  },[panel.popped]);

  const previousContext = activeContextRef.current;
  if (previousContext.coin !== selectedCoin || previousContext.tf !== selectedTimeframe ||
      previousContext.capability.mode !== activeCapability.mode ||
      previousContext.capability.sourceTimeframe !== activeCapability.sourceTimeframe) {
    rawSourceCandlesRef.current = [];
    activeContextRef.current = {coin:selectedCoin, tf:selectedTimeframe, capability:activeCapability};
  }

  // Clear mark selection, stale toasts & replay playback when changing coin/tf/pane
  useEffect(() => {
    setSelectedMark(null);
    setLoadingOlder(false);
    setReplayPlaying(false);
    setReplayNextOpenPreview(false);
    setToasts([]);
    alertBaselineCoinTfRef.current = '';
    seenLiveAlertIdsRef.current = new Set();
  }, [selectedCoin, selectedTimeframe, panel.index]);
  useEffect(() => {
    if (!replayActive) setReplayNextOpenPreview(false);
  }, [replayActive]);
  useEffect(()=>{ if(!replayActive || (panel.linkedReplay && !panel.selected)) setReplayPlaying(false); },[replayActive,panel.linkedReplay,panel.selected]);

  // All snapshot, cache and stream writes go through the same latest version,
  // including when several complete before React has rendered the next frame.
  const latestSeriesRef = useRef(candlesBySeriesKey);
  const updateSeriesCandles = useCallback(
    (coin: string, tf: LiveTimeframe, timeBasis: TimeBasis,
      updater: (prev: LiveCandle[]) => LiveCandle[], persist = false) => {
      const key = `${coin}::${tf}::${timeBasis}`;
      const current = latestSeriesRef.current;
      const next = updater(current[key] ?? []);
      latestSeriesRef.current = { ...current, [key]: next };
      setCandlesBySeriesKey(latestSeriesRef.current);
      if (persist) void saveCachedCandlesToIndexedDb(coin, tf, next, timeBasis);
    },
    [],
  );

  const mergeHistoryPage = useCallback((
    coin: string, tf: LiveTimeframe, cap: TimeframeCapability,
    page: Awaited<ReturnType<typeof fetchCandleHistoryRange>>,
    persist = true,
  ) => {
    const now = Date.now();
    const ctx = activeContextRef.current;
    let rows = page.candles;
    if (cap.mode === 'aggregated' && cap.sourceTimeframe && ctx.coin === coin && ctx.tf === tf &&
        ctx.capability.sourceTimeframe === cap.sourceTimeframe) {
      const raw = mergeCandlesByOpenTime(rawSourceCandlesRef.current, page.rawSourceCandles, now);
      rawSourceCandlesRef.current = raw;
      rows = aggregateCandlesUtc(raw, tf, cap.sourceTimeframe, now);
    }
    updateSeriesCandles(coin, tf, page.timeBasis,
      previous => mergeCandlesByOpenTime(previous, rows, now), persist);
  }, [updateSeriesCandles]);

  // Lazy-load ONLY the currently visible (selectedCoin, selectedTimeframe) from IndexedDB + Hyperliquid snapshot
  useEffect(() => {
    if (!selectedCoin || !capabilitiesByCoin[selectedCoin]) return;
    const cap = capabilitiesByCoin[selectedCoin][selectedTimeframe];
    if (!cap) return;
    const timeBasis = getTimeBasisForCapability(cap);

    const controller = new AbortController();
    let disposed = false;

    setSeriesError(null);
    setHasMoreHistory(cap.mode !== 'unavailable');
    setCachedLoadedCount(0);

    if (cap.mode === 'unavailable' || !cap.sourceTimeframe) {
      updateSeriesCandles(selectedCoin, selectedTimeframe, timeBasis, () => []);
      rawSourceCandlesRef.current = [];
      setLoadingSeries(false);
      return;
    }

    const loadSeries = async () => {
      setLoadingSeries(true);

      const cached = await loadCachedCandlesFromIndexedDb(
        selectedCoin,
        selectedTimeframe,
        timeBasis,
      );
      if (disposed || controller.signal.aborted) return;

      if (cached && cached.candles.length > 0 && cached.timeBasis === timeBasis) {
        const baseCandles = cached.candles.filter(c =>
          cap.mode !== 'aggregated' || c.aggregatedFrom === cap.sourceTimeframe);
        updateSeriesCandles(selectedCoin, selectedTimeframe, timeBasis,
          previous => mergeCandlesByOpenTime(baseCandles, previous, Date.now()));
        setCachedLoadedCount(baseCandles.length);
      }

      try {
        const res = await fetchCandleHistoryRange(
          {
            coin: selectedCoin,
            targetTimeframe: selectedTimeframe,
            capability: cap,
            endTimeMs: Date.now(),
            targetBars: initialStudyBars(selectedTimeframe, Date.now(), primarySeriesKey),
          },
          postHyperliquidInfo,
          Date.now(),
          controller.signal,
        );
        if (disposed || controller.signal.aborted) return;

        if (!res.candles.length) throw new Error('No matching candles returned for this market and interval.');
        mergeHistoryPage(selectedCoin, selectedTimeframe, cap, res);
        setHasMoreHistory(res.hasMoreHistory);
        setLoadingSeries(false);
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
  }, [capabilitiesByCoin, reloadNonce, selectedCoin, selectedTimeframe, primarySeriesKey, updateSeriesCandles, mergeHistoryPage]);

  const [matrixSyncError, setMatrixSyncError] = useState<string | null>(null);
  const syncController = useRef<AbortController | null>(null);
  useEffect(() => {
    setMatrixSyncError(null);
    setSyncingMatrix(false);
    return () => {
      syncController.current?.abort();
      syncController.current = null;
    };
  }, [selectedCoin]);
  // Background fetch for enabled Cross-TF overlay sources & Model 6 HTF (`1h`, `4h`, etc.)
  const fetchAuxiliaryTf = useCallback(
    async (coin: string, tf: LiveTimeframe, signal?: AbortSignal,
      mode: 'initial' | 'poll' | 'manual' = 'initial') => {
      const cap = capabilitiesByCoin[coin]?.[tf];
      if (!cap || cap.mode === 'unavailable' || !cap.sourceTimeframe) return false;
      const timeBasis = getTimeBasisForCapability(cap);
      const key = `${coin}::${tf}::${timeBasis}`;
      if (mode === 'initial' && hasCurrentAuxiliaryHistory(latestSeriesRef.current[key] ?? [], key, tf, Date.now(), cap)) return true;

      const cached = mode === 'initial' ? await loadCachedCandlesFromIndexedDb(coin, tf, timeBasis) : null;
      if (signal?.aborted) return false;
      if (cached && cached.candles.length > 0 && cached.timeBasis === timeBasis) {
        const base = cached.candles.filter(c =>
          cap.mode !== 'aggregated' || c.aggregatedFrom === cap.sourceTimeframe);
        updateSeriesCandles(coin, tf, timeBasis, prev => mergeCandlesByOpenTime(base, prev, Date.now()));
      }

      try {
        const res = await fetchCandleHistoryRange(
          {
            coin,
            targetTimeframe: tf,
            capability: cap,
            endTimeMs: Date.now(),
            targetBars: mode === 'poll' ? 4 : initialStudyBars(tf, Date.now(), key),
          },
          postHyperliquidInfo,
          Date.now(),
          signal,
        );
        if (signal?.aborted || !res.candles.length) return false;
        mergeHistoryPage(coin, tf, cap, res, mode !== 'poll');
        return true;
      } catch {
        return false;
      }
    },
    [capabilitiesByCoin, updateSeriesCandles, mergeHistoryPage],
  );

  useEffect(() => {
    if (overlays.step2CheckMode || !selectedCoin || !capabilitiesByCoin[selectedCoin]) return;
    const controller = new AbortController();
    const neededTfs = new Set<LiveTimeframe>([
      '1h',
      '4h',
      '1d',
      '1w',
      '5m',
      '15m',
      ...(overlays.showCrossTfOverlays ? overlays.crossTfSources : []),
    ]);

    for (const tf of neededTfs) {
      if (tf === selectedTimeframe) continue;
      void fetchAuxiliaryTf(selectedCoin, tf, controller.signal);
    }

    let refreshing = false;
    const timer = replayActive ? undefined : window.setInterval(async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        await Promise.all([...neededTfs].filter(tf => tf !== selectedTimeframe)
          .map(tf => fetchAuxiliaryTf(selectedCoin, tf, controller.signal, 'poll')));
      } finally {
        refreshing = false;
      }
    }, 30_000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [
    replayActive,
    capabilitiesByCoin,
    fetchAuxiliaryTf,
    overlays.crossTfSources,
    overlays.showCrossTfOverlays,
    overlays.step2CheckMode,
    selectedCoin,
    selectedTimeframe,
  ]);

  const handleSyncAllMatrix = useCallback(async () => {
    if (!selectedCoin || !capabilitiesByCoin[selectedCoin] || syncController.current) return;
    const controller = new AbortController();
    syncController.current = controller;
    setSyncingMatrix(true);
    setMatrixSyncError(null);
    const failed: LiveTimeframe[] = [];
    try {
      for (const tf of LIVE_TIMEFRAMES) {
        if (controller.signal.aborted) return;
        const ok = await fetchAuxiliaryTf(selectedCoin, tf, controller.signal, 'manual');
        if (!ok) failed.push(tf);
      }
      if (!controller.signal.aborted && failed.length) {
        setMatrixSyncError(`${selectedCoin} could not refresh ${failed.join(', ')}. These rows may be stale or unavailable.`);
      }
    } finally {
      if (syncController.current === controller) {
        syncController.current = null;
        setSyncingMatrix(false);
      }
    }
  }, [capabilitiesByCoin, fetchAuxiliaryTf, selectedCoin]);

  // Persistent WebSocket manager for active coin + sourceTimeframe
  useEffect(() => {
    const refillController = new AbortController();
    const refills = new WeakSet<object>();
    const client = new HyperliquidWsClient({
      onStatusChange: (st) => {
        setWsStatus(st);
        if (st === 'live') setWsNote(null);
      },
      onError: (msg) => {
        setWsNote(msg);
      },
      onCandle: (incoming, coin, interval) => {
        const ctx = activeContextRef.current;
        if (coin !== ctx.coin || interval !== ctx.capability.sourceTimeframe) return;
        if (!ctx.capability || ctx.capability.mode === 'unavailable') return;
        const nowMs = Date.now();
        const timeBasis = getTimeBasisForCapability(ctx.capability);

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
          updateSeriesCandles(ctx.coin, ctx.tf, timeBasis,
            prev => mergeCandlesByOpenTime(prev, reAgg, nowMs), incoming.isClosed);
        } else {
          updateSeriesCandles(ctx.coin, ctx.tf, timeBasis,
            prev => mergeCandlesByOpenTime(prev, [incoming], nowMs), incoming.isClosed);
        }
      },
      onCandleHistoryRefill: (coin, sourceTf, reason) => {
        const ctx = activeContextRef.current;
        if (ctx.coin !== coin || ctx.capability.mode === 'unavailable' ||
            ctx.capability.sourceTimeframe !== sourceTf || refills.has(ctx)) return;
        refills.add(ctx);
        void fetchCandleHistoryRange(
          {
            coin: ctx.coin,
            targetTimeframe: ctx.tf,
            capability: ctx.capability,
            endTimeMs: Date.now(),
            targetBars: reason === 'rollover' ? 4 : 60,
          },
          postHyperliquidInfo,
          Date.now(),
          refillController.signal,
        )
          .then((res) => {
            if (refillController.signal.aborted || activeContextRef.current !== ctx) return;
            if (!res.candles.length) return;
            mergeHistoryPage(ctx.coin, ctx.tf, ctx.capability, res);
          })
          .catch(() => {
            // Leave the close unconfirmed when the refill fails.
          })
          .finally(() => refills.delete(ctx));
      },
    });
    wsClientRef.current = client;
    return () => {
      refillController.abort();
      client.dispose();
      wsClientRef.current = null;
    };
  }, [updateSeriesCandles, mergeHistoryPage]);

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
    if (loadingOlder || !hasMoreHistory || rawPrimaryCandles.length === 0) return;
    if (activeCapability.mode === 'unavailable' || !activeCapability.sourceTimeframe) {
      return;
    }
    const requestContext = activeContextRef.current;
    setLoadingOlder(true);
    try {
      const first = rawPrimaryCandles[0];
      // Re-read a partial leading aggregate, including its whole source window.
      const endMs = activeCapability.mode === 'aggregated' && first.isPartial
        ? Math.min(Date.now(), first.closeTime) : first.openTime - 1;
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

      if (activeContextRef.current !== requestContext) return;
      mergeHistoryPage(selectedCoin, selectedTimeframe, activeCapability, res);
      setHasMoreHistory(res.hasMoreHistory && res.candles.some(c => c.openTime < first.openTime));
    } catch {
      // Allow retry
    } finally {
      if (activeContextRef.current === requestContext) setLoadingOlder(false);
    }
  }, [
    activeCapability,
    hasMoreHistory,
    loadingOlder,
    rawPrimaryCandles,
    selectedCoin,
    selectedTimeframe,
    mergeHistoryPage,
  ]);

  // Replay cutoff timeline derived from closed primary bars
  const closedPrimaryCandles = useMemo(
    () => rawPrimaryCandles.filter(isCompleteStudyEvidenceBar),
    [rawPrimaryCandles],
  );
  const timeline = useMemo(() => replayTimeline(closedPrimaryCandles, replayCutoffMs, selectedTimeframe),
    [closedPrimaryCandles, replayCutoffMs, selectedTimeframe]);
  const replayWindow = replayHistoryWindow(closedPrimaryCandles, timeline, replayCutoffMs, selectedTimeframe,
    Date.now(), activeCapability.sourceTimeframe ?? selectedTimeframe, primarySeriesKey);
  const requestThrough = replayActive && capabilitiesByCoin[selectedCoin] &&
    activeCapability.mode !== 'unavailable' && activeCapability.sourceTimeframe ? replayWindow.requestThrough : null;
  const [replayLoad, setReplayLoad] = useState<'pending' | 'done' | 'failed'>('done');
  useEffect(() => {
    if (requestThrough == null) { setReplayLoad('done'); return; }
    const ctx = activeContextRef.current;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && activeContextRef.current === ctx;
    const now = Date.now();
    setReplayLoad('pending');
    void fetchCandleHistoryRange({
      coin: ctx.coin, targetTimeframe: ctx.tf, capability: ctx.capability,
      endTimeMs: Math.min(now, requestThrough), targetBars: replayWindow.targetBars,
    }, postHyperliquidInfo, now, controller.signal).then(page => {
      if (!current()) return;
      // Future closes belong to the transport buffer only. Evidence stays sliced at the shared pin.
      if (page.candles.length) mergeHistoryPage(ctx.coin, ctx.tf, ctx.capability, page, false);
      setReplayLoad('done');
    }).catch(() => { if (current()) setReplayLoad('failed'); });
    return () => controller.abort();
  }, [requestThrough, replayWindow.targetBars, selectedCoin, selectedTimeframe, activeCapability.mode,
    activeCapability.sourceTimeframe, reloadNonce, mergeHistoryPage]);

  const replayNotice = replayWindow.status === 'forming' ? 'Next candle still forming.' :
    replayWindow.status === 'ready' ? '' :
    replayLoad === 'pending' ? 'Loading history around the pin…' :
    replayLoad === 'failed' ? 'Replay history request failed. Time held at the pin.' :
    replayWindow.status === 'missing' ? 'Missing history at the pin. Time held.' :
    'Missing consecutive close. Forward replay paused.';

  const toggleReplayMode = () => {
    setReplayPlaying(false);
    setReplayNextOpenPreview(false);
    setToasts([]);
    alertBaselineCoinTfRef.current = '';
    if(replayActive) { panel.setReplay({active:false}); return; }
    const idx=Math.min(closedPrimaryCandles.length-1,Math.max(30,Math.floor(closedPrimaryCandles.length*0.65)));
    const target=closedPrimaryCandles[idx];
    if(target) panel.setReplay({active:true,cutoff:target.closeTime});
  };

  const stepReplayBars = useCallback(
    (delta: number) => {
      const nextIdx = timeline.step(delta);
      if (!replayActive || nextIdx < 0) {
        setReplayPlaying(false);
        return;
      }
      setToasts([]);
      setReplayCutoffMs(closedPrimaryCandles[nextIdx].closeTime);
      if (nextIdx === timeline.end) setReplayPlaying(false);
    },
    [closedPrimaryCandles, timeline, replayActive, panel.setReplay],
  );

  // Live quotes and linked cursor moves can arrive faster than the playback
  // interval. Keep the clock running while reading the latest step callback.
  const replayStepRef = useRef(stepReplayBars);
  useEffect(() => { replayStepRef.current = stepReplayBars; }, [stepReplayBars]);
  useEffect(() => {
    if (!replayActive || !replayPlaying) return;
    const timer = window.setInterval(() => {
      replayStepRef.current(1);
    }, 850);
    return () => window.clearInterval(timer);
  }, [replayActive, replayPlaying]);

  // Effective candles (sliced without lookahead when Replay Mode is active!)
  const displayCandlesByTf = useMemo(() => {
    const map: Partial<Record<LiveTimeframe, LiveCandle[]>> = {};
    for (const tf of LIVE_TIMEFRAMES) {
      const cap = currentCapabilities[tf];
      const basis = getTimeBasisForCapability(cap);
      const key = `${selectedCoin}::${tf}::${basis}`;
      const raw = candlesBySeriesKey[key];
      if (!raw || raw.length === 0) continue;
      map[tf] = replayActive
        ? replayEvidenceBars(raw, replayCutoffMs, tf)
        : raw;
    }
    return map;
  }, [candlesBySeriesKey, currentCapabilities, replayActive, replayCutoffMs, selectedCoin]);

  const displaySeries = displayCandlesByTf[selectedTimeframe] ?? EMPTY_CANDLES;
  const displayCandles = useMemo(() => displaySeries.filter(c => c.isClosed && !c.isPartial), [displaySeries]);
  const effectiveCandlesByTf = useMemo(() => {
    const map: Partial<Record<LiveTimeframe, LiveCandle[]>> = {};
    for (const tf of LIVE_TIMEFRAMES) {
      const displayed = displayCandlesByTf[tf];
      if (displayed) map[tf] = studyWindow(displayed, tf,
        seriesKeyFor(selectedCoin, tf, getTimeBasisForCapability(currentCapabilities[tf])));
    }
    return map;
  }, [displayCandlesByTf, seriesKeyFor, selectedCoin, currentCapabilities]);
  const primaryEvidenceSeries = effectiveCandlesByTf[selectedTimeframe] ?? EMPTY_CANDLES;
  const rawPrimarySeries = useMemo(() => replayActive
    ? replayEntrySeries(rawPrimaryCandles, primaryEvidenceSeries, replayCutoffMs, replayNextOpenPreview)
    : primaryEvidenceSeries, [rawPrimaryCandles, primaryEvidenceSeries, replayActive, replayCutoffMs, replayNextOpenPreview]);
  const effectivePrimaryCandles = useMemo(
    () => primaryEvidenceSeries.filter(isCompleteStudyEvidenceBar),
    [primaryEvidenceSeries],
  );

  const continuityByTf = useMemo(() => {
    const out: Partial<Record<LiveTimeframe, SeriesContinuityReport>> = {};
    for (const tf of LIVE_TIMEFRAMES) {
      const series = effectiveCandlesByTf[tf];
      if (!series || series.length === 0) continue;
      const basis = getTimeBasisForCapability(currentCapabilities[tf]);
      out[tf] = detectSeriesDiscontinuities(series, tf, basis, 'hyperliquid', selectedCoin);
    }
    return out;
  }, [currentCapabilities, effectiveCandlesByTf, selectedCoin]);

  // A clock boundary is a reason to request evidence, never to declare a close.
  const tail = rawPrimaryCandles.at(-1);
  const due = replayActive ? undefined : expectedStudyClose(selectedTimeframe, activeTimeBasis, effectivePrimaryCandles, tail);
  const overdue = due != null && Date.now() >= due;
  const missingClose = overdue ? `Waiting for the ${selectedTimeframe} close at ${utcCutoff(due)}` : undefined;
  const setupPaused = overdue || (!replayActive && (loadingSeries || !!seriesError));
  const [, refreshClock] = useState(0);
  useEffect(() => {
    if (due == null || overdue) return;
    return scheduleCloseRefill(due - 1, () => refreshClock(n => n + 1));
  }, [due, overdue]);
  useEffect(() => {
    const source = activeCapability.sourceTimeframe;
    if (!overdue || !source || wsStatus !== 'live' || loadingSeries || tail?.hasConflict) return;
    const request = () => wsClientRef.current?.requestCloseRefill(selectedCoin, source);
    request();
    const timer = window.setInterval(request, 15000);
    return () => window.clearInterval(timer);
  }, [overdue, due, activeCapability.sourceTimeframe, selectedCoin, selectedTimeframe, wsStatus, loadingSeries, tail?.hasConflict]);

  // Run Structure Engine cleanly across loaded TFs with shared metadata context
  const structuresByTf = useMemo(() => {
    const out: Partial<Record<LiveTimeframe, TimeframeStructureResult>> = {};
    for (const tf of LIVE_TIMEFRAMES) {
      const series = effectiveCandlesByTf[tf];
      if (!series || series.length === 0) continue;
      const timeBasis = getTimeBasisForCapability(currentCapabilities[tf]);
      out[tf] = evaluateDeskStructure(
        series,
        tf,
        studySettings,
        studyState.rules,
        {
          feed: 'hyperliquid',
          instrument: selectedCoin,
          timeBasis,
        },
      );
    }
    return out;
  }, [currentCapabilities, effectiveCandlesByTf, selectedCoin, studySettings, studyState.rules]);
  useEffect(() => {
    if (replayActive) return;
    for (const tf of LIVE_TIMEFRAMES) {
      const result = structuresByTf[tf];
      if (result) rememberStudyOrigin(
        seriesKeyFor(selectedCoin, tf, getTimeBasisForCapability(currentCapabilities[tf])),
        result, currentCapabilities[tf]?.sourceTimeframe ?? tf,
      );
    }
  }, [structuresByTf, replayActive, selectedCoin, currentCapabilities, seriesKeyFor]);

  const primaryStructure = structuresByTf[selectedTimeframe] ?? null;
  const previousStudy = useRef<{key:string, bars:LiveCandle[], result:TimeframeStructureResult, settings:typeof studySettings} | null>(null);
  const [revisions, setRevisions] = useState<ReturnType<typeof auditRecord>[]>([]);
  const [revisionNote, setRevisionNote] = useState('');
  useEffect(() => {
    const key = [selectedCoin, selectedTimeframe, activeTimeBasis, replayActive].join('/');
    const previous = previousStudy.current;
    const history = primaryStructure?.history;
    const prior = previous?.result.history;
    if (!history || !previous || !prior || key !== previous.key || history.through < prior.through) {
      // Rewind also clears future revisions, even if the user reopens the audit.
      if (previous) setRevisions([]);
      setRevisionNote('');
    } else if (history.edition !== prior.edition || history.limited !== prior.limited) {
      const revised = historyRevision(previous.bars, primaryEvidenceSeries);
      const reason = revised != null ? 'Revised candle · ' + utcCutoff(revised)
        : history.settings !== prior.settings ? 'Study rules changed'
        : prior.limited !== history.limited ? (history.limited ? 'Calculation history incomplete' : 'Calculation history restored')
        : history.start !== prior.start ? 'Calculation start changed · ' + utcCutoff(history.start)
        : history.through === prior.through ? 'Candle history revised' : '';
      if (reason) {
        setRevisionNote(reason);
        const snapshot = auditRecord(previous.result, previous.settings);
        setRevisions(older => [...older.slice(-7),snapshot]);
      }
    }
    previousStudy.current = history && primaryStructure ? {key, bars:primaryEvidenceSeries, result:primaryStructure, settings:studySettings} : null;
  }, [primaryEvidenceSeries, primaryStructure, selectedCoin, selectedTimeframe, activeTimeBasis, replayActive, studySettings]);

  const newsWindowsUtc = useMemo(
    () => parseNewsTimestampsInput(newsWindowsInput),
    [newsWindowsInput],
  );

  const signalsByTf = useMemo(() => {
    const out: Partial<Record<LiveTimeframe, StudyTradeSignal[]>> = {};
    for (const tf of LIVE_TIMEFRAMES) {
      const series = effectiveCandlesByTf[tf];
      if (!series || !structuresByTf[tf]) continue;
      // Only confirmed bars form structure. Conflicting observations still block a plan.
      const basis = getTimeBasisForCapability(currentCapabilities[tf]);
      const raw = candlesBySeriesKey[[selectedCoin, tf, basis].join('::')] ?? EMPTY_CANDLES;
      out[tf] = evaluateSbtStudySignals({
        primaryTf: tf,
        instrument: selectedCoin,
        candles: replayActive ? replayEntrySeries(raw, series, replayCutoffMs, false) : series,
        structuresByTf,
        settings: studySettings,
        newsWindowsUtc,
      });
    }
    return out;
  }, [effectiveCandlesByTf, newsWindowsUtc, structuresByTf, studySettings, selectedCoin,
    currentCapabilities, candlesBySeriesKey, replayActive, replayCutoffMs]);

  const primarySignals = useMemo(() => replayActive && rawPrimarySeries !== primaryEvidenceSeries
    ? evaluateSbtStudySignals({primaryTf:selectedTimeframe, instrument:selectedCoin, candles:rawPrimarySeries,
        structuresByTf, settings:studySettings, newsWindowsUtc})
    : signalsByTf[selectedTimeframe] ?? EMPTY_SIGNALS,
    [replayActive, rawPrimarySeries, primaryEvidenceSeries, selectedTimeframe, selectedCoin,
      structuresByTf, studySettings, newsWindowsUtc, signalsByTf]);

  const lastEffectiveCandle = effectivePrimaryCandles.at(-1);
  const viewLastClosedBoundary = lastEffectiveCandle ? getCloseBoundaryTimeMs(lastEffectiveCandle.closeTime) : undefined;
  const previewOrFormingBar = rawPrimarySeries.at(-1);
  const hasContiguousOpenBar = Boolean(
    previewOrFormingBar && !previewOrFormingBar.isClosed && !previewOrFormingBar.hasGap,
  );
  // Candle closeTime is inclusive, but confirmations are timestamped on the next millisecond.
  // Never substitute the receiving view's earlier last close for the shared replay instant.
  const effectiveCutoff = replayActive ? getCloseBoundaryTimeMs(replayCutoffMs) : previewOrFormingBar?.hasConflict
    ? getCloseBoundaryTimeMs(previewOrFormingBar.closeTime) : lastEffectiveCandle
    ? hasContiguousOpenBar
      ? previewOrFormingBar!.openTime
      : getCloseBoundaryTimeMs(lastEffectiveCandle.closeTime)
    : 0;
  const teachingReturns = !overlays.step2CheckMode && (displayMode === 'setup-analysis' ||
    (appearance.layers.doubleReturn.visible && appearance.layers.doubleReturn.sources.includes(selectedTimeframe)))
    ? returnView(primaryStructure,effectiveCutoff,overlays.showHistoricalBoxes).reverse() : [];
  const signalsHiddenBySettings =
    overlays.step2CheckMode ||
    !overlays.showSignals ||
    !appearance.layers.signals.visible ||
    !appearance.layers.signals.sources.includes(selectedTimeframe) ||
    !(['entry', 'sl', 'tp1', 'tp2'] as const).some(
      (k) => appearance.layers[k].visible && appearance.layers[k].sources.includes(selectedTimeframe),
    );
  const chartStudySignals = useMemo(() => {
    const ids = new Set(manualStudyCandidates(primarySignals, rawPrimarySeries, selectedTimeframe, effectiveCutoff)
      .map(candidate => candidate.signal.id));
    return primarySignals.filter(signal => ids.has(signal.id));
  }, [primarySignals, rawPrimarySeries, selectedTimeframe, effectiveCutoff]);
  const freshPlan = useMemo(
    () => setupPaused ? undefined :
      selectFreshStudyPlan(
        chartStudySignals,
        rawPrimarySeries,
        effectiveCutoff,
        parentRegimeStart(primaryStructure, effectiveCutoff),
        primaryStructure?.parentDirection,
      ),
    [
      setupPaused,
      effectiveCutoff,
      chartStudySignals,
      primaryStructure,
      rawPrimarySeries,
    ],
  );

  const [chartViewport, setChartViewport] = useState<{
    series: string;
    viewport: OverlayViewport | null;
  } | null>(null);
  const viewportSeries = [selectedCoin, selectedTimeframe, activeTimeBasis].join(':');
  const [manualChoice, setManualChoice] = useState<{scope:string;id:string} | null>(null);
  const [manualDetails,setManualDetails] = useState(false);
  const allCandidates = useMemo(() =>
    manualStudyCandidates(primarySignals, rawPrimarySeries, selectedTimeframe, effectiveCutoff, true),
    [primarySignals, rawPrimarySeries, selectedTimeframe, effectiveCutoff]);
  const manualCandidates = overlays.showSignals && !overlays.step2CheckMode
    ? allCandidates.filter(c => passesManualStudyFloor(c.signal)) : [];
  const explicitReview = manualChoice?.scope === viewportSeries
    ? manualCandidates.find(candidate => candidate.signal.id === manualChoice.id) : undefined;
  const manualReview = explicitReview ?? manualCandidates.find(c => c.signal.id === freshPlan?.id);
  const reviewingOtherPlan = manualReview != null && manualReview.signal.id !== freshPlan?.id;
  const recentHistory = manualCandidates.find(candidate => !candidate.isCurrent);
  const reviewLatestHistory = () => {
    if (!recentHistory) return;
    setSelectedMark(null);
    setManualChoice({scope:viewportSeries,id:recentHistory.signal.id});
  };
  const lastConfirmedMss = primaryStructure?.events.filter(event =>
    event.kind === 'MSS' && event.scope === 'parent' &&
    (event.confirmationTime ?? event.time) <= effectiveCutoff).at(-1);
  const setupExplanation = useMemo(() => !manualReview && overlays.showSignals && !overlays.step2CheckMode &&
    !missingClose && !seriesError && !loadingSeries ? explainEmptySetup(primaryStructure, allCandidates, lastEffectiveCandle,
      effectiveCutoff, studySettings.boxInvalidation) : null,
    [manualReview, overlays.showSignals, overlays.step2CheckMode, seriesError, primaryStructure, allCandidates,
      lastEffectiveCandle, effectiveCutoff, loadingSeries, missingClose, studySettings.boxInvalidation]);
  const studyStatus = useMemo(() => manualStudyEvidenceStatus({
    loading:loadingSeries, dataAvailable:rawPrimaryCandles.length > 0, dataError:seriesError ?? missingClose,
    replay:replayActive, closed:effectivePrimaryCandles, continuity:continuityByTf[selectedTimeframe],
    structure:primaryStructure,
    candidates: allCandidates.filter(c => !c.isCurrent || c.signal.id === freshPlan?.id || !passesManualStudyFloor(c.signal)),
  }),[loadingSeries,rawPrimaryCandles,seriesError,replayActive,effectivePrimaryCandles,continuityByTf,selectedTimeframe,
    primaryStructure,allCandidates,freshPlan,missingClose]);
  const manualDirection = manualReview ? (manualReview.signal.direction === 'long' ? 'bullish' : 'bearish')
    : primaryStructure?.parentDirection;
  const linkedInput = useMemo<LinkedInput>(() => ({
    coin:selectedCoin, primary:selectedTimeframe, cutoff:effectiveCutoff, reload:reloadNonce,
    sources:manualDetails ? LIVE_TIMEFRAMES : [
      ...(followH1Parent ? ['1h' as const] : []),
      ...(overlays.showCrossTfOverlays ? overlays.crossTfSources : [])],
    capabilities:currentCapabilities, series:candlesBySeriesKey, windows:effectiveCandlesByTf,
    structures:structuresByTf, settings:studySettings, rules:studyState.rules,
  }), [selectedCoin, selectedTimeframe, effectiveCutoff, reloadNonce, manualDetails, followH1Parent, overlays.showCrossTfOverlays,
    overlays.crossTfSources, currentCapabilities, candlesBySeriesKey, effectiveCandlesByTf, structuresByTf, studySettings, studyState.rules]);
  // Following H1 or importing another timeframe requests that evidence even with the checklist collapsed.
  const loadLinked = linkedInput.sources.length > 0 && !!lastEffectiveCandle && !overlays.step2CheckMode &&
    !!capabilitiesByCoin[selectedCoin] && !(replayActive && replayPlaying);
  const { snapshots, verified:linkedStructures, windows:linkedCandlesByTf, requests:linkedRequests, failures:linkedFailures } =
    useLinkedStudyHistory(linkedInput, loadLinked);
  const manualLinks = useMemo(() => manualDetails || followH1Parent ? manualStudyStructureLinks(selectedTimeframe,
    snapshots,currentCapabilities,effectiveCutoff,manualDirection) : [],
    [manualDetails,followH1Parent,selectedTimeframe,snapshots,currentCapabilities,effectiveCutoff,manualDirection]);
  const linkedNote = (tf: LiveTimeframe) => linkedFailures[tf] ? ' · ' + linkedFailures[tf] :
    loadLinked && linkedRequests.some(request => request.params.targetTimeframe === tf) ? ' · Loading history' : '';
  const closedReplayReference = useMemo(() => {
    if (!replayActive || !manualDetails) return undefined;
    const series = replayEntrySeries(rawPrimaryCandles, primaryEvidenceSeries, replayCutoffMs, false);
    const candidates = manualStudyCandidates(signalsByTf[selectedTimeframe] ?? EMPTY_SIGNALS,
      series, selectedTimeframe, effectiveCutoff);
    const plan = selectFreshStudyPlan(candidates.map(c => c.signal), series, effectiveCutoff,
      parentRegimeStart(primaryStructure, effectiveCutoff), primaryStructure?.parentDirection);
    return candidates.find(c => c.signal.id === plan?.id);
  }, [replayActive,manualDetails,signalsByTf,selectedTimeframe,primaryEvidenceSeries,effectiveCutoff,
    rawPrimaryCandles,replayCutoffMs,primaryStructure]);
  // The checklist only compares the same confirmed setup, never a different historical selection.
  const contextReference = replayActive ? closedReplayReference?.signal.id === manualReview?.signal.id
    ? closedReplayReference : undefined : reviewingOtherPlan ? undefined : manualReview;
  const manualConfirmation = manualDetails && contextReference?.isCurrent
    ? studyPlanContext(contextReference.signal,linkedStructures,{cutoff:effectiveCutoff,capabilities:currentCapabilities})
    : undefined;
  const m5Issue = manualConfirmation && linkedHistoryIssue('5m', snapshots['5m'], currentCapabilities['5m'], effectiveCutoff);
  const m5Confirmation = !m5Issue ? manualConfirmation?.confirmations.find(c => c.tf === '5m') : undefined;
  const pinnedParent = followH1Parent ? manualLinks.find(link => link.tf === '1h') : undefined;
  const h1 = pinnedParent ? linkedStructures['1h'] : undefined;
  const h1ParentAreas = h1 ? selectContextAreas({...h1, boxes:h1.boxes.filter(box => box.scope === 'parent')},
    linkedCandlesByTf['1h'] ?? [], effectiveCutoff) : [];
  const crossTfOverlays = useMemo(() => (overlays.showCrossTfOverlays
    ? importedStructureLabels(buildCrossTfOverlays(selectedTimeframe,linkedStructures,overlays.crossTfSources,overlays.showHistoricalBoxes), linkedStructures)
    : []),[overlays.showCrossTfOverlays,overlays.crossTfSources,overlays.showHistoricalBoxes,selectedTimeframe,linkedStructures]);
  const pinnedH1Overlays = h1 && pinnedParent
    ? importedStructureLabels(buildCrossTfOverlays(selectedTimeframe, {'1h':{...h1, points:pinnedParent.points, boxes:h1ParentAreas, events:[]}}, ['1h']), linkedStructures)
    : [];
  const chartImports = pinnedH1Overlays.length
    ? [...new Map([...crossTfOverlays, ...pinnedH1Overlays].map(item => [item.id, item])).values()]
    : crossTfOverlays;
  // Follow H1 opts into only these existing source marks. Type/source layer settings still apply.
  const chartOverlays = pinnedH1Overlays.length
    ? {...overlays, showCrossTfOverlays:true, crossTfSources:[...new Set([
      ...(overlays.showCrossTfOverlays ? overlays.crossTfSources : []), '1h' as const,
    ])]}
    : overlays;
  const h4Issue = linkedHistoryIssue('4h', snapshots['4h'], currentCapabilities['4h'], effectiveCutoff);
  const h4 = manualDetails && !h4Issue ? linkedStructures['4h'] : undefined;
  const h4ParentAreas = h4 ? selectContextAreas({...h4, boxes:h4.boxes.filter(box => box.scope === 'parent')},
    linkedCandlesByTf['4h'] ?? [], effectiveCutoff) : [];
  const model6Context = useMemo(() => evaluateModel6Context(linkedStructures, linkedCandlesByTf, effectiveCutoff,
    !!studySettings.chochDetector && studySettings.chochDetector !== 'unselected'),
    [linkedStructures, linkedCandlesByTf, effectiveCutoff, studySettings.chochDetector]);
  const reportChartViewport = useCallback((viewport: OverlayViewport | null) => {
    setChartViewport({series:viewportSeries,viewport});
  }, [viewportSeries]);
  const viewport = chartViewport?.series === viewportSeries ? chartViewport.viewport ?? undefined : undefined;

  const effectiveOverlayStates = useMemo(
    () =>
      resolveEffectiveOverlayStates({
        overlays,
        appearance,
        timeframe: selectedTimeframe,
        structure: primaryStructure,
        cutoff: effectiveCutoff,
        lastCandleCloseTime: lastEffectiveCandle?.closeTime ?? 0,
        missingClose,
        freshPlan: freshPlan ?? null,
        viewport,
      }),
    [appearance, effectiveCutoff, freshPlan, lastEffectiveCandle, missingClose, overlays, primaryStructure, selectedTimeframe, viewport],
  );

  const resolvedSelectedMark = useMemo(
    () => resolveSelectedMarkFromSourcesAtCutoff(selectedMark, linkedStructures,
      {...signalsByTf, [selectedTimeframe]:primarySignals}, freshPlan ?? null),
    [freshPlan, selectedMark, selectedTimeframe, primarySignals, signalsByTf, linkedStructures],
  );
  useEffect(() => {
    if (primaryStructure && selectedMark && !resolvedSelectedMark) {
      setSelectedMark(null);
    }
  }, [primaryStructure, resolvedSelectedMark, selectedMark]);

  const contextAreas = visibleContextAreas(selectContextAreas(primaryStructure, effectivePrimaryCandles, effectiveCutoff), overlays, appearance);
  const scenarioPause = showProjection && freshPlan ? planScenario(freshPlan, effectivePrimaryCandles).reason : null;
  const zoneCandle = lastReferenceCandle(effectivePrimaryCandles, effectiveCutoff);
  const visibleContextScenario = selectContextScenario({
    showProjection: showProjection && !setupPaused,
    atLatest: viewport?.atLatest ?? false,
    step2CheckMode: overlays.step2CheckMode,
    currentPlan: freshPlan ?? null,
    contextAreas,
    parentDirection: primaryStructure?.parentDirection,
    lastPrice: zoneCandle?.close,
  });
  const zoneReference = describeZoneReference(visibleContextScenario, zoneCandle);


  // Emit non-blocking toast alerts + optional chime/browser alert on genuinely NEW live closed events (suppressed in Step 2 check mode)
  useEffect(() => {
    if (overlays.step2CheckMode || replayActive || !primaryStructure || primaryStructure.closedCandleCount === 0 ||
        primaryStructure.history?.limited) {
      alertBaselineCoinTfRef.current = '';
      return;
    }
    if (setupPaused) {
      return;
    }
    const coinTfKey = [selectedCoin,selectedTimeframe,activeTimeBasis,reloadNonce,primaryStructure?.history?.start,
      primaryStructure?.history?.settings,primaryStructure?.history?.limited].join('::');
    const candidateAlerts: LiveToastNotification[] = [];

    const latestClosed = effectivePrimaryCandles.at(-1);
    if (!latestClosed) return;
    const boundary = getCloseBoundaryTimeMs(latestClosed.closeTime);

    for (const evt of primaryStructure.events) {
      if (evt.kind !== 'BOS' && evt.kind !== 'MSS' && evt.kind !== 'HANDOFF') continue;
      candidateAlerts.push({
        id: `EVT-${evt.id}`,
        sourceTf: evt.sourceTf,
        title: `[${evt.sourceTf}] ${displayStructureText(evt.label, primaryStructure.history?.limited)} (${evt.direction.toUpperCase()})`,
        detail: `${evt.rule.ruleId} · ${evt.rule.lecture}`,
        ruleId: evt.rule.ruleId,
        tone: evt.direction === 'bullish' ? 'bull' : 'bear',
        createdAt: evt.confirmationTime ?? evt.time,
      });
    }

    for (const sig of primarySignals) {
      if (
        sig.id !== freshPlan?.id ||
        !isSignalCurrentLifecycleState(sig.lifecycleState) ||
        requiresStopReview(sig) ||
        resolveSignalApprovalStatus(sig) === 'provisional' ||
        sig.planStatus ||
        sig.riskReward == null
      ) {
        continue;
      }
      candidateAlerts.push({
        id: `SIG-${sig.id}`,
        sourceTf: sig.timeframe,
        title: `[${sig.timeframe}] ${sig.model} ${sig.direction.toUpperCase()} Study Setup`,
        detail: `${sig.rule.ruleId} · R:R ${sig.riskReward}:1`,
        ruleId: sig.rule.ruleId,
        tone: sig.direction === 'long' ? 'bull' : 'bear',
        createdAt: sig.triggerConfirmedAt ?? sig.time,
      });
    }

    // Seed seen IDs silently on initial load of a coin/TF so historical bars don't spam toasts
    if (alertBaselineCoinTfRef.current !== coinTfKey) {
      alertBaselineCoinTfRef.current = coinTfKey;
      seenLiveAlertIdsRef.current = new Set(candidateAlerts.map((a) => a.id));
      return;
    }

    const freshOnes = candidateAlerts.filter(
      (a) => !seenLiveAlertIdsRef.current.has(a.id) && a.createdAt === boundary,
    );
    for (const a of candidateAlerts) {
      seenLiveAlertIdsRef.current.add(a.id);
    }

    if (freshOnes.length === 0) return;
    setToasts((prev) => [...freshOnes, ...prev].slice(0, 4));
    if (chartSettings.soundAlerts) {
      playSubtleChime(freshOnes[0].tone);
    }
    if (
      chartSettings.browserAlerts &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(freshOnes[0].title, { body: freshOnes[0].detail });
      } catch {
        // Ignore Notification errors
      }
    }
  }, [
    activeTimeBasis,
    chartSettings.browserAlerts,
    chartSettings.soundAlerts,
    effectivePrimaryCandles,
    setupPaused,
    freshPlan,
    overlays.step2CheckMode,
    primarySignals,
    primaryStructure,
    reloadNonce,
    replayActive,
    selectedCoin,
    selectedTimeframe,
  ]);

  // Auto-dismiss toasts after 4.5s
  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.slice(0, -1));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [toasts]);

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

  const liveReference = allMids[selectedCoin];
  const activeReferencePrice = replayActive ? lastEffectiveCandle?.close : liveReference ?? lastEffectiveCandle?.close;

  const approvedCodebookCount = studyState.rules.filter(
    (r) => r.approvedForCodebook,
  ).length;

  const liveStreamHealthy = wsStatus === 'live';
  const latestCandle = rawPrimaryCandles[rawPrimaryCandles.length - 1];
  const prices = chartPrices(replayActive, liveReference, latestCandle?.close, zoneCandle);

  const toggleCrossTfSource = (tf: LiveTimeframe) => {
    setOverlays((prev) => {
      const exists = prev.crossTfSources.includes(tf);
      return {
        ...prev,
        crossTfSources: exists
          ? prev.crossTfSources.filter((t) => t !== tf)
          : [...prev.crossTfSources, tf],
      };
    });
  };

  const setTimeframeRef = useRef(setSelectedTimeframe);
  setTimeframeRef.current = setSelectedTimeframe;
  const stableSetTimeframe = useCallback((tf: LiveTimeframe) => {
    setTimeframeRef.current(tf);
  }, []);

  const syncMatrixRef = useRef(handleSyncAllMatrix);
  syncMatrixRef.current = handleSyncAllMatrix;
  const syncMatrixCb = useCallback(() => {
    void syncMatrixRef.current();
  }, []);

  const dockState = useMemo<LiveMarkingDockState>(
    () => ({
      panelIndex: panel.index,
      selectedCoin,
      selectedTimeframe,
      setSelectedTimeframe: stableSetTimeframe,
      selectedMark: resolvedSelectedMark,
      setSelectedMark,
      primaryStructure,
      primarySignals,
      freshPlan,
      signalsHiddenBySettings,
      model6Context,
      continuityByTf,
      currentCapabilities,
      structuresByTf,
      signalsByTf,
      syncingMatrix,
      matrixSyncError,
      onSyncAllMatrix: syncMatrixCb,
      studySettings,
      overlays,
      compact,
      maximized,
      fullscreen,
      codebookRules: studyState.rules,
    }),
    [
      panel.index,
      selectedCoin,
      selectedTimeframe,
      stableSetTimeframe,
      resolvedSelectedMark,
      primaryStructure,
      primarySignals,
      freshPlan,
      signalsHiddenBySettings,
      model6Context,
      continuityByTf,
      currentCapabilities,
      structuresByTf,
      signalsByTf,
      syncingMatrix,
      matrixSyncError,
      syncMatrixCb,
      studySettings,
      overlays,
      compact,
      maximized,
      fullscreen,
      studyState.rules,
    ],
  );

  useEffect(() => {
    if (panel.selected && onDockChange) {
      onDockChange(panel.index, dockState);
    }
  }, [panel.index, panel.selected, onDockChange, dockState]);

  const effectiveCompact: 'full' | 'slim' | 'chart' =
    panel.multiChart && !panel.popped && !maximized && !fullscreen && compact === 'full'
      ? 'slim'
      : compact;

  return (
    <div ref={panelRef} className={`desk-chart-panel ${maximized?'is-maximized':''} ${fullscreen?'is-fullscreen':''} view-${effectiveCompact}`}>
      <nav className="desk-bar pane-bar" aria-label="Chart display controls">
        {effectiveCompact!=='chart' && <strong>Chart {panel.index+1} · {selectedCoin} {selectedTimeframe}</strong>}
        {effectiveCompact!=='full' && <span className="quote-readout" data-testid="ms-compact-evidence-clock">
          {effectiveCompact === 'chart' && <>{selectedCoin} {selectedTimeframe} · </>}
          {prices.reference != null && <span title={MARKET_REFERENCE_DESCRIPTION}>{MARKET_REFERENCE_LABEL} {prices.reference.toLocaleString()} · </span>}
          {prices.feed != null && <>Feed candle {prices.feed.toLocaleString()} · </>}
          {replayActive ? 'Replay close' : 'Last closed'} {prices.lastClosed?.toLocaleString() ?? '—'} · {utcCutoff(zoneCandle && getCloseBoundaryTimeMs(zoneCandle.closeTime))}
        </span>}
        {effectiveCompact!=='chart' && <>
          <button onClick={()=>setMaximized(!maximized)} aria-pressed={maximized} title="Maximize chart (M)">{maximized?'Normal':'Maximize'}</button>
          <button onClick={()=>void toggleFullscreen()} title="Fullscreen (F)">{fullscreen?'Exit fullscreen':'Fullscreen'}</button>
          <button onClick={()=>{setCompact(effectiveCompact==='full'?'slim':'chart');setActiveDrawer('none');setCompactMenu(false);}}>{effectiveCompact==='full'?'Hide controls':'Chart only'}</button>
          <button className="pop-chart" onClick={panel.popOut}>{panel.popped?'Dock chart':'Pop out'}</button>
        </>}
        {effectiveCompact!=='full' && <>
          {(!panel.multiChart || compact === 'chart') && (
            <button onClick={()=>{setCompact(panel.multiChart ? 'slim' : 'full');setCompactMenu(false);}}>Restore controls</button>
          )}
          <button onClick={()=>setCompactMenu(v=>!v)} aria-expanded={compactMenu}>Menu</button>
        </>}
        {effectiveCompact==='slim' && <><button onClick={toggleReplayMode}>{replayActive?'Exit replay':'Replay'}</button>
          <button onClick={()=>setFitRequest(n=>n+1)}>Fit price</button><button onClick={()=>setActiveDrawer(d=>d==='layers'?'none':'layers')}>Layers</button></>}
      </nav>
      <div className="desk-bar" aria-label="Chart display mode">
        <span className="font-semibold text-ink-muted">Mode</span>
        {DISPLAY_MODE_CONFIGS.map((cfg) => (
          <button
            key={cfg.id}
            type="button"
            title={cfg.description}
            aria-pressed={!overlays.step2CheckMode && displayMode === cfg.id}
            onClick={() => selectDisplayMode(cfg.id)}
          >
            {cfg.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={!overlays.step2CheckMode && overlays.showFibs}
          data-effective-state={effectiveOverlayStates.autoFib.status}
          title={effectiveOverlayStates.autoFib.detail}
          onClick={() => {
            if (effectiveOverlayStates.autoFib.status === 'hidden-by-layers' && appearance.fibKinds?.length === 0) {
              setActiveDrawer('layers');
              return;
            }
            const turningOn = overlays.step2CheckMode || !overlays.showFibs ||
              effectiveOverlayStates.autoFib.status === 'hidden-by-layers';
            setOverlays((previous) => ({
              ...previous,
              step2CheckMode: false,
              showFibs: turningOn,
            }));
            if (turningOn) {
              setAppearance((prev) => ({
                ...prev,
                layers: {
                  ...prev.layers,
                  fib: {
                    ...prev.layers.fib,
                    visible: true,
                    sources: prev.layers.fib.sources.includes(selectedTimeframe)
                      ? prev.layers.fib.sources
                      : [...prev.layers.fib.sources, selectedTimeframe],
                  },
                },
              }));
            }
          }}
        >
          <span>Auto Fib</span>
          {effectiveOverlayStates.autoFib.status !== 'off' && (
            <span className="ml-1 font-mono text-[10.5px] opacity-90">
              · {effectiveOverlayStates.autoFib.label}
            </span>
          )}
        </button>
        {overlays.showFibs && !overlays.step2CheckMode && <label className="ms-fib-picker">
          <span>Fib type</span>
          <select aria-label="Fibonacci measurement" value={appearance.fibSelection ?? 'auto'}
            onChange={event => {
              const selection = event.target.value as NonNullable<ChartAppearance['fibSelection']>;
              setAppearance(prev => {
                const kinds = enabledFibKinds(prev.fibKinds);
                return { ...prev, fibSelection: selection,
                  fibKinds: selection === 'auto' || kinds.includes(selection) ? [...kinds] : [...kinds, selection],
                  layers: { ...prev.layers, fib: { ...prev.layers.fib, visible: true,
                    sources: [...new Set([...prev.layers.fib.sources, selectedTimeframe])] } } };
              });
            }}>
            <option value="auto">Auto · by structure</option>
            {FIB_KINDS.map(kind => <option key={kind} value={kind}>{autoFibPurpose({kind})}</option>)}
          </select>
        </label>}
        <button
          type="button"
          aria-pressed={!overlays.step2CheckMode && overlays.showSignals}
          data-effective-state={effectiveOverlayStates.entrySlTp.status}
          title={effectiveOverlayStates.entrySlTp.detail}
          onClick={() => {
            const turningOn = overlays.step2CheckMode || !overlays.showSignals;
            setOverlays((previous) => ({
              ...previous,
              step2CheckMode: false,
              showSignals: turningOn,
            }));
            if (turningOn) {
              setAppearance((prev) => ({
                ...prev,
                layers: {
                  ...prev.layers,
                  signals: {
                    ...prev.layers.signals,
                    visible: true,
                    sources: prev.layers.signals.sources.includes(selectedTimeframe)
                      ? prev.layers.signals.sources
                      : [...prev.layers.signals.sources, selectedTimeframe],
                  },
                },
              }));
            }
          }}
        >
          <span>Entry / SL / TP</span>
          {effectiveOverlayStates.entrySlTp.status !== 'off' && (
            <span className="ml-1 font-mono text-[10.5px] opacity-90">
              · {effectiveOverlayStates.entrySlTp.label}
            </span>
          )}
        </button>
        <label title="Hypothetical candles for eligible watches; otherwise a zone reference only. Never fed into the engine."><input type="checkbox" checked={showProjection} onChange={event=>setShowProjection(event.target.checked)}/>Projection / zone reference</label>
      </div>
      {missingClose && !loadingSeries && (
        <div role="status" data-testid="ms-late-close" className="text-xs text-amber-400">
          {missingClose} · Current setup and projection paused. Last verified close {utcCutoff(viewLastClosedBoundary)}.
          <button type="button" className="ml-2 underline" onClick={() => setReloadNonce(n => n + 1)}>Retry candle history</button>
        </div>
      )}
      {(overlays.showFibs || overlays.showSignals || showProjection || panel.multiChart) && (
        <div
          className="desk-mode-status ms-readout"
          title={
            effectiveOverlayStates.entrySlTp.status === 'enabled' && freshPlan
              ? `${freshPlan.model} ${freshPlan.direction.toUpperCase()} · ${freshPlan.lifecycleReason ?? freshPlan.planReason}`
              : effectiveOverlayStates.entrySlTp.status !== 'off'
                ? effectiveOverlayStates.entrySlTp.detail
                : effectiveOverlayStates.autoFib.status !== 'off'
                  ? effectiveOverlayStates.autoFib.detail
                  : DISPLAY_MODE_CONFIGS.find((c) => c.id === displayMode)?.description ?? ''
          }
        >
          {overlays.showFibs && (
            <span>
              <strong className="ms-tag ms-tag-fib">Fib</strong> {effectiveOverlayStates.autoFib.label}
            </span>
          )}
          {!overlays.step2CheckMode && (overlays.showSignals || showProjection) ? (
            <>
              {overlays.showSignals && (
                <span>
                  <strong className="ms-tag ms-tag-setup">Entry / SL / TP</strong> <span className="text-ink">
                    {freshPlan && effectiveOverlayStates.entrySlTp.status === 'enabled' && !showProjection
                      ? requiresStopReview(freshPlan) ? 'Watch · Stop unverified'
                        : !Number.isFinite(freshPlan.tp1) ? 'Watch · ' + (freshPlan.tp1Label || 'TP1 pending') : 'enabled'
                      : effectiveOverlayStates.entrySlTp.label}
                  </span>
                </span>
              )}
              {setupPaused ? null : zoneReference ? (
                <span><strong className="ms-tag ms-tag-context">Chart context</strong> {zoneReference.caption} · no entry</span>
              ) :
                showProjection && viewport && !viewport.atLatest ? 'Projection paused · return to latest' :
                showProjection && !freshPlan ? 'No eligible chart-context QML or breaker' :
                scenarioPause ? 'Scenario paused · ' + scenarioPause :
                showProjection && freshPlan ? 'Hypothetical study · 10 bars' : null}
            </>
          ) : overlays.step2CheckMode && overlays.showSignals ? (
            <span>
              Entry/SL/TP ({selectedTimeframe}): <strong className="text-ink">{effectiveOverlayStates.entrySlTp.label}</strong>
            </span>
          ) : !overlays.showFibs ? (
            <span>
              {DISPLAY_MODE_CONFIGS.find((c) => c.id === displayMode)?.label} ·{' '}
              {DISPLAY_MODE_CONFIGS.find((c) => c.id === displayMode)?.description}
            </span>
          ) : null}
        </div>
      )}
      {!overlays.step2CheckMode && overlays.showSignals && (
        <section aria-label="Manual study setups" data-testid="ms-manual-study" className="desk-mode-status ms-evidence-group">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong className="ms-tag ms-tag-setup">Setup · {selectedTimeframe}</strong>
            {manualCandidates.length > 0 && <select aria-label="Choose manual study setup"
              className="max-w-full rounded border border-ivory-line bg-surface px-1 py-0.5 text-ink"
              value={explicitReview?.signal.id ?? ''}
              onChange={event => {
                setSelectedMark(null);
                setManualChoice(event.target.value ? {scope:viewportSeries,id:event.target.value} : null);
              }}>
              <option value="">Automatic · current setup only</option>
              {manualCandidates.map(candidate => <option key={candidate.signal.id} value={candidate.signal.id}>
                {candidate.signal.model} {candidate.signal.direction.toUpperCase()} · {!candidate.isCurrent ? 'History' : candidate.signal.id !== freshPlan?.id ? 'Review' : candidate.signal.lifecycleState === 'waiting-next-open' ? 'Waiting next open' : 'Watch'} · {utcCutoff(candidate.signal.triggerConfirmedAt ?? candidate.signal.time)}
              </option>)}
            </select>}
            <button type="button" className="rounded border border-ivory-line bg-surface px-2 py-0.5"
              aria-expanded={manualDetails} onClick={() => setManualDetails(value=>!value)}>Evidence & timeframe links</button>
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" data-testid="ms-follow-h1-parent" disabled={!h1Eligible} checked={followH1Parent}
                onChange={event => setFollowH1Parent(event.target.checked)} />
              Follow H1 parent · {h1Eligible ? 'context only' : 'available below 1h'}
            </label>
          </div>
          {pinnedParent && <div data-testid="ms-pinned-h1-parent">
            <strong>H1 parent · {pinnedParent.status}{linkedNote('1h')}</strong> · Not a {selectedTimeframe} entry
            {pinnedParent.pendingP3 && ' · P3 pending'}
            {pinnedParent.points.map(point => <span key={point.id} data-source-record={point.id}
              title={`H1 source ${utcCutoff(point.extremeTime)} · confirmed ${utcCutoff(point.confirmTime)}`}>
              {' · P'}{point.pointKey.startsWith('3.') ? h1?.history?.limited ? '1 (roll)' : '1 (from ' + point.pointKey + ')' : point.pointKey} {point.price.toLocaleString(undefined,{maximumSignificantDigits:9})}
            </span>)}
            {h1ParentAreas.map(zone => <span key={zone.id} data-source-record={zone.id}
              title={`H1 source ${utcCutoff(zone.sourceCandleTime)} · revealed ${utcCutoff(zone.revealTime)}`}>
              {' · '}{zone.kind} {zone.bottom.toLocaleString()}–{zone.top.toLocaleString()} ({zone.status})
            </span>)}
            {pinnedParent.lastClosed != null && <> · H1 last close {utcCutoff(pinnedParent.lastClosed)}</>}
          </div>}
          {manualReview ? <div data-testid="ms-manual-study-levels" className="flex flex-wrap gap-x-3 gap-y-0.5 py-0.5">
            <strong>{manualReview.signal.model} {manualReview.signal.direction.toUpperCase()} · {manualReview.isCurrent
              ? reviewingOtherPlan ? 'Review only' : manualReview.signal.lifecycleState === 'waiting-next-open' ? 'Waiting next open' : 'Watch · no order'
              : 'Historical review · ' + manualReview.signal.lifecycleState + ' · not a current setup'}</strong>
            {manualReview.rows.map(row => <span key={row.label} data-level={row.label}>
              {row.label} <b>{row.price == null ? row.note : row.price.toLocaleString(undefined,{maximumSignificantDigits:9})}</b>
              {row.ratio == null ? '' : ' · '+row.ratio.toFixed(2)+'R'}
            </span>)}
            {requiresStopReview(manualReview.signal) && <strong className="text-amber-600 dark:text-amber-300">
              Stop unverified · {manualReview.signal.stopEvidence?.reviewReason}
            </strong>}
            {manualReview.signal.stopEvidence && <span>Stop source · {stopSummary(manualReview.signal)}</span>}
            {reviewingOtherPlan && <button type="button" className="underline" onClick={() => {setManualChoice(null);setSelectedMark(null);}}>Back to current</button>}
          </div> : <div data-testid="ms-manual-study-empty" data-study-status={studyStatus.code}>
            {studyStatus.label}. Zone scenarios are study only.
            {recentHistory && <button type="button" onClick={reviewLatestHistory} data-testid="ms-review-last-setup"
              className="ml-2 rounded border border-ivory-line bg-surface px-2 py-0.5">
                Review last setup · {recentHistory.signal.model} {recentHistory.signal.direction.toUpperCase()} · {recentHistory.signal.lifecycleState}
              </button>}
            {setupExplanation && <details data-testid="ms-setup-reason" className="mt-0.5 text-xs break-words">
              <summary className="cursor-pointer text-ink">
                <strong className="ms-tag ms-tag-wait">Why no setup?</strong> <span>{setupExplanation.review ? 'Review' : 'Latest'} · {setupExplanation.label}</span>
              </summary>
              <div className="mt-1 space-y-0.5 border-l-2 border-ivory-line pl-2">
                {setupExplanation.reason && <p className="text-ink">{setupExplanation.reason}</p>}
                {setupExplanation.context.map(note=><p key={note}>{note}</p>)}
                <p>Only completed candles confirm structure. Local swings, teaching areas and Fibonacci overlaps need a separate model trigger.</p>
              </div>
            </details>}
          </div>}
          {manualDetails && <div className="max-h-40 space-y-0.5 overflow-auto break-words py-1" data-testid="ms-manual-study-evidence">
            <div>Closed structure cutoff · {utcCutoff(effectiveCutoff)}. Alignment alone cannot confirm an entry.</div>
            <Model6Evidence context={model6Context} />
            {manualReview && <div>{manualReview.signal.rule.lecture} · Source {utcCutoff(manualReview.signal.triggerCandleTime)}
              {' · Confirmation '}{utcCutoff(manualReview.signal.triggerConfirmedAt)}
              {' · '}{manualReview.signal.lifecycleReason}</div>}
            <div data-testid="ms-setup-evidence-checklist" data-study-status={studyStatus.code}
              data-context-source={contextReference?.signal.id}
              className="rounded border border-ivory-line px-2 py-1">
              <strong>Evidence checklist · {reviewingOtherPlan ? 'Review only' : studyStatus.label}</strong>
              <div>{selectedTimeframe} last closed: {utcCutoff(viewLastClosedBoundary)} · {replayActive && hasContiguousOpenBar ? 'Next open preview: entry only' : 'Structure confirmed from closed candles only'}</div>
              <div>H4 parent areas (context only): {h4ParentAreas.length ? h4ParentAreas.map(z => <span key={z.id} data-source-record={z.id}
                title={`H4 source ${utcCutoff(z.sourceCandleTime)} · revealed ${utcCutoff(z.revealTime)}`}>
                {' '}{z.kind} {z.bottom.toLocaleString()}–{z.top.toLocaleString()} ({z.status}){' '}
              </span>) : h4Issue ?? 'No current parent area'}{linkedNote('4h')}</div>
              <div>5m confirmation evidence: {m5Issue ?? m5Confirmation?.status ?? 'No current setup to compare'}
                {m5Issue && linkedNote('5m')}
                {m5Confirmation?.event && <span data-source-record={m5Confirmation.event.id}>
                  {' · Source '}{utcCutoff(m5Confirmation.event.evidence[0]?.openTime ?? m5Confirmation.event.time)}
                  {' · Confirmed '}{utcCutoff(m5Confirmation.event.confirmationTime ?? m5Confirmation.event.time)}
                </span>}. Context does not qualify an entry. M6 is context only.</div>
            </div>
            {manualLinks.map(link => <div key={link.tf}>{link.role} {link.tf} · {link.status}{linkedNote(link.tf)}
              {link.points.map(p=><span key={p.id} data-source-record={p.id} title={`Source ${utcCutoff(p.extremeTime)} · confirmed ${utcCutoff(p.confirmTime)}`}>
                {' · P'}{p.pointKey.startsWith('3.') ? linkedStructures[link.tf]?.history?.limited ? '1 (roll)' : '1 (from ' + p.pointKey + ')' : p.pointKey} {p.price.toLocaleString(undefined,{maximumSignificantDigits:9})}
              </span>)}
              {link.pendingP3 && ' · P3 pending'}
              {link.lastClosed != null && <> · Last close {utcCutoff(link.lastClosed)}</>}
            </div>)}
            {contextAreas.map(z => <div key={z.id} title={`Source ${utcCutoff(z.sourceCandleTime)} · known ${utcCutoff(z.revealTime)}`}>
              [{z.sourceTf}] {z.scope} {z.kind === 'BRK' ? 'Breaker' : 'QML'} · {z.status} · {z.bottom === z.top
                ? 'level ' + z.top.toLocaleString() : z.bottom.toLocaleString() + '–' + z.top.toLocaleString()}
              {' · Source '}{utcCutoff(z.sourceCandleTime)}{' · Known '}{utcCutoff(z.revealTime)}
            </div>)}
          </div>}
        </section>
      )}
      {effectiveCompact!=='full' && compactMenu && <div className="desk-bar">
        <label>Market <select value={selectedCoin} onChange={e=>setSelectedCoin(e.target.value)}>{assets.slice(0,30).map(a=><option key={a.coin} value={a.coin}>{a.displaySymbol}</option>)}</select></label>
        <label>Timeframe <select value={selectedTimeframe} onChange={e=>setSelectedTimeframe(e.target.value as LiveTimeframe)}>{LIVE_TIMEFRAMES.map(tf=><option key={tf}>{tf}</option>)}</select></label>
        <button onClick={()=>setActiveDrawer(d=>d==='layers'?'none':'layers')}>Layers</button>
        <button onClick={()=>setActiveDrawer(d=>d==='study'?'none':'study')}>Study Rules</button>
        <button onClick={()=>{setToolsRequest(n=>n+1);setCompactMenu(false);}}>Drawing tools</button>
        <button onClick={()=>void toggleFullscreen()}>{fullscreen?'Exit fullscreen':'Fullscreen'}</button>
        <label><input type="checkbox" checked={showTfStrip} onChange={e=>setShowTfStrip(e.target.checked)}/>Timeframe strip</label>
      </div>}
      {effectiveCompact==='slim' && showTfStrip && <div className="desk-bar">{LIVE_TIMEFRAMES.map(tf=><button key={tf} aria-pressed={selectedTimeframe===tf} onClick={()=>setSelectedTimeframe(tf)}>{tf}</button>)}</div>}
      {/* Non-blocking Live Toast Alerts Stack */}
      {primaryStructure && !primaryStructure.pendingMss && !overlays.step2CheckMode && overlays.showMss &&
        appearance.layers.mss.visible && appearance.layers.mss.sources.includes(selectedTimeframe) && (
        <div className="ms-evidence-group text-xs text-muted" data-testid="ms-last-confirmed-mss">
          {lastConfirmedMss ? <button type="button" className="underline decoration-dotted"
            title="Inspect the confirmed parent market-structure shift"
            onClick={() => setSelectedMark({kind:'event',item:lastConfirmedMss})}>
              <strong className="ms-tag ms-tag-mss">Confirmed MSS</strong> {selectedTimeframe} · {lastConfirmedMss.direction} · {utcCutoff(lastConfirmedMss.confirmationTime ?? lastConfirmedMss.time)}
            </button> : selectedTimeframe + ' MSS · none confirmed in loaded history'}
        </div>
      )}
      {primaryStructure?.pendingMss && !overlays.step2CheckMode && overlays.showMss &&
        appearance.layers.mss.visible && appearance.layers.mss.sources.includes(selectedTimeframe) && (
        <div className="desk-mode-status ms-evidence-group font-semibold text-amber" data-testid="ms-pending-mss">
          <strong className="ms-tag ms-tag-wait">MSS pending 1/2</strong> {selectedTimeframe} · {primaryStructure.pendingMss.direction === 'bearish' ? 'Bearish' : 'Bullish'}
          {' · Protected P2 '}{primaryStructure.pendingMss.price.toLocaleString()}
          {' · First close '}{primaryStructure.pendingMss.closePrice.toLocaleString()}
          {' · '}{utcCutoff(primaryStructure.pendingMss.firstCloseTime)}
        </div>
      )}
      {teachingReturns.length > 0 && (
        <details key={selectedCoin + selectedTimeframe + displayMode} data-testid="ms-return-areas"
          className="ms-evidence-group min-w-0 text-xs text-ink" open={displayMode === 'teacher-marking'}>
          <summary className="cursor-pointer font-semibold">
            <strong className="ms-tag ms-tag-mss">Post-MSS study</strong>{' · '}{returnSummary(teachingReturns[0],lastEffectiveCandle?.close,latestReturnShift(primaryStructure,effectiveCutoff),teachingReturns)}
            {teachingReturns.length > 1 && ' · ' + teachingReturns.length + ' groups'}
          </summary>
          <div className="max-h-36 overflow-y-auto">
            {teachingReturns.map(group => <div key={group.id} className="flex flex-wrap items-center gap-1 py-1">
              <span>{group.direction} · known {utcCutoff(group.revealTime)} · {returnGroupStatus(group)}</span>
              {group.areas.map(area => <button key={area.id} type="button" className="rounded border px-1.5 py-1 hover:text-teal"
                aria-pressed={resolvedSelectedMark?.kind === 'returnArea' && resolvedSelectedMark.item.id === area.id}
                onClick={() => setSelectedMark({kind:'returnArea',item:area})}>
                {returnName(area)} {returnPrice(area)} · {area.status}
              </button>)}
              {group.reason && <span>{group.reason}</span>}
              {group.expiredAt != null && <span>Retired {utcCutoff(group.expiredAt)}</span>}
            </div>)}
            {resolvedSelectedMark?.kind === 'returnArea' && <p className="mb-1">
              {returnName(resolvedSelectedMark.item)} · source {utcCutoff(resolvedSelectedMark.item.sourceCandleTime)}
              {' · known '}{utcCutoff(resolvedSelectedMark.item.revealTime)}
              {resolvedSelectedMark.item.touchedAt != null && ' · tested ' + utcCutoff(resolvedSelectedMark.item.touchedAt)}
              {resolvedSelectedMark.item.invalidatedAt != null && ' · retired ' + utcCutoff(resolvedSelectedMark.item.invalidatedAt)}
            </p>}
            <p>Listed MSS returns are separate from the chart’s nearest context area. Neither is an entry trigger.</p>
          </div>
        </details>
      )}
      {primaryStructure?.history && (
        <details data-testid="ms-history" className="ms-evidence-group min-w-0 text-xs text-muted">
          <summary className="cursor-pointer">
            {primaryStructure.history.limited
              ? <strong className="text-amber">Limited history · provisional marks · Fib withheld</strong>
              : <><strong className="ms-tag ms-tag-feed">Calculation</strong> {primaryStructure.history.count} bars from {utcCutoff(primaryStructure.history.start)}</>}
            <span> · Wick filter {studySettings.wickFilterEnabled ? "on" : "off"}</span>
            {revisionNote && <span className="text-amber"> · {revisionNote}</span>}
          </summary>
          {historyLines(primaryStructure).map(line => <div key={line}>{line}</div>)}
          <button type="button" className="my-1 rounded border px-2 py-1 text-ink"
            onClick={() => downloadStudyAudit(auditRecord(primaryStructure,studySettings), effectiveCutoff,
              revisions.filter(r => r.timeframe === selectedTimeframe && r.instrument === selectedCoin &&
                r.timeBasis === activeTimeBasis && r.history && r.history.through <= effectiveCutoff))}>
            Export marking audit · JSON
          </button>
          {revisions.length > 0 && <span> · Earlier calculations in this view · {revisions.length}</span>}
          {primaryStructure.history.limited && <div>Missing or disputed bars since {utcCutoff(primaryStructure.history.referenceStart)}. Load earlier history or check the feed.</div>}
          <div>Older candles remain visible. Pin replay there to study earlier markings.</div>
        </details>
      )}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="flex items-start justify-between gap-2 rounded-lg border border-slate-700 bg-[#141a22] px-3 py-2.5 text-xs text-slate-100 shadow-lg"
            >
              <div>
                <div
                  className={`font-mono font-bold ${
                    t.tone === 'bull'
                      ? 'text-emerald-300'
                      : t.tone === 'bear'
                        ? 'text-rose-300'
                        : 'text-amber-300'
                  }`}
                >
                  {t.title}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {t.detail}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((item) => item.id !== t.id))
                }
                className="text-slate-400 hover:text-white"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Hard Limit §0 Fixed Read-Only Banner */}
      <div
        role="status"
        className="desk-regular flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber/35 bg-amber-soft px-4 py-2.5 text-xs text-ink"
      >
        <div className="flex items-center gap-2 font-semibold">
          <ShieldCheck className="h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
          <span>Study signals – not trade advice – no orders are sent.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
          <span>Hyperliquid public read-only feed</span>
          <span aria-hidden="true">·</span>
          <span>No wallet or keys</span>
          {!overlays.step2CheckMode && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {builderDexNames.length} builder dexes · Codebook {studyState.rules.length} rules ({approvedCodebookCount} approved)
              </span>
            </>
          )}
          {overlays.step2CheckMode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-teal">
                Step 2 Check Mode: Parent 1-2-3 &amp; QML/Breaker only
              </span>
            </>
          )}
        </div>
      </div>

      {/* Market, Timeframe, Layers, Study Rules & Replay Control Strip */}
      <div className={`desk-main-controls rounded-lg border border-ivory-line bg-surface p-3.5 space-y-3 ${activeDrawer!=='none' || replayActive ? 'has-drawer' : ''}`}>
        {/* Row 1: Watchlist + Dynamic Search + Stream + Drawers */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Default Watchlist */}
            <div className="flex flex-wrap items-center gap-1 rounded-md border border-ivory-line bg-ivory p-1">
              {watchlist.length === 0 && discovering ? (
                <span className="px-2.5 py-1 text-xs text-ink-muted">
                  Discovering Hyperliquid markets...
                </span>
              ) : (
                watchlist.map((slot) => {
                  const isActive = slot.asset && slot.asset.coin === selectedCoin;
                  const slotPrice = !replayActive && slot.asset
                    ? allMids[slot.asset.coin]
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
                          ? 'border border-active-tab-border bg-active-tab text-active-tab-fg'
                          : slot.listed
                            ? 'text-ink hover:bg-surface'
                            : 'cursor-not-allowed text-ink-muted/60 bg-ivory-muted/50'
                      }`}
                    >
                      <span>{slot.label}</span>
                      {slot.listed && slotPrice !== undefined ? (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            isActive ? 'text-teal' : 'text-ink-muted'
                          }`}
                        >
                          <span title={MARKET_REFERENCE_DESCRIPTION}>{MARKET_REFERENCE_LABEL}</span> {slotPrice.toLocaleString('en-US', {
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

            {/* Searchable Dropdown over ALL discovered assets */}
            <div ref={pickerRef} className="relative">
              <button
                type="button"
                onClick={() => setAssetPickerOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted"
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
                <div className="absolute left-0 top-full z-40 mt-1.5 w-80 rounded-lg border border-ivory-line bg-surface shadow-lg">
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
                        const mid = replayActive ? undefined : allMids[a.coin];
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
                                ? MARKET_REFERENCE_LABEL + ' ' + mid.toLocaleString('en-US', {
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
              className="inline-flex items-center gap-1 rounded border border-ivory-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted whitespace-nowrap shrink-0 hover:bg-ivory-muted hover:text-ink"
              title="Refresh Hyperliquid perp, spot, and builder-dex listings"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${discovering ? 'animate-spin text-teal' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>

          {/* Right side: WS status + Action toggles */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums mr-1">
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
              <span className="font-semibold text-ink" title="Candle stream connection, separate from the market reference price.">
                Chart stream:{' '}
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
              {activeReferencePrice !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-ink" title={!replayActive && liveReference != null ? MARKET_REFERENCE_DESCRIPTION : undefined}>
                    {replayActive ? 'Replay close' : liveReference == null ? 'Last closed' : MARKET_REFERENCE_LABEL}{' '}
                    <strong>
                      {activeReferencePrice.toLocaleString('en-US', {
                        maximumFractionDigits: activeReferencePrice >= 100 ? 2 : 4,
                      })}
                    </strong>
                  </span>
                </>
              )}
              {due != null && !overdue && (
                <>
                  <span aria-hidden="true">·</span>
                  <CloseCountdown key={due} due={due} />
                </>
              )}
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={overlays.step2CheckMode}
              onClick={() =>
                setOverlays((prev) => ({
                  ...prev,
                  step2CheckMode: !prev.step2CheckMode,
                }))
              }
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                overlays.step2CheckMode
                  ? 'border-teal bg-teal text-accent-fg'
                  : 'border-ivory-line bg-surface text-ink hover:bg-ivory-muted'
              }`}
              title="Toggle Step 2 check mode: show ONLY own asset/TF parent 1-2-3 + QML/Breaker"
            >
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  overlays.step2CheckMode ? 'bg-accent-fg' : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              <span>Step 2 check mode: {overlays.step2CheckMode ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={toggleReplayMode}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                replayActive
                  ? 'border-amber bg-amber text-accent-fg'
                  : 'border-ivory-line bg-surface text-ink hover:bg-ivory-muted'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>{replayActive ? 'Exit Replay' : 'Replay'}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'layers' ? 'none' : 'layers'))}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeDrawer === 'layers'
                  ? 'border-active-tab-border bg-active-tab text-active-tab-fg'
                  : 'border-ivory-line bg-surface text-ink hover:bg-ivory-muted'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Layers</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'study' ? 'none' : 'study'))}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeDrawer === 'study'
                  ? 'border-active-tab-border bg-active-tab text-active-tab-fg'
                  : 'border-ivory-line bg-surface text-ink hover:bg-ivory-muted'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Study Rules</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'chart' ? 'none' : 'chart'))}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeDrawer === 'chart'
                  ? 'border-active-tab-border bg-active-tab text-active-tab-fg'
                  : 'border-ivory-line bg-surface text-ink hover:bg-ivory-muted'
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Chart &amp; Alerts</span>
            </button>
          </div>
        </div>

        {discoveryError && (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            Market discovery error: {discoveryError}
          </div>
        )}

        {/* Row 2: All 11 Timeframes (`1m`..`1M`) */}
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
                        ? 'bg-teal text-accent-fg'
                        : 'border border-ivory-line bg-ivory/60 text-ink hover:bg-ivory-muted'
                  }`}
                >
                  <span>{tf}</span>
                  {cap.mode === 'aggregated' && cap.sourceTimeframe && (
                    <span
                      className={`text-[10px] font-sans ${
                        isSelected ? 'text-accent-fg/80' : 'text-amber'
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
                {cachedLoadedCount > 0 ? `${cachedLoadedCount} cached` : 'IndexedDB ready'}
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

        {/* Zero-Lookahead Replay Bar */}
        {replayActive && (
          <div data-desk-drawer className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber/40 bg-amber-soft px-3 py-2 text-xs [&_button:disabled]:opacity-50">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-amber px-2 py-0.5 font-mono text-[11px] font-bold text-accent-fg">
                REPLAY · ZERO LOOKAHEAD
              </span>
              <span data-testid="ms-replay-evidence-clock" className="font-mono text-[11px] font-semibold text-ink tabular-nums">
                Pinned evidence UTC: {utcCutoff(replayCutoffMs > 0 ? effectiveCutoff : undefined)} · View last closed UTC: {utcCutoff(viewLastClosedBoundary)}
              </span>
              {replayNotice && <span role="status" className="text-ink">
                {replayNotice}
                {requestThrough != null && replayLoad !== 'pending' && replayWindow.status !== 'forming' &&
                  <button type="button" className="ml-2 underline" onClick={() => setReloadNonce(n => n + 1)}>Retry history</button>}
              </span>}
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                ({displayCandles.length} / {closedPrimaryCandles.length} closed bars)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => stepReplayBars(-1)}
                disabled={timeline.step(-1) < 0}
                className="inline-flex items-center gap-1 rounded border border-ivory-line bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-ink hover:bg-ivory-muted"
              >
                <SkipBack className="h-3 w-3" />
                <span>-1</span>
              </button>
              <button
                type="button"
                onClick={() => setReplayPlaying((p) => !p)}
                disabled={!replayPlaying && timeline.step(1) < 0}
                className="inline-flex items-center gap-1 rounded border border-active-tab-border bg-active-tab px-2.5 py-1 font-mono text-[11px] font-semibold text-active-tab-fg hover:opacity-90"
              >
                {replayPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{replayPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => stepReplayBars(1)}
                disabled={timeline.step(1) < 0}
                className="inline-flex items-center gap-1 rounded border border-ivory-line bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-ink hover:bg-ivory-muted"
              >
                <span>+1</span>
                <SkipForward className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => stepReplayBars(5)}
                disabled={timeline.step(5) < 0}
                className="inline-flex items-center gap-1 rounded border border-ivory-line bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-ink hover:bg-ivory-muted"
              >
                <FastForward className="h-3 w-3" />
                <span>+5</span>
              </button>
              <input
                type="range"
                min={Math.max(0, timeline.start)}
                max={Math.max(0, timeline.end)}
                value={Math.max(0, timeline.index)}
                disabled={!timeline.covered || timeline.start === timeline.end}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setReplayPlaying(false);
                  if (timeline.canSeek(idx)) setReplayCutoffMs(closedPrimaryCandles[idx].closeTime);
                }}
                aria-label="Replay candle scrubber"
                className="w-32 accent-teal sm:w-44"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-ivory-line bg-surface px-2 py-1 font-mono text-[11px] font-medium text-ink">
                <input
                  type="checkbox"
                  checked={replayNextOpenPreview}
                  disabled={!timeline.covered}
                  onChange={(e) => setReplayNextOpenPreview(e.target.checked)}
                />
                <span>Next open</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  panel.setReplay({active:false});
                  setReplayPlaying(false);
                  setReplayNextOpenPreview(false);
                }}
                className="inline-flex items-center gap-1 rounded border border-teal bg-surface px-2 py-1 text-[11px] font-semibold text-teal hover:bg-teal-soft"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Jump to Live</span>
              </button>
            </div>
          </div>
        )}

        {/* Drawer: Structure Layers & Cross-TF Source Tags */}
        {activeDrawer === 'layers' && (
          <div data-desk-drawer className="border-t border-ivory-line pt-3 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-ink">
                Structure &amp; Overlay Layers
              </span>
              <span className="font-mono text-[11px] text-ink-muted">
                Toggle structural marks independently · Cross-TF items keep [sourceTf] tag
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {[
                { key: 'step2CheckMode', label: 'Step 2 check mode (Parent only)' },
                { key: 'showParent123', label: 'Parent 1-2-3' },
                { key: 'showLocalAE', label: 'Local A–E & Handoff' },
                { key: 'showQmlBoxes', label: 'QML Boxes (P1)' },
                { key: 'showBreakerBoxes', label: 'Breaker Boxes (P2)' },
                { key: 'showHistoricalBoxes', label: 'Historical / Broken Boxes' },
                { key: 'showBos', label: 'BOS & 3·1 Roll' },
                { key: 'showMss', label: 'MSS (2-Close)' },
                { key: 'showSweepsAndFailedMss', label: 'Sweeps & Failed MSS' },
                { key: 'showMotherCandles', label: 'Mother Candles (L03-R05)' },
                { key: 'showSignals', label: 'M1–M8 Study Pins' },
                { key: 'showFibs', label: 'L15 Auto-Fibs' },
              ].map((item) => {
                const k = item.key as keyof LiveOverlayVisibility;
                return (
                  <label
                    key={item.key}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-ink"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(overlays[k])}
                      onChange={(e) =>
                        setOverlays((prev) => ({
                          ...prev,
                          [k]: e.target.checked,
                        }))
                      }
                    />
                    <span>{item.label}</span>
                  </label>
                );
              })}
            </div>

            <label className="desk-bar">Price and time tick text size
              <select value={chartSettings.labelScale} onChange={event => setChartSettings(previous => ({...previous, labelScale:event.target.value as ChartLabelScale}))}>
                {(['XS', 'S', 'M', 'L'] as const).map(size => <option key={size}>{size}</option>)}
              </select>
            </label>
            <ChartStyleEditor value={appearance} onChange={setAppearance} onPreset={applyPreset}/>
            <div className="flex flex-wrap items-center gap-2 border-t border-ivory-line/70 pt-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={overlays.showCrossTfOverlays}
                  onChange={(e) =>
                    setOverlays((prev) => ({
                      ...prev,
                      showCrossTfOverlays: e.target.checked,
                    }))
                  }
                />
                <span>Cross-TF Overlays:</span>
              </label>
              {LIVE_TIMEFRAMES.map((tf) => {
                const enabled = overlays.crossTfSources.includes(tf);
                const isSameAsPrimary = tf === selectedTimeframe;
                return (
                  <button
                    key={tf}
                    type="button"
                    disabled={isSameAsPrimary || !overlays.showCrossTfOverlays}
                    onClick={() => toggleCrossTfSource(tf)}
                      className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                        isSameAsPrimary
                          ? 'bg-ivory-muted text-ink-muted/50 cursor-not-allowed'
                          : enabled && overlays.showCrossTfOverlays
                            ? 'bg-teal text-accent-fg'
                            : 'border border-ivory-line bg-ivory text-ink-muted hover:text-ink'
                      }`}
                    >
                      [{tf}]
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Drawer: Open-Question & Study Rule Settings */}
          {activeDrawer === 'study' && (<div data-desk-drawer>
            <p className="text-xs">Stop source · entry-timeframe structural invalidation</p>
            <StudySettingsDrawer
              settings={studySettings}
              newsWindowsInput={newsWindowsInput}
              onUpdateSettings={(patch) =>
                setStudySettings((prev) => ({ ...prev, ...patch }))
              }
              onUpdateNewsWindowsInput={setNewsWindowsInput}
              onResetDefaults={() => {
                setStudySettings(DEFAULT_LIVE_STUDY_SETTINGS);
                setNewsWindowsInput('');
              }}
            /></div>
          )}

          {/* Drawer: Chart Visual & Alert Preferences */}
          {activeDrawer === 'chart' && (
            <div className="border-t border-ivory-line pt-3 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">
                  Chart Display &amp; Notification Controls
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
                          ? 'border border-active-tab-border bg-active-tab text-active-tab-fg'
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
                          ? 'border border-active-tab-border bg-active-tab text-active-tab-fg'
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
                <span>Volume</span>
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
                <span>Forming badge (forming candles are hidden)</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink">
                <input
                  type="checkbox"
                  checked={chartSettings.soundAlerts}
                  onChange={(e) =>
                    setChartSettings((s) => ({ ...s, soundAlerts: e.target.checked }))
                  }
                />
                <Volume2 className="h-3.5 w-3.5 text-teal" />
                <span>Chime on closed event</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink">
                <input
                  type="checkbox"
                  checked={chartSettings.browserAlerts}
                  onChange={async (e) => {
                    const want = e.target.checked;
                    if (
                      want &&
                      typeof Notification !== 'undefined' &&
                      Notification.permission === 'default'
                    ) {
                      try {
                        await Notification.requestPermission();
                      } catch {
                        // Ignore denied permission
                      }
                    }
                    setChartSettings((s) => ({ ...s, browserAlerts: want }));
                  }}
                />
                <Bell className="h-3.5 w-3.5 text-teal" />
                <span>Browser alerts</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Main Interactive Candlestick & Structure Chart */}
      <LiveCandlestickChart
        showReturnSummary={teachingReturns.length > 0}
        mid={prices.reference}
        quote={prices.feed}
        nextOpenTime={hasContiguousOpenBar ? previewOrFormingBar?.openTime : undefined}
        modeLabel={DISPLAY_MODE_CONFIGS.find(c => c.id === displayMode)?.label}
        coinLabel={activeAsset?.displaySymbol ?? selectedCoin}
        appearance={appearance}
        importedFibs={overlays.showCrossTfOverlays ? overlays.crossTfSources.filter(tf=>tf!==selectedTimeframe).flatMap(tf=>linkedStructures[tf]?.autoFibs ?? []) : []}
        importedPlans={overlays.showCrossTfOverlays ? overlays.crossTfSources
          .filter(tf => tf !== selectedTimeframe && linkedStructures[tf] && linkedStructures[tf] === structuresByTf[tf])
          .flatMap(tf => signalsByTf[tf] ?? []) : []}
        onEmptyDoubleClick={()=>void toggleFullscreen()}
        showProjection={showProjection && !setupPaused && !overlays.step2CheckMode}
        compact={effectiveCompact} fitRequest={fitRequest} toolsRequest={toolsRequest}
        crosshairTime={panel.crosshairTime} onCrosshairTime={panel.onCrosshairTime}
        syncedAnchorTime={panel.syncedAnchorTime} onAnchorTimeChange={panel.onAnchorTimeChange}
        timeframe={selectedTimeframe}
        onOverlayViewportChange={reportChartViewport}
        capability={activeCapability}
        candles={displayCandles}
        structure={primaryStructure}
        crossTfOverlays={chartImports}
        signals={chartStudySignals}
        overlays={chartOverlays}
        loading={loadingSeries}
        loadingOlder={loadingOlder}
        hasMoreHistory={hasMoreHistory}
        error={seriesError}
        settings={chartSettings}
        replayActive={replayActive}
        selectedMarkId={getSelectedMarkId(resolvedSelectedMark)}
        effectiveCutoff={effectiveCutoff}
        currentPlan={freshPlan ?? null}
        manualReviewPlan={manualReview && (!manualReview.isCurrent || !setupPaused) ? manualReview.signal : null}
        activeContextAreas={contextAreas}
        continuityReport={continuityByTf[selectedTimeframe] ?? null}
        timeBasis={activeTimeBasis}
        onSelectMark={setSelectedMark}
        onRequestOlderHistory={() => void handleRequestOlderHistory()}
        onRetryLoad={() => {
          setToasts([]);
          alertBaselineCoinTfRef.current = '';
          setReloadNonce((n) => n + 1);
        }}
      />

      {wsNote && (
        <div className="rounded border border-amber/30 bg-amber-soft px-3 py-1.5 text-xs text-amber">
          Stream notice: {wsNote} (automatic exponential backoff reconnect + snapshot gap backfill active).
        </div>
      )}

      {!onDockChange && (
        <LiveMarkingBottomDock
          dock={dockState}
          onJumpToRule={onJumpToRule}
        />
      )}
    </div>
  );
}
