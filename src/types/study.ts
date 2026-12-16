export type EvidenceStatus =
  | 'teacher-stated'
  | 'our-interpretation'
  | 'unresolved';

export type RuleReviewState = 'draft' | 'in-review' | 'approved';

import type {
  CoursePackHistoryEntry,
  ImportedChartMomentRecord,
  TeachingSessionDiff,
} from './exchange';

export type WorkspaceView =
  | 'home'
  | 'deep-study'
  | 'quick-review'
  | 'chart-moments'
  | 'live-marking'
  | 'market-sessions'
  | 'open-questions'
  | 'search-glossary'
  | 'ask-course';

export type LectureStatus = 'imported' | 'pending';

export interface CandlePoint {
  id: string;
  label?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  isFutureInQuiz?: boolean;
  isReference?: boolean;
  isForming?: boolean;
  annotation?: string;
}

export interface ChartLevelLine {
  id: string;
  price: number;
  label: string;
  style: 'solid' | 'dashed';
  tone: 'teal' | 'amber' | 'neutral';
  hideInQuiz?: boolean;
}

export interface ChartAnnotationBadge {
  candleId: string;
  text: string;
  position: 'above' | 'below';
  hideInQuiz?: boolean;
}

export interface CandleDiagramSpec {
  id: string;
  title: string;
  subtitle: string;
  timeframeLabel: string;
  candles: CandlePoint[];
  levels: ChartLevelLine[];
  annotations: ChartAnnotationBadge[];
  quizPromptQuestion?: string;
}

export type SourceProvenanceCategory =
  | 'original-frame'
  | 'translated-notes'
  | 'handwritten-annotation';

export type ComparisonOutcome =
  | 'qualifies'
  | 'unconfirmed'
  | 'cancelled'
  | 'fails';

export interface ComparisonPanelStep {
  stepNumber: number;
  candles: CandlePoint[];
  levels: ChartLevelLine[];
  annotations: ChartAnnotationBadge[];
  pendingHint: string;
}

export interface ComparisonPanelSpec {
  id: string;
  label: string;
  timestamp: string;
  outcome: ComparisonOutcome;
  outcomeLabel: string;
  outcomeDetail: string;
  comparisonLevelLabel: string;
  sourceBasis: string;
  stepSnapshots: ComparisonPanelStep[];
}

export interface ComparisonTimelineStep {
  stepNumber: number;
  label: string;
  summary: string;
  decisionCandleClosed: boolean;
}

export interface SideBySideComparisonSpec {
  title: string;
  ruleId: string;
  openQuestionId?: string;
  openQuestionNote: string;
  steps: ComparisonTimelineStep[];
  panels: [ComparisonPanelSpec, ComparisonPanelSpec];
}

export interface QuizOption {
  id: string;
  label: string;
  isCorrect: boolean;
  feedback: string;
}

export interface ReplayQuizSpec {
  id: string;
  ruleId: string;
  cardId: string;
  pauseTimestamp: string;
  revealTimestamp: string;
  revealEndTimestamp?: string;
  promptQuestion: string;
  visibleNowSummary: string;
  options: QuizOption[];
  teacherExplanation: string;
  afterRevealLesson: string;
}

export interface TeachingMoment {
  id: string;
  timestamp: string;
  timestampVerified?: boolean;
  recordingName?: string;
  label: string;
  summary?: string;
  parentTopicId?: string;
}

export interface TopicCard {
  id: string;
  lectureNumber: number;
  indexNumber: number;
  totalInLecture: number;
  title: string;
  timestamp: string;
  timestampVerified?: boolean;
  recordingName?: string;
  endTimestamp?: string;
  watchExampleTimestamp?: string;
  shortExplanation: string;
  replayCheckPrompt: string;
  visibleNow: string;
  waitingFor: string;
  invalidation: string;
  linkedRuleId: string;
  diagram: CandleDiagramSpec;
  comparisonExamples?: SideBySideComparisonSpec;
  imagePath?: string;
  customImageUrl?: string;
  customImageName?: string;
  moments?: TeachingMoment[];
  quiz?: ReplayQuizSpec;
}

