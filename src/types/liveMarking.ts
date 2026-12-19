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

export const DEFAULT_CROSS_TF_OVERLAY_SOURCES: readonly LiveTimeframe[] = [
  '1m',
  '5m',
  '1h',
  '4h',
] as const;

export type AssetMarketKind = 'perp' | 'spot' | 'builder-perp';

export interface DiscoveredAsset {
  coin: string;
  displaySymbol: string;
  baseTicker: string;
  kind: AssetMarketKind;
  dexLabel: string;
  szDecimals: number;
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

export type TimeBasis = 'provider-native' | 'calendar-resampled';

export interface LiveCandle {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  trades: number;
  /** One or both activity fields were missing or invalid. A normalized zero is not proof of no trades. */
  activityUnknown?: boolean;
  isClosed: boolean;
  aggregatedFrom?: LiveTimeframe;
  /** False when the aggregate opening price was not observed in its opening constituent. */
  scheduledOpenObserved?: boolean;
  timeBasis?: TimeBasis;
  firstKnownTime?: number;
  isPartial?: boolean;
  /** Conflicting closed prices at this timestamp; never use as study evidence. */
  hasConflict?: boolean;
  hasGap?: boolean;
  gapBeforeMs?: number;
}

export interface SeriesDiscontinuity {
  prevOpenTime: number;
  prevCloseTime: number;
  nextOpenTime: number;
  expectedNextOpenTime: number;
  gapMs: number;
  gapDays: number;
  reason: string;
}

export interface SeriesContinuityReport {
  timeframe: LiveTimeframe;
  timeBasis: TimeBasis;
  feed: string;
  instrument: string;
  barCount: number;
  closedBarCount: number;
  gapCount: number;
  incompleteBarCount: number;
  conflictBarCount?: number;
  discontinuities: SeriesDiscontinuity[];
}

export type FeedConnectionStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'offline'
  | 'idle';

export type ChartVisualStyle = 'classic' | 'hollow' | 'bars';
export type ChartLabelScale = 'XS' | 'S' | 'M' | 'L';

export type RuleProvenanceKind = 'teacher-rule' | 'draft' | 'study-setting' | 'unresolved';

export interface RuleAttribution {
  ruleId: string;
  lecture: string;
  summary: string;
  kind: RuleProvenanceKind;
  grade?: string;
}

export interface CandleEvidence {
  role: string;
  closeTime?: number;
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  isClosed: boolean;
}

export type StructureScope = 'parent' | 'local';
export type StructureDirection = 'bullish' | 'bearish';

export interface StructurePointMark {
  id: string;
  scope: StructureScope;
  sourceTf: LiveTimeframe;
  direction: StructureDirection;
  sequenceId: number;
  pointKey: '1' | '2' | '3' | `3.${number}` | '3?' | 'A' | 'B' | 'C' | 'D' | 'E' | 'E?';
  label: string;
  price: number;
  extremeTime: number;
  extremeIdx: number;
  /** Earlier retracement close for an alternate pivot that only becomes P1 at the formation break. */
  pivotConfirmTime?: number;
  /** Close boundary when this point first becomes known in its structural role. */
  confirmTime: number | null;
  confirmCandleOpenTime?: number | null;
  confirmIdx: number | null;
  status: 'confirmed' | 'developing';
  isDoubleExtreme?: boolean;
  doubleExtremeRefPrice?: number;
  rawPrice?: number;
  rule: RuleAttribution;
  evidence: CandleEvidence[];
}

export interface StructureBoxZone {
  id: string;
  feed?: string;
  instrument?: string;
  timeBasis?: TimeBasis;
  kind: 'QML' | 'BRK';
  scope: StructureScope;
  sourceTf: LiveTimeframe;
  direction: StructureDirection;
  sourcePointLabel: string;
  sourceCandleTime: number;
  sourceCandleIdx: number;
  revealTime: number;
  revealIdx: number;
  top: number;
  bottom: number;
  ordinaryBounds?: { bottom: number; top: number };
  oversizedOverrideApplied?: boolean;
  endTime: number | null;
  endIdx: number | null;
  status: 'active' | 'tested' | 'historical';
  touchedAt?: number;
  invalidatedAt?: number;
  invalidationReason?: string;
  invalidationCandle?: CandleEvidence;
  rule: RuleAttribution;
  evidence: CandleEvidence[];
}

export interface DoubleReturnZone {
  id: string;
  sourceTf: LiveTimeframe;
  direction: StructureDirection;
  mssEventId: string;
  p3PointId: string;
  sourceCandleTime: number;
  sourceCandleIdx: number;
  revealTime: number;
  revealIdx: number;
  top: number;
  bottom: number;
  ordinaryBounds?: { bottom: number; top: number };
  bigCandleApplied: boolean;
  endTime: number | null;
  endIdx: number | null;
  status: 'active' | 'tested' | 'historical';
  touchedAt?: number;
  invalidatedAt?: number;
  invalidationReason?: string;
  invalidationCandle?: CandleEvidence;
  rule: RuleAttribution;
  evidence: CandleEvidence[];
}

/** Teaching records are deliberately separate from StructureBoxZone and model inputs.
 * The area's direction belongs to the source leg. The group's belongs to the shift. */
export type CourseReturnArea = Omit<DoubleReturnZone, 'p3PointId'> & {
  sourcePointId: string;
  sourceBoxId?: string;
  touchCandle?: CandleEvidence;
} & (
  | { kind: 'DBL'; sourcePointLabel: 'P3'; p3PointId: string }
  | { kind: 'QML'; sourcePointLabel: 'P1' | 'C'; p3PointId?: never }
  | { kind: 'BRK'; sourcePointLabel: 'P2' | 'D'; p3PointId?: never }
);

export interface CourseReturnGroup {
  id: string;
  mssEventId: string;
  sourceTf: LiveTimeframe;
  scope: 'parent';
  sourceSequenceId: number;
  direction: StructureDirection;
  revealTime: number;
  revealIdx: number;
  status: 'active' | 'tested' | 'historical' | 'pending' | 'handoff';
  areas: CourseReturnArea[];
  reason?: string;
  firstTouchAt?: number;
  replacementPointId?: string;
  expiredAt?: number;
  ambiguousAt?: number;
}

export interface FvgZone {
  id: string;
  sourceTf: LiveTimeframe;
  direction: StructureDirection;
  top: number;
  bottom: number;
  startTime: number;
  leftCandleTime: number;
  middleCandleTime: number;
  rightCandleTime: number;
  revealTime: number;
  revealIdx: number;
  endTime: number | null;
  endIdx: number | null;
  status: 'active' | 'tested' | 'historical';
  touchedAt?: number;
  invalidatedAt?: number;
  invalidationReason?: string;
  invalidationCandle?: CandleEvidence;
  rule: RuleAttribution;
  evidence: CandleEvidence[];
}

export interface StructureEventMark {
  id: string;
  kind: 'BOS' | 'MSS' | 'CHoCH' | 'FAILED_MSS' | 'SWEEP' | 'HANDOFF' | 'THREE_WAVE_IGNORE' | 'FIRST_VAR_VOID';
  scope: StructureScope;
  sourceTf: LiveTimeframe;
  direction: StructureDirection;
  label: string;
  price: number;
  time: number;
  /** Opening timestamp of the decision candle. Legacy BOS time is its close boundary. */
  candleOpenTime?: number;
  candleIdx: number;
  referenceTime?: number;
  markedReferencePrice?: number;
  confirmationTime?: number;
  fibOriginIdx?: number;
  fibOriginDeveloping?: boolean;
  sequenceId?: number;
  sourceSequenceId?: number;
  firstCloseTime?: number;
  secondCloseTime?: number;
  assumption?: string;
  rule: RuleAttribution;
  evidence: CandleEvidence[];
}

export interface MotherCandleBox {
  id: string;
  sourceTf: LiveTimeframe;
  direction: StructureDirection;
  openTime: number;
  candleIdx: number;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  cancelBoundaryPrice: number;
  qualifyBoundaryPrice: number;
  status: 'active' | 'qualified' | 'cancelled' | 'unresolved';
  /** Decision close boundary, including cancelled and unresolved outcomes. */
  resolvedAt?: number;
  resolutionNote?: string;
  /** Decision bar open, used to anchor the chart marker. */
  decisionCandleTime?: number;
  decisionClosePrice?: number;
  unresolvedSubcase?: 'a' | 'b';
  unresolvedReadings?: [string, string];
  formingNote?: string;
  rule: RuleAttribution;
  evidence: CandleEvidence[];
}

export interface LocalWaveState {
  status: 'none' | 'tracking' | 'three-wave-ignored' | 'first-variation-void' | 'handed-off';
  direction: StructureDirection;
  parentSequenceId: number;
  points: StructurePointMark[];
  handoffLevelC?: number;
  handoffLevelD?: number;
  handoffConfirmTime?: number;
  note: string;
}

export interface AutoFib {
  id: string;
  kind: 'FIB-02' | 'FIB-03' | 'FIB-06' | 'FIB-P3';
  /** Visualization only; must not modify setup confluence or targets. */
  displayOnly?: boolean;
  validUntil?: number;
  sourceTf: LiveTimeframe;
  scope: StructureScope;
  direction: StructureDirection;
  status: 'developing' | 'confirmed';
  historical: boolean;
  triggerTime: number;
  confirmedTime: number | null;
  anchors: { time: number; price: number }[];
  levels: { ratio: number; price: number }[];
}

export interface TimeframeStructureResult {
  history?: {
    start: number;
    referenceStart: number;
    origin?: number;
    version?: number;
    through: number;
    count: number;
    limited: boolean;
    edition: string;
    settings: string;
  };
  autoFibs?: AutoFib[];
  courseReturnGroups?: CourseReturnGroup[];
  /** Compatibility view of the P3 areas in courseReturnGroups. Render each only once. */
  courseDoubleReturns?: DoubleReturnZone[];
  fvgs?: FvgZone[];
  feed?: string;
  instrument?: string;
  timeBasis?: TimeBasis;
  timeframe: LiveTimeframe;
  candleCount: number;
  closedCandleCount: number;
  lastClosedTime?: number | null;
  parentDirection: StructureDirection | 'neutral';
  /** Current parent sequence, including a rolled 3.n acting as P1. */
  activeParentSequenceId?: number;
  /** One completed close beyond protected P2. This is not a confirmed event. */
  pendingMss?: {
    direction: StructureDirection;
    sourceTf: LiveTimeframe;
    price: number;
    referenceTime: number;
    firstCloseTime: number;
    firstCloseCandleOpenTime: number;
    closePrice: number;
    count: 1;
    required: 2;
  };
  activeParentP1: number | null;
  activeParentP2: number | null;
  activeParentP3: number | null;
  points: StructurePointMark[];
  boxes: StructureBoxZone[];
  events: StructureEventMark[];
  motherCandles: MotherCandleBox[];
  localWaves: LocalWaveState[];
  counts: {
    confirmedParentPoints: number;
    confirmedLocalPoints: number;
    confirmedTotalPoints: number;
    activeQml: number;
    activeBreaker: number;
    historicalBoxes: number;
    bos: number;
    mss: number;
    choch?: number;
    failedMss: number;
    sweeps: number;
    aePoints: number;
    handoffs: number;
  };
  emptyReason: string | null;
}

export type StudySignalModel = 'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M7' | 'M8';

export type StudySignalLifecycleState =
  | 'waiting-next-open'
  | 'active'
  | 'stopped'
  | 'completed'
  | 'ambiguous'
  | 'data-gap-unverified'
  | 'blocked'
  | 'spent';

export type StudyApprovalStatus =
  | 'approved'
  | 'provisional'
  | 'study-setting'
  | 'unresolved';

/** Stop provenance frozen at the trigger close. The next open can only supply the distance. */
export interface StudyStopEvidence {
  entrySourceId: string;
  sourceId: string;
  sourceKind: StructureBoxZone['kind'] | 'sweep';
  sourceTf: LiveTimeframe;
  scope: StructureScope;
  sourceTime: number;
  revealTime: number;
  touchedAt?: number;
  statusAtTrigger: 'untested' | 'first-touch' | 'tested' | 'sweep';
  distance: number | null;
  reviewReason?: string;
}

export interface StudyTradeSignal {
  id: string;
  model: StudySignalModel;
  modelTitle: string;
  direction: 'long' | 'short';
  timeframe: LiveTimeframe;
  timeBasis?: TimeBasis;
  htfContextTf: LiveTimeframe;
  /** Chart candle anchor. Only a verified next-open entry has an exact open time. */
  time: number;
  candleIdx: number;
  entryPrice: number;
  triggerCandleTime?: number;
  triggerConfirmedAt?: number;
  entryTiming?: 'touch' | 'next-open';
  entryZone: [number, number];
  stopLoss: number;
  stopEvidence?: StudyStopEvidence;
  tp1: number;
  /** UTC close boundary at which this exact TP1 anchor became known. */
  tp1ConfirmedAt?: number;
  tp1Label: string;
  tp2: number;
  tp2Label: string;
  riskReward: number | null;
  planStatus?: 'invalid' | 'watch';
  planReason?: string;
  lifecycleState?: StudySignalLifecycleState;
  lifecycleReason?: string;
  resolvedAt?: number;
  resolvedCandleTime?: number;
  expectedNextOpenTime?: number;
  ambiguousOrderReason?: string;
  approvalStatus?: StudyApprovalStatus;
  newsCaution: boolean;
  rule: RuleAttribution;
  evidence: CandleEvidence[];
  notes: string;
}

export interface CrossTfOverlayItem {
  chartLayer?: 'parent' | 'local' | 'bos' | 'mss' | 'choch' | 'sweep' | 'qml' | 'breaker';
  id: string;
  sourceTf: LiveTimeframe;
  category: 'point' | 'box' | 'event';
  label: string;
  time: number;
  /** Source close when this mark became known, independent of its chart anchor. */
  knownAt?: number;
  endTime?: number | null;
  price?: number;
  top?: number;
  bottom?: number;
  direction: StructureDirection;
  status?: 'active' | 'tested' | 'historical' | 'confirmed' | 'developing';
  rule: RuleAttribution;
  evidence: CandleEvidence[];
}

export type WhyMarkTarget =
  | { kind: 'point'; item: StructurePointMark }
  | { kind: 'box'; item: StructureBoxZone }
  | { kind: 'doubleReturn'; item: DoubleReturnZone }
  | { kind: 'returnArea'; item: CourseReturnArea }
  | { kind: 'fvg'; item: FvgZone }
  | { kind: 'event'; item: StructureEventMark }
  | { kind: 'signal'; item: StudyTradeSignal }
  | { kind: 'mother'; item: MotherCandleBox };

export type ChochDetectorMode = 'unselected' | 'assume-one-close' | 'assume-two-close';

export interface LiveStudySettings {
  pipSizes?: Record<string, number>;
  stopBufferPips?: number;
  /** L03 codebook OR rules vs strict 2-candle only (study setting) */
  rtRuleMode: 'codebook-l03' | 'two-candle-only';
  /** OQ-01: Inside Bar Mother Candle opposite cancellation boundary */
  motherCancelBoundary: 'open' | 'extreme-wick';
  /** L03 Mother candle unresolved (b) invalidates option (default false) */
  bInvalidates: boolean;
  /** Study setting: box stops on later closed candle strictly beyond far edge (default true) */
  boxInvalidation: boolean;
  /** OQ-02: Strict < / > vs <= / >= on exact boundary equality */
  equalBoundaryCounts: boolean;
  /** L17 (09:09-09:22): Wick > 2x body ignored for MARKED PRICES only (default ON) */
  wickFilterEnabled: boolean;
  wickMaxMultipleOfBody: number;
  /** OQ (L17): H1 level entry rule */
  h1LevelEntryRule: 'm3-mss' | 'next-candle';
  /** OQ (L10): First take profit priority */
  firstTpRule: 'h4-p3' | 'h1-area';
  /** OQ (L10): MSS minimum timeframe confirmation */
  mssTimeframeRule: 'm5-min' | 'marking-tf';
  /** Decision #12 / §5.6: Own CHoCH detector mode (default 'unselected') */
  chochDetector?: ChochDetectorMode;
  /** Decision #9 / §5.4: Optional conventional two-matching-wicks detector (default OFF) */
  doubleTopTwoWickDetector?: boolean;
  /** OQ (Unresolved): Cancel HTF bias on 1 vs 2 H4 closes */
  htfCancelCloses: 1 | 2;
  /** Optional 2x 20-bar average-body close-to-wick zone narrowing heuristic (research assumption, not stated teacher rule) */
  oversizedZoneOverride?: boolean;
  /** L18: News filter window toggle (user setting) */
  newsFilterEnabled: boolean;
  newsCooldownMinutes: number;
}

export type LiveDisplayMode =
  | 'clean-chart'
  | 'core-structure'
  | 'teacher-marking'
  | 'setup-analysis'
  | 'full-research';

export interface LiveOverlayVisibility {
  step2CheckMode: boolean;
  showParent123: boolean;
  showLocalAE: boolean;
  showQmlBoxes: boolean;
  showBreakerBoxes: boolean;
  showHistoricalBoxes: boolean;
  showBos: boolean;
  showMss: boolean;
  showSweepsAndFailedMss: boolean;
  showMotherCandles: boolean;
  showCrossTfOverlays: boolean;
  crossTfSources: LiveTimeframe[];
  showSignals: boolean;
  showFibs: boolean;
}

export interface LiveChartSettings {
  visualStyle: ChartVisualStyle;
  labelScale: ChartLabelScale;
  showVolume: boolean;
  showClosedVsFormingBadge: boolean;
  showUtcTimestamps: boolean;
  soundAlerts: boolean;
  browserAlerts: boolean;
}

export interface LiveToastNotification {
  id: string;
  sourceTf: LiveTimeframe;
  title: string;
  detail: string;
  ruleId: string;
  tone: 'bull' | 'bear' | 'neutral';
  createdAt: number;
}
