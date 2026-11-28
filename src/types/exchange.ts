import type {
  EvidenceStatus,
  MarkingPointSlot,
  PointMarking,
  RuleReviewState,
} from './study';

export type CoursePackSourceType =
  | 'teacher-example'
  | 'translated-paraphrase'
  | 'operator-interpretation'
  | 'research-hypothesis';

export interface CoursePackRecording {
  recordingId: string;
  name: string;
  durationSeconds?: number;
  durationLabel?: string;
}

export interface CoursePackTopicRef {
  topicId: string;
  title: string;
  timestamp: string;
  seconds: number | null;
  timestampVerified: boolean;
  recordingId?: string;
  recordingName?: string;
  linkedRuleId?: string;
}

export interface CoursePackLecture {
  lectureNumber: number;
  lectureCode: string;
  title: string;
  titleVerified: boolean;
  status: 'imported' | 'pending';
  recordings: CoursePackRecording[];
  studyTopics: CoursePackTopicRef[];
}

export interface CoursePackRuleExample {
  exampleId: string;
  title: string;
  timestamp: string;
  seconds: number | null;
  timestampVerified: boolean;
  recordingId?: string;
  recordingName?: string;
  summary: string;
}

export interface CoursePackRuleQuestion {
  questionId: string;
  title: string;
  question: string;
  status: 'unresolved' | 'resolved';
  timestamp: string;
  recordingId?: string;
}

export interface CoursePackRule {
  ruleId: string;
  ruleVersion: number;
  lectureNumber: number;
  lectureCode: string;
  recordingId?: string;
  recordingName?: string;
  topic: string;
  title: string;
  teacherTerminology: string[];
  sourceType: CoursePackSourceType;
  approvalState: RuleReviewState;
  approvedAt?: string;
  approvedWording?: string;
  timestamp: string;
  seconds: number | null;
  timestampVerified: boolean;
  conditions: string;
  invalidation: string;
  timeframeApplicability: string[];
  extremeCandleRef?: string;
  confirmationCandleRef?: string;
  examples: CoursePackRuleExample[];
  exceptions: string[];
  unresolvedQuestions: CoursePackRuleQuestion[];
  disputedOrResearchNote?: string;
}

export interface CoursePackSbtModelEntry {
  modelNumber: number;
  modelName: string;
  verificationStatus: 'verified-in-course' | 'partial-reference' | 'unverified-pending-import';
  lectureRefs: string[];
  notes: string;
}

export interface CoursePackOpenQuestion {
  id: string;
  lectureNumber: number;
  lectureCode: string;
  recordingId?: string;
  timestamp: string;
  title: string;
  question: string;
  whyItMatters: string;
  status: 'unresolved' | 'resolved';
  resolutionWording: string;
  linkedRuleId?: string;
}

export interface CoursePackV1 {
  schemaVersion: 'course-pack.v1';
  packId: string;
  packVersion: number;
  publishedAt: string;
  course: string;
  sourceApp: 'ms-trader-study-desk';
  includesUnapprovedDrafts: boolean;
  scopeLabel: string;
  approvedRuleCount: number;
  totalRuleCount: number;
  lectures: CoursePackLecture[];
  rules: CoursePackRule[];
  sbtModels: CoursePackSbtModelEntry[];
  openQuestions: CoursePackOpenQuestion[];
}

export interface CoursePackHistoryEntry {
  packId: string;
  packVersion: number;
  publishedAt: string;
  scopeLabel: string;
  approvedRuleCount: number;
  ruleIds: string[];
  packSnapshot: CoursePackV1;
}

export interface ChartMomentCandle {
  timeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  isClosed: boolean;
  isForming?: boolean;
}

export type ChartMomentMarkKind =
  | '1'
  | '2'
  | '3'
  | 'A'
  | 'B'
  | 'C'
  | 'BOS'
  | 'CHoCH'
  | 'MSS'
  | 'SWEEP'
  | 'FVG'
  | 'OB'
  | 'BREAKER'
  | 'FIB'
  | 'SESSION'
  | 'OTHER';

export interface ChartMomentMark {
  id: string;
  kind: ChartMomentMarkKind;
  label: string;
  candleTimeUtc: string;
  extremeCandleTimeUtc?: string;
  confirmationCandleTimeUtc?: string;
  price: number;
  timeframe: string;
  parentContext?: string;
  ruleId?: string;
  ruleVersion?: number;
  evidenceText?: string;
}