export interface ApprovedRuleSnapshot {
  version: number;
  approvedWording: string;
  observableCondition: string;
  invalidation: string;
  sourceTimestamp: string;
  approvedAt: string;
  evidenceStatus: EvidenceStatus;
  extremeCandleRef?: string;
  confirmationCandleRef?: string;
}

export interface StudyRule {
  id: string;
  lectureNumber: number;
  timestamp: string;
  timestampVerified?: boolean;
  recordingName?: string;
  title: string;
  plainMeaning: string;
  observableCondition: string;
  invalidation: string;
  evidenceStatus: EvidenceStatus;
  reviewState: RuleReviewState;
  version: number;
  teacherStatement: string;
  teacherStatementSource: 'verified-quote' | 'translated-paraphrase';
  quotationVerified?: boolean;
  aiInterpretation: string;
  approvedWording: string;
  approvedForCodebook: boolean;
  approvedAt?: string;
  approvedSnapshot?: ApprovedRuleSnapshot;
  extremeCandleRef?: string;
  confirmationCandleRef?: string;
  relatedTopicCardId?: string;
  userEditedAt?: string;
}

export interface ConflictClipSide {
  lectureNumber: number;
  lectureTitle: string;
  timestamp: string;
  ruleOrNoteLabel: string;
  excerpt: string;
  interpretation: string;
}

export interface OpenQuestion {
  id: string;
  lectureNumber: number;
  timestamp: string;
  recordingName?: string;
  title: string;
  question: string;
  whyItMatters: string;
  status: 'unresolved' | 'resolved';
  resolutionWording: string;
  linkedRuleId?: string;
  comparison?: {
    left: ConflictClipSide;
    right: ConflictClipSide;
  };
}

export interface GlossaryTerm {
  id: string;
  term: string;
  shortTag: string;
  lectureNumber: number;
  timestamp: string;
  definition: string;
  distinctionNote: string;
}

export interface TranslationLine {
  timestamp: string;
  text: string;
  recordingName?: string;
  partLabel?: string;
  timestampVerified?: boolean;
}

export type ImportFileDisposition = 'recognized' | 'skipped' | 'rejected' | 'ignored';

export interface ImportedFileAuditEntry {
  fileName: string;
  relativePath: string;
  disposition: ImportFileDisposition;
  assignedRole: string;
  reason: string;
}

export interface FileRecognitionStatus {
  video: 'present' | 'missing';
  detailedNotes: 'present' | 'missing';
  translationDraft: 'present' | 'missing';
  topicImages: 'present' | 'missing-optional';
  pdfGuide: 'present' | 'missing-optional';
  studyIndex?: 'present' | 'missing' | 'missing-optional';
}

export interface RecordingAsset {
  id: string;
  name: string;
  url: string;
  relativePath?: string;
  durationSeconds?: number;
  durationLabel?: string;
}

export interface ImportReloadVerification {
  checkedAt: string;
  allSavedFilesOpenable: boolean;
  verifiedVideoCount: number;
  expectedVideoCount: number;
  verifiedImageCount: number;
  expectedImageCount: number;
  verifiedPdf: boolean;
  expectedPdf: boolean;
  missingFiles: string[];
  note: string;
}

export interface ImportedAssetSummary {
  videoName?: string;
  videoUrl?: string;
  recordings?: RecordingAsset[];
  pdfName?: string;
  pdfUrl?: string;
  topicImages: Array<{ name: string; url: string; path?: string }>;
  detailedNotesName?: string;
  translationDraftName?: string;
  translationDraftRaw?: string;
  translationDraftVerified?: boolean;
  studyIndexName?: string;
  studyIndexRaw?: string;
  expectedVideoNames?: string[];
  expectedImageNames?: string[];
  expectedPdfName?: string;
  reloadVerification?: ImportReloadVerification;
  importedAt: string;
  sourceLabel: string;
  recognition?: FileRecognitionStatus;
  fileAudit?: ImportedFileAuditEntry[];
}

export type ReferenceCollectionId = 'plan-z' | 'shared-course';

export interface ReferenceCollectionFileRecord {
  name: string;
  relativePath: string;
  kind: 'image' | 'pdf' | 'text';
  url?: string;
  textContent?: string;
  reopenStatus?: 'verified' | 'missing-blob' | 'text-saved';
}

export interface ReferenceCollectionRecord {
  id: ReferenceCollectionId;
  title: string;
  description: string;
  importedAt: string;
  sourceLabel: string;
  files: ReferenceCollectionFileRecord[];
  fileAudit: ImportedFileAuditEntry[];
}

export interface LectureRecord {
  lectureNumber: number;
  code: string;
  title: string;
  titleVerified: boolean;
  subtitle: string;
  status: LectureStatus;
  durationSeconds?: number;
  durationLabel?: string;
  assets: ImportedAssetSummary;
  detailedNotesRaw: string;
  translationDraftTitle: string;
  translationLines: TranslationLine[];
  topicCards: TopicCard[];
  moments?: TeachingMoment[];
}

export interface VerifiedLectureTopicMeta {
  timestamp: string;
  endTimestamp?: string;
  title: string;
  summary: string;
  keywords?: string[];
}

export interface VerifiedLectureMetadata {
  lectureNumber: number;
  title?: string;
  topics: VerifiedLectureTopicMeta[];
  moments?: Array<{
    timestamp: string;
    label: string;
    summary?: string;
  }>;
}

export interface StudyProgressState {
  lastView: WorkspaceView;
  lastStudyMode: 'deep-study' | 'quick-review';
  lastLectureNumber: number;
  lastCardId: string;
  lastRuleId: string;
  lastVideoSeconds: number;
  lastRecordingName?: string;
  completedCardIds: string[];
  completedQuizIds: string[];
  personalNotesByLecture: Record<number, string>;
}

export type MarkingPointSlot = '1' | '2' | '3';

export type MarkingDecisionStatus = 'marked' | 'unconfirmed';

export interface PointMarking {
  slot: MarkingPointSlot;
  status: MarkingDecisionStatus;
  candleId?: string;
  xPct?: number;
  yPct?: number;
  label?: string;
}

export interface MarkingComparisonSide {
  source: 'user' | 'bot' | 'teacher';
  points: Record<MarkingPointSlot, PointMarking | null>;
  summary?: string;
  ruleId?: string;
  timeframeLabel?: string;
  lectureNumber?: number;
  timestamp?: string;
  pivotCandle?: string;
  confirmationCandle?: string;
  referenceImageUrl?: string;
  referenceImageName?: string;
  verifiedLabel?: string;
}

export interface MarkingAttempt {
  id: string;
  lectureNumber: number;
  cardId: string;
  cardTitle: string;
  ruleId: string;
  ruleVersion: number;
  referenceKeyVersion: number;
  decisionTimestamp: string;
  surfaceMode: 'diagram' | 'still-frame';
  isDemoFixture: boolean;
  submittedAt: string;
  userPoints: Record<MarkingPointSlot, PointMarking>;
  botSnapshot?: MarkingComparisonSide;
  teacherSnapshot?: MarkingComparisonSide;
  firstDisagreement?: {
    slot: MarkingPointSlot | 'none';
    comparedAgainst: 'teacher' | 'bot' | 'none';
    summary: string;
  };
  linkedOpenQuestionId?: string;
  stillFrameLabel?: string;
}