export interface ChartMomentTimeframeData {
  timeframe: string;
  derived?: boolean;
  visibleCandles: ChartMomentCandle[];
  futureCandles?: ChartMomentCandle[];
  observedMarks: ChartMomentMark[];
}

export interface ChartMomentFibAnchor {
  instrument: string;
  timeframe: string;
  anchor0Price: number;
  anchor0TimeUtc: string;
  anchor1Price: number;
  anchor1TimeUtc: string;
  extension1618Price?: number;
  mode: 'continuation-retracement' | 'shift-retracement' | 'measured-extension';
  exampleId?: string;
}

export interface ChartMomentPlan {
  direction: 'long' | 'short' | 'wait';
  status: 'WAIT' | 'CONFIRMED' | 'FILLED';
  planningReferencePrice?: number;
  entryPrice?: number;
  stopPrice?: number;
  tp1Price?: number;
  runnerTargetPrice?: number;
  opposingReferencePrice?: number;
  fibAnchors?: ChartMomentFibAnchor;
  notes?: string;
}

export interface ChartMomentInstrument {
  symbol: string;
  displayName: string;
  assetClass: 'commodities' | 'fx' | 'crypto' | 'equities' | 'other';
  venue: string;
  quoteCurrency: string;
  tickSize?: number;
  contractSize?: number;
  productType?: 'spot' | 'perpetual' | 'cfd' | 'equity' | 'proxy';
}

export interface ChartMomentV1 {
  schemaVersion: 'chart-moment.v1';
  snapshotId: string;
  capturedAt: string;
  sourceApp: 'trady-la-desk' | 'zeela' | 'study-desk-sample';
  provider: string;
  instrument: ChartMomentInstrument;
  timezone: string;
  decisionTimeUtc: string;
  primaryTimeframe: string;
  timeframes: Record<string, ChartMomentTimeframeData>;
  candidatePlan?: ChartMomentPlan;
  linkedCoursePackId?: string;
  linkedRuleIds?: Array<{ ruleId: string; ruleVersion: number }>;
  linkedLectureNumber?: number;
  linkedCardId?: string;
  linkedRecordingId?: string;
  linkedRecordingName?: string;
  linkedTimestamp?: string;
  operatorQuestion: string;
}

export interface ChartMomentSanityIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category:
    | 'wait-label'
    | 'target-direction'
    | 'fib-anchor'
    | 'lesson-match'
    | 'credential-stripped'
    | 'quote-freshness';
  title: string;
  detail: string;
}

export interface ImportedChartMomentRecord {
  snapshotId: string;
  importedAt: string;
  moment: ChartMomentV1;
  strippedSensitiveKeys: string[];
  operatorNotes: string;
  futureRevealed: boolean;
  scannerRevealed: boolean;
  userBlindMarks: Record<MarkingPointSlot, PointMarking>;
  pinnedLesson?: {
    lectureNumber: number;
    cardId: string;
    label: string;
  };
  linkedOpenQuestionIds: string[];
}

export interface TeachingSessionDiff {
  id: string;
  lectureNumber: number;
  lectureCode: string;
  sessionTitle: string;
  targetRuleId: string;
  targetRuleTitle: string;
  relation: 'clarifies' | 'contradicts' | 'new-rule';
  summary: string;
  sourceTimestamp: string;
  reviewed: boolean;
}

export interface MarketSessionWindow {
  id: 'sydney' | 'tokyo' | 'london' | 'new-york' | 'london-ny-overlap' | 'us-equities';
  name: string;
  shortLabel: string;
  openUtcHour: number;
  openUtcMinute: number;
  closeUtcHour: number;
  closeUtcMinute: number;
  isOpen: boolean;
  nextTransitionLabel: string;
  assetFocus: string;
  courseRelevance: string;
}

export interface DeepLinkTarget {
  view?: 'deep-study' | 'quick-review' | 'chart-moments' | 'market-sessions' | 'ask-course';
  lectureNumber?: number;
  recordingName?: string;
  recordingId?: string;
  timestamp?: string;
  seconds?: number;
  cardId?: string;
  ruleId?: string;
  returnUrl?: string;
  fromApp?: string;
}