export interface StudyDeskState {
  lectures: LectureRecord[];
  rules: StudyRule[];
  openQuestions: OpenQuestion[];
  glossary: GlossaryTerm[];
  progress: StudyProgressState;
  referenceCollections?: ReferenceCollectionRecord[];
  markingAttempts?: MarkingAttempt[];
  tutorHistory?: TutorTurn[];
  coursePackHistory?: CoursePackHistoryEntry[];
  chartMoments?: ImportedChartMomentRecord[];
  teachingSessionDiffs?: TeachingSessionDiff[];
}

export interface CodebookExportEntry {
  id: string;
  lectureNumber: number;
  timestamp: string;
  version: number;
  approvedAt: string;
  title: string;
  approvedWording: string;
  observableCondition: string;
  invalidation: string;
  evidenceStatus: EvidenceStatus;
  extremeCandleRef?: string;
  confirmationCandleRef?: string;
}

export interface CodebookExportDocument {
  schemaVersion: string;
  course: string;
  exportedAt: string;
  approvedRuleCount: number;
  rules: CodebookExportEntry[];
}

export interface SearchResultItem {
  recordingName?: string;
  timestampVerified?: boolean;
  id: string;
  kind: 'rule' | 'card' | 'glossary' | 'question' | 'notes' | 'translation';
  lectureNumber: number;
  timestamp: string;
  title: string;
  snippet: string;
  targetCardId?: string;
  targetRuleId?: string;
}

export interface StudyIndexCardInput {
  id: string;
  title: string;
  timestamp: string;
  timestampVerified?: boolean;
  seconds?: number;
  startSeconds?: number;
  recordingName?: string;
  endTimestamp?: string;
  endSeconds?: number;
  watchExampleTimestamp?: string;
  watchExampleSeconds?: number;
  imagePath?: string;
  shortExplanation?: string;
  summary?: string;
  plainMeaning?: string;
  replayCheckPrompt?: string;
  visibleNow?: string;
  waitingFor?: string;
  invalidation?: string;
  linkedRuleId?: string;
  moments?: Array<{
    id?: string;
    timestamp: string;
    timestampVerified?: boolean;
    seconds?: number;
    recordingName?: string;
    label: string;
    summary?: string;
  }>;
  quiz?: ReplayQuizSpec;
}

export interface StudyIndexDocument {
  lectureNumber?: number;
  lectureCode?: string;
  title?: string;
  subtitle?: string;
  durationSeconds?: number;
  durationLabel?: string;
  recordings?: Array<{
    id?: string;
    name: string;
    durationSeconds?: number;
    durationLabel?: string;
  }>;
  topicCards: StudyIndexCardInput[];
  moments?: Array<{
    id?: string;
    timestamp: string;
    timestampVerified?: boolean;
    seconds?: number;
    recordingName?: string;
    label: string;
    summary?: string;
    parentTopicId?: string;
  }>;
  rules?: Array<
    Partial<StudyRule> & {
      id?: string;
      title?: string;
      timestamp?: string;
      seconds?: number;
      recordingName?: string;
    }
  >;
}

export type TextImportRoleChoice = 'transcript' | 'notes' | 'skip';

export interface CandidateTextFileEntry {
  file: File;
  fileName: string;
  relativePath: string;
  assignedRole: TextImportRoleChoice;
  autoReason: string;
}

export interface ClassifiedFolderImport {
  targetCollection?: 'lecture' | ReferenceCollectionId;
  detectedLectureNumber: number | null;
  detectedLectureTitle: string | null;
  videoFile: File | null;
  videoFiles: File[];
  pdfFile: File | null;
  pdfFiles?: File[];
  topicImageFiles: File[];
  contactSheetFiles?: File[];
  detailedNotesFile: File | null;
  translationDraftFile: File | null;
  studyIndexFile: File | null;
  candidateTextFiles?: CandidateTextFileEntry[];
  unsupportedSubtitleFiles?: Array<{
    name: string;
    relativePath: string;
    ext: string;
    reason: string;
  }>;
  unrecognizedFiles: File[];
  fileAudit: ImportedFileAuditEntry[];
}

export type TutorSourceType =
  | 'teacher-example'
  | 'translated-paraphrase'
  | 'our-interpretation'
  | 'research-rule'
  | 'unresolved-boundary';

export type TutorEvidenceLayer =
  | 'course-seed'
  | 'imported-transcript'
  | 'imported-notes'
  | 'visual-frame'
  | 'reference-collection';

export interface AskCourseSourceAudit {
  suppliedTextSources: Array<{
    lectureCode: string;
    fileName: string;
    kind: 'imported-transcript' | 'imported-notes' | 'course-seed' | 'reference-text';
    detail: string;
  }>;
  browserOnlyMedia: Array<{
    lectureCode: string;
    fileName: string;
    kind: 'image' | 'pdf' | 'video';
    howToInspect: string;
  }>;
  missingSources: Array<{
    lectureCode: string;
    label: string;
    whereToAttach: string;
  }>;
}

export interface LectureCoverageItem {
  lectureNumber: number;
  code: string;
  title: string;
  titleVerified: boolean;
  status: LectureStatus;
  coverageLevel: 'full' | 'partial' | 'none';
  hasVideo: boolean;
  recordings: Array<{ name: string; durationLabel?: string }>;
  hasNotes: boolean;
  notesCharCount: number;
  hasTranslationDraft: boolean;
  translationDraftVerified: boolean;
  translationLineCount: number;
  hasStudyIndex: boolean;
  topicCardCount: number;
  topicImageCount: number;
  hasPdfGuide: boolean;
  recognizedFilesCount: number;
  rejectedFilesCount: number;
  missingItems: string[];
}

export interface CourseCoverageReport {
  lectures: LectureCoverageItem[];
  importedCount: number;
  fullCount: number;
  partialCount: number;
  lecturesWithVideo: number;
  lecturesWithNotes: number;
  lecturesWithTranscripts: number;
  lecturesWithIndex: number;
  lecturesWithImages: number;
  lecturesWithPdf: number;
}

export interface TutorCitation {
  id: string;
  kind: 'video' | 'figure' | 'pdf' | 'rule' | 'question' | 'glossary' | 'notes';
  lectureNumber: number;
  lectureCode: string;
  lectureTitle: string;
  title: string;
  excerpt: string;
  sourceType: TutorSourceType;
  evidenceSourceKind?: TutorEvidenceLayer;
  sourceFileName?: string;
  partLabel?: string;
  ruleId?: string;
  ruleReviewState?: RuleReviewState;
  cardId?: string;
  recordingName?: string;
  timestamp?: string;
  timestampVerified: boolean;
  figureName?: string;
  figureUrl?: string;
  pdfName?: string;
  pdfUrl?: string;
  matchScore: number;
}

export interface TutorChartBreakdown {
  mainIdeaTimeframe?: string;
  entryTimeframe?: string;
  firstPointToMark?: string;
  visibleAtSelectedCandle?: string;
  confirmationAndInvalidation?: string;
  stopAndNextObjective?: string;
  verificationSource?: string;
}

export interface TutorQuestionSuggestion {
  title: string;
  question: string;
  whyItMatters: string;
  lectureNumber: number;
  timestamp: string;
  recordingName?: string;
  linkedRuleId?: string;
}

export interface TutorTurn {
  id: string;
  askedAt: string;
  question: string;
  contextLectureNumber: number;
  contextCardId?: string;
  contextRecordingName?: string;
  replayMasked: boolean;
  mode: 'gemini' | 'evidence-fallback';
  serviceNote?: string;
  plainAnswer: string;
  chartBreakdown?: TutorChartBreakdown;
  glossaryNotes: Array<{ term: string; explanation: string }>;
  epistemicNotes: string[];
  coverageGaps: string[];
  sourceAudit?: AskCourseSourceAudit;
  citations: TutorCitation[];
  suggestedOpenQuestion?: TutorQuestionSuggestion;
  savedOpenQuestionId?: string;
}
