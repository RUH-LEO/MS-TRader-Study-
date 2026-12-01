import type {
  AskCourseSourceAudit,
  CourseCoverageReport,
  LectureCoverageItem,
  LectureRecord,
  OpenQuestion,
  StudyDeskState,
  StudyRule,
  TopicCard,
  TutorChartBreakdown,
  TutorCitation,
  TutorEvidenceLayer,
  TutorQuestionSuggestion,
  TutorSourceType,
  TutorTurn,
} from '../types/study';
import { getDiagramVisibleCandles } from './markingLogic';
import { formatTimestamp, parseTimestampSeconds } from './studyLogic';

export interface TutorQueryContext {
  activeLectureNumber: number;
  activeCardId?: string;
  activeRecordingName?: string;
  replayMasked?: boolean;
  quizPausedAt?: string;
  markingPausedAt?: string;
}

export interface NormalizedTutorQuery {
  raw: string;
  normalizedText: string;
  tokens: string[];
  expandedTerms: string[];
  mentionedLectures: number[];
  mentionedTimeframes: string[];
  isWhyWaitQuestion: boolean;
  isPoint2Question: boolean;
  isChartQuestion: boolean;
  wantsDeepWalkthrough: boolean;
  refersToCurrentChart: boolean;
  asksAboutBreakerConflict: boolean;
  asksAboutModel7: boolean;
  asksAboutFibonacci: boolean;
  asksAboutTradeManagement: boolean;
  asksAboutFiveMoves: boolean;
  asksAboutHtfContext: boolean;
  asksAboutLtfConfirm: boolean;
  asksAboutObjectiveRoom: boolean;
}

export interface RetrievedCourseEvidence {
  normalizedQuery: NormalizedTutorQuery;
  coverage: CourseCoverageReport;
  citations: TutorCitation[];
  glossaryNotes: Array<{ term: string; explanation: string }>;
  epistemicNotes: string[];
  coverageGaps: string[];
  visibleChartSummary?: string;
  suggestedOpenQuestion?: TutorQuestionSuggestion;
  ruleStatesSummary: Array<{
    id: string;
    lectureNumber: number;
    reviewState: StudyRule['reviewState'];
    evidenceStatus: StudyRule['evidenceStatus'];
  }>;
}

const SHORTHAND_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bbreaker\s*bloks?\b/gi, 'breaker block'],
  [/\bbreker\s*blocks?\b/gi, 'breaker block'],
  [/\bbreker\b/gi, 'breaker'],
  [/\bblok\b/gi, 'block'],
  [/\bsweebs?\b/gi, 'sweep'],
  [/\bswips?\b/gi, 'sweep'],
  [/\bliq(?:uidity)?\s*swee[bp]s?\b/gi, 'liquidity sweep'],
  [/\b1\s*[-–/]\s*2\s*[-–/]\s*3\b|\b1\s+2\s+3\b|\b123\b/gi, '1-2-3 ici sequence'],
  [/\bfive\s+moves?\b|\b5\s+moves?\b|\bfive\s+waves?\b|\b5\s+waves?\b/gi, '5 moves five-wave wave c'],
  [/\bfibs?\b|\bfibo\b/gi, 'fibonacci'],
  [/\btp\s*1\b|\btp1\b/gi, 'tp1 target take profit'],
  [/\bbe\b|\bbreak[\s-]?even\b/gi, 'breakeven stop'],
  [/\bbos\b/gi, 'break of structure close'],
  [/\bmss\b|\bchoch\b/gi, 'market structure shift two-close'],
  [/\bfvg\b/gi, 'fair value gap imbalance'],
  [/\bmc\b/gi, 'mother candle'],
  [/\bib\b/gi, 'inside bar'],
  [/\bhtf\b/gi, 'higher timeframe h4 h1'],
  [/\bltf\b/gi, 'lower timeframe m5 m1'],
  [/\bbb\b/gi, 'breaker block'],
  [/\bback[\s-]?test\b/gi, 'backtest research'],
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'then',
  'what', 'will', 'have', 'has', 'had', 'your', 'you', 'they', 'them', 'their',
  'about', 'here', 'there', 'also', 'only', 'just', 'like', 'very', 'much',
  'some', 'more', 'most', 'does', 'done', 'been', 'were', 'was', 'are', 'is',
  'which', 'where', 'while', 'after', 'before', 'because', 'can', 'not',
  'how', 'why', 'who', 'should', 'could', 'would', 'mean', 'explain', 'tell',
  'please', 'help', 'course', 'teacher', 'lecture',
]);

function stemToken(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
    return word.slice(0, -1);
  }
  return word;
}

export function normalizeCourseQuery(rawQuery: string): NormalizedTutorQuery {
  const trimmed = rawQuery.trim();
  let expanded = trimmed;
  for (const [pattern, replacement] of SHORTHAND_REPLACEMENTS) {
    expanded = expanded.replace(pattern, ` ${replacement} `);
  }
  expanded = expanded.replace(/\s+/g, ' ').trim();

  const lower = expanded.toLowerCase();

  const mentionedLectures = new Set<number>();
  for (const m of trimmed.matchAll(/\b(?:lecture|lec|l)\s*0?(\d{1,2})\b/gi)) {
    const num = Number.parseInt(m[1], 10);
    if (num >= 1 && num <= 18) mentionedLectures.add(num);
  }

  const mentionedTimeframes = Array.from(
    new Set(
      Array.from(
        trimmed.matchAll(/\b(m1|m5|m15|m30|h1|h4|d1|daily|weekly)\b/gi),
      ).map((m) => m[1].toUpperCase()),
    ),
  );

  const rawTokens = Array.from(lower.matchAll(/[a-z0-9-]{2,}/g)).map((m) => m[0]);
  const tokens: string[] = [];
  const tokenSet = new Set<string>();

  for (const tok of rawTokens) {
    if (STOP_WORDS.has(tok)) continue;
    const stemmed = stemToken(tok);
    if (!tokenSet.has(tok)) {
      tokenSet.add(tok);
      tokens.push(tok);
    }
    if (stemmed !== tok && !STOP_WORDS.has(stemmed) && !tokenSet.has(stemmed)) {
      tokenSet.add(stemmed);
      tokens.push(stemmed);
    }
  }

  const isWhyWaitQuestion = /\bwhy\s+wait\b|\bwhy\s+not\s+(?:enter|confirm|short|buy|sell)\b|\bwhat\s+are\s+we\s+waiting\b|\bstill\s+waiting\b/i.test(
    trimmed,
  );
  const isPoint2Question =
    /\bpoint\s*2\b|\bwhere\s+does\s+(?:point\s+)?2\s+start\b|\b2\s+start\b/i.test(
      trimmed,
    );
  const wantsDeepWalkthrough =
    /\bstep[\s-]+by[\s-]+step\b|\bcandle[\s-]+by[\s-]+candle\b|\bwalk[\s-]?through\b|\bin\s+detail\b|\bfull\s+breakdown\b/i.test(
      trimmed,
    );
  const refersToCurrentChart =
    /\bthis\s+chart\b|\bthis\s+card\b|\bthis\s+example\b|\bthis\s+candle\b|\bthis\s+setup\b|\bcurrent\s+chart\b/i.test(
      trimmed,
    );
  const asksAboutBreakerConflict =
    /breaker/i.test(lower) &&
    /(?:between|two|opposing|both|conflicting|bullish\s+and\s+bearish|supply\s+and\s+demand)/i.test(
      lower,
    );
  const asksAboutModel7 = /\bmodel\s*7\b/i.test(lower);
  const asksAboutFibonacci = /\bfibonacci\b|\bfib\b/i.test(lower);
  const asksAboutTradeManagement =
    /\bhalf\s+profit\b|\bbreakeven\b|\btrade\s+management\b|\bm5\s+exit\b|\btake\s+profit\b|\btp1\b|\bhold(?:ing)?\s+farther\b|\brunner\b|\bexit\s+alternative/i.test(
      lower,
    );
  const asksAboutFiveMoves =
    /\bfive[\s-]*(?:wave|move)\b|\b5\s*(?:wave|move)\b|\bwave\s*c\b|\bmain\s+trend\b/i.test(
      lower,
    );
  const asksAboutHtfContext =
    (mentionedTimeframes.includes('H4') && mentionedTimeframes.includes('H1')) ||
    /\bh4\s+supply\b|\bh4\s+demand\b|\binto\s+h4\b|\bhigher\s+timeframe\s+context/i.test(lower);
  const asksAboutLtfConfirm =
    mentionedTimeframes.includes('M5') ||
    (mentionedTimeframes.includes('M1') &&
      (mentionedTimeframes.includes('H1') || mentionedTimeframes.includes('H4')));
  const asksAboutObjectiveRoom =
    /\bobjective\b|\bremaining\s+room\b|\broom\s+to\b|\bbefore\s+entry\b|\bturns\s+down\b/i.test(
      lower,
    );

  const isChartQuestion =
    refersToCurrentChart ||
    mentionedTimeframes.length > 0 ||
    /\bentry\b|\bstop\b|\btp1?\b|\btarget\b|\bcandle\b|\bswing\b|\bsetup\b|\bsupply\b|\bdemand\b|\bbreaker\b|\bconfirmation\b|\binvalidat/i.test(
      lower,
    );

  return {
    raw: rawQuery,
    normalizedText: expanded,
    tokens,
    expandedTerms: Array.from(tokenSet),
    mentionedLectures: Array.from(mentionedLectures).sort((a, b) => a - b),
    mentionedTimeframes,
    isWhyWaitQuestion,
    isPoint2Question,
    isChartQuestion,
    wantsDeepWalkthrough,
    refersToCurrentChart,
    asksAboutBreakerConflict,
    asksAboutModel7,
    asksAboutFibonacci,
    asksAboutTradeManagement,
    asksAboutFiveMoves,
    asksAboutHtfContext,
    asksAboutLtfConfirm,
    asksAboutObjectiveRoom,
  };
}

export function inspectCourseCoverage(state: StudyDeskState): CourseCoverageReport {
  const items: LectureCoverageItem[] = state.lectures.map((lec) => {
    const recordings =
      lec.assets.recordings && lec.assets.recordings.length > 0
        ? lec.assets.recordings.map((r) => ({
            name: r.name,
            ...(r.durationLabel ? { durationLabel: r.durationLabel } : {}),
          }))
        : lec.assets.videoName
          ? [
              {
                name: lec.assets.videoName,
                ...(lec.durationLabel ? { durationLabel: lec.durationLabel } : {}),
              },
            ]
          : [];

    const hasVideo = recordings.length > 0 || Boolean(lec.assets.videoUrl);
    const notesCharCount = lec.detailedNotesRaw.trim().length;
    const hasNotes = notesCharCount > 0;
    const translationLineCount = lec.translationLines.length;
    const hasTranslationDraft = translationLineCount > 0;
    const hasStudyIndex = Boolean(lec.assets.studyIndexName || lec.assets.studyIndexRaw);
    const topicCardCount = lec.topicCards.length;
    const topicImageCount = lec.assets.topicImages.length;
    const hasPdfGuide = Boolean(lec.assets.pdfName || lec.assets.pdfUrl);

    const missingItems: string[] = [];
    if (!hasVideo) missingItems.push('Video MP4');
    if (!hasNotes) missingItems.push('Detailed notes');
    if (!hasTranslationDraft) missingItems.push('Transcript / translation draft');
    if (!hasStudyIndex && topicCardCount === 0) missingItems.push('Topic index / cards');
    if (topicImageCount === 0) missingItems.push('Topic pictures');
    if (!hasPdfGuide) missingItems.push('Illustrated PDF guide');

    let coverageLevel: 'full' | 'partial' | 'none' = 'none';
    if (lec.status === 'imported') {
      const hasIndependentCatalogOrTranscript =
        hasTranslationDraft || hasStudyIndex;
      coverageLevel =
        hasVideo && hasNotes && hasIndependentCatalogOrTranscript
          ? 'full'
          : 'partial';
    } else if (hasNotes || hasTranslationDraft || hasStudyIndex || topicImageCount > 0) {
      coverageLevel = 'partial';
    }

    const audit = lec.assets.fileAudit ?? [];
    const recognizedFilesCount = audit.filter((a) => a.disposition === 'recognized').length;
    const rejectedFilesCount = audit.filter((a) => a.disposition === 'rejected').length;

    return {
      lectureNumber: lec.lectureNumber,
      code: lec.code,
      title: lec.titleVerified ? lec.title : `Lecture ${String(lec.lectureNumber).padStart(2, '0')}`,
      titleVerified: lec.titleVerified,
      status: lec.status,
      coverageLevel,
      hasVideo,
      recordings,
      hasNotes,
      notesCharCount,
      hasTranslationDraft,
      translationDraftVerified: Boolean(lec.assets.translationDraftVerified),
      translationLineCount,
      hasStudyIndex,
      topicCardCount,
      topicImageCount,
      hasPdfGuide,
      recognizedFilesCount,
      rejectedFilesCount,
      missingItems,
    };
  });

  return {
    lectures: items,
    importedCount: items.filter((l) => l.status === 'imported').length,
    fullCount: items.filter((l) => l.coverageLevel === 'full').length,
    partialCount: items.filter((l) => l.coverageLevel === 'partial').length,
    lecturesWithVideo: items.filter((l) => l.hasVideo).length,
    lecturesWithNotes: items.filter((l) => l.hasNotes).length,
    lecturesWithTranscripts: items.filter((l) => l.hasTranslationDraft).length,
    lecturesWithIndex: items.filter((l) => l.hasStudyIndex).length,
    lecturesWithImages: items.filter((l) => l.topicImageCount > 0).length,
    lecturesWithPdf: items.filter((l) => l.hasPdfGuide).length,
  };
}

export function sourceTypeLabel(sourceType: TutorSourceType): string {
  switch (sourceType) {
    case 'teacher-example':
      return "Teacher's recorded example";
    case 'translated-paraphrase':
      return 'Translated paraphrase';
    case 'our-interpretation':
      return 'Our interpretation';
    case 'research-rule':
      return 'Backtest / research rule';
    case 'unresolved-boundary':
      return 'Unresolved boundary';
  }
}

export function evidenceLayerLabel(layer?: TutorEvidenceLayer): string {
  switch (layer) {
    case 'imported-transcript':
      return 'Transcript evidence';
    case 'imported-notes':
      return 'Detailed study notes';
    case 'visual-frame':
      return 'Visual evidence';
    case 'reference-collection':
      return 'Reference collection';
    case 'course-seed':
    default:
      return 'Course seed notes';
  }
}

export function formatCitationTimestampLabel(
  cit: Pick<TutorCitation, 'timestamp' | 'timestampVerified' | 'recordingName' | 'partLabel'>,
): string {
  const tsText =
    cit.timestampVerified && cit.timestamp && cit.timestamp.trim()
      ? cit.timestamp.trim()
      : 'Timestamp unverified';
  const prefix = [cit.partLabel, cit.recordingName].filter(Boolean).join(' · ');
  return prefix ? `${prefix} · ${tsText}` : tsText;
}

function extractPrimaryTimestampToken(ts?: string): string {
  if (!ts) return '';
  const match = ts.match(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/);
  return match ? match[1] : '';
}

export function resolveTargetCardForCitation(
  lecture: LectureRecord | undefined,
  cit: Pick<
    TutorCitation,
    'cardId' | 'ruleId' | 'timestamp' | 'timestampVerified' | 'recordingName'
  >,
): TopicCard | undefined {
  if (!lecture || lecture.topicCards.length === 0) return undefined;

  if (cit.cardId) {
    const exact = lecture.topicCards.find((c) => c.id === cit.cardId);
    if (exact) return exact;
  }

  if (cit.ruleId) {
    const byRule = lecture.topicCards.find((c) => c.linkedRuleId === cit.ruleId);
    if (byRule) return byRule;
  }

  const tsToken = cit.timestampVerified ? extractPrimaryTimestampToken(cit.timestamp) : '';
  if (tsToken) {
    const targetSec = parseTimestampSeconds(tsToken);
    const matchesRec = (cardRec?: string) =>
      !cit.recordingName || !cardRec || cardRec === cit.recordingName;

    // 1. Exact/near moment or quiz pause/reveal match on a card
    for (const card of lecture.topicCards) {
      if (!matchesRec(card.recordingName)) continue;
      if (
        card.moments?.some(
          (m) =>
            m.timestampVerified !== false &&
            Boolean(m.timestamp) &&
            Math.abs(parseTimestampSeconds(m.timestamp) - targetSec) <= 20,
        )
      ) {
        return card;
      }
      if (
        card.quiz &&
        (Math.abs(parseTimestampSeconds(card.quiz.pauseTimestamp) - targetSec) <= 20 ||
          Math.abs(parseTimestampSeconds(card.quiz.revealTimestamp) - targetSec) <= 20)
      ) {
        return card;
      }
    }

    // 2. Card start/watch/range match
    for (const card of lecture.topicCards) {
      if (!matchesRec(card.recordingName)) continue;
      if (card.timestampVerified === false || !card.timestamp) continue;
      const startSec = parseTimestampSeconds(card.timestamp);
      const watchSec = card.watchExampleTimestamp
        ? parseTimestampSeconds(card.watchExampleTimestamp)
        : startSec;
      const endSec = card.endTimestamp
        ? parseTimestampSeconds(card.endTimestamp)
        : startSec;
      if (
        Math.abs(startSec - targetSec) <= 20 ||
        Math.abs(watchSec - targetSec) <= 20 ||
        (endSec > startSec && targetSec >= startSec && targetSec <= endSec)
      ) {
        return card;
      }
    }

    // 3. Nearest verified card in the same recording (or lecture)
    let bestCard: TopicCard | undefined;
    let bestDiff = Infinity;
    for (const card of lecture.topicCards) {
      if (!matchesRec(card.recordingName)) continue;
      if (card.timestampVerified === false || !card.timestamp) continue;
      const diff = Math.abs(parseTimestampSeconds(card.timestamp) - targetSec);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestCard = card;
      }
    }
    if (bestCard) return bestCard;
  }

  return lecture.topicCards[0];
}

function getCardVisibleSummary(card: TopicCard, replayMasked: boolean): string {
  const isIllustrativeFixture = !card.customImageUrl && card.diagram.candles.length > 0;
  if (!replayMasked) {
    const prefix = isIllustrativeFixture
      ? 'Illustrative schematic diagram (no real chart prices): '
      : '';
    return `${prefix}${card.visibleNow} Confirmation condition: ${card.waitingFor}`;
  }
  const visibleCandles = getDiagramVisibleCandles(card);
  if (visibleCandles.length > 0) {
    const labels = visibleCandles
      .map((c, i) => {
        const dir = c.close >= c.open ? 'bullish' : 'bearish';
        return `${c.label ?? `C${i + 1}`} (${dir})`;
      })
      .join(', ');
    return `Masked replay view (${visibleCandles.length} visible candles before decision point, schematic only without real chart prices): ${labels}. Future candles after the pause point are hidden.`;
  }
  return `Masked replay view: ${card.visibleNow} Future outcome candles remain hidden until submission.`;
}

function scoreTextOverlap(
  text: string,
  query: NormalizedTutorQuery,
): { score: number; matchedTerms: number } {
  const lower = text.toLowerCase();
  let score = 0;
  let matchedTerms = 0;

  for (const tok of query.expandedTerms) {
    if (tok.length < 2) continue;
    if (lower.includes(tok)) {
      matchedTerms++;
      score += tok.length >= 6 ? 3 : 2;
    }
  }

  // Exact multi-word domain phrase boosts
  const phrases: Array<[RegExp, number]> = [
    [/two[\s-]candle\s+retracement/, 6],
    [/two[\s-]close/, 6],
    [/sweep\s*(?:\+|and)?\s*reclaim/, 6],
    [/breaker\s+block/, 6],
    [/mother\s+candle/, 6],
    [/inside\s+bar/, 5],
    [/engulfing/, 5],
    [/model\s*7/, 7],
    [/fibonacci|0\s+and\s+1|anchor/, 5],
    [/half\s+profit|breakeven|m5\s+exit/, 6],
    [/five[\s-]*(?:wave|move)|wave\s*c/, 6],
    [/wick[\s-]*only/, 5],
    [/1[\s-]*2[\s-]*3|ici/, 5],
    [/remaining\s+room|tp1/, 5],
  ];
  for (const [rx, bonus] of phrases) {
    if (rx.test(query.normalizedText.toLowerCase()) && rx.test(lower)) {
      score += bonus;
    }
  }

  for (const tf of query.mentionedTimeframes) {
    if (new RegExp(`\\b${tf}\\b`, 'i').test(text)) {
      score += 4;
    }
  }

  return { score, matchedTerms };
}

function defaultRecordingNameForLecture(lec: LectureRecord): string | undefined {
  return lec.assets.recordings?.[0]?.name ?? lec.assets.videoName;
}

export function retrieveCourseEvidence(
  state: StudyDeskState,
  rawQuestion: string,
  context: TutorQueryContext,
): RetrievedCourseEvidence {
  const normalizedQuery = normalizeCourseQuery(rawQuestion);
  const coverage = inspectCourseCoverage(state);
  const activeLecture = state.lectures.find(
    (l) => l.lectureNumber === context.activeLectureNumber,
  );
  const activeCard = activeLecture?.topicCards.find(
    (c) => c.id === context.activeCardId,
  );

  const visibleChartSummary = activeCard
    ? getCardVisibleSummary(activeCard, Boolean(context.replayMasked))
    : undefined;

  const candidates: TutorCitation[] = [];

  for (const lec of state.lectures) {
    const isCurrentLecture = lec.lectureNumber === context.activeLectureNumber;
    const explicitLectureMention = normalizedQuery.mentionedLectures.includes(
      lec.lectureNumber,
    );
    const lectureBonus =
      (isCurrentLecture && normalizedQuery.refersToCurrentChart ? 6 : 0) +
      (explicitLectureMention ? 8 : 0);
    const lecRecDefault = defaultRecordingNameForLecture(lec);

    // 1. Topic cards (with respect to replay masking when active & masked)
    for (const card of lec.topicCards) {
      const isCurrentCard = isCurrentLecture && card.id === context.activeCardId;
      const isMaskedCard = Boolean(context.replayMasked && isCurrentCard);
      const safePromptText = isMaskedCard
        ? `${card.title} ${card.visibleNow} ${card.waitingFor}`
        : `${card.title} ${card.shortExplanation} ${card.visibleNow} ${card.waitingFor} ${card.invalidation}`;
      const { score, matchedTerms } = scoreTextOverlap(safePromptText, normalizedQuery);
      const boost = lectureBonus + (isCurrentCard && normalizedQuery.refersToCurrentChart ? 10 : 0);
      const totalScore = score + boost;

      if (matchedTerms > 0 || (isCurrentCard && normalizedQuery.refersToCurrentChart)) {
        const tsVerified = card.timestampVerified !== false && Boolean(card.timestamp);
        const recName = card.recordingName ?? lecRecDefault;
        const isSeedBundle = lec.assets.sourceLabel === 'Bundled Lecture 03 Folder';
        const layer: TutorEvidenceLayer = card.customImageUrl
          ? 'visual-frame'
          : isSeedBundle
            ? 'course-seed'
            : lec.detailedNotesRaw.trim()
              ? 'imported-notes'
              : 'imported-transcript';
        const matchingLinePart =
          !lec.detailedNotesRaw.trim() && card.timestamp
            ? lec.translationLines.find(
                (tl) =>
                  tl.partLabel &&
                  parseTimestampSeconds(tl.timestamp) ===
                    parseTimestampSeconds(card.watchExampleTimestamp ?? card.timestamp),
              )?.partLabel
            : undefined;
        candidates.push({
          id: `card-${card.id}`,
          kind: card.customImageUrl ? 'figure' : 'video',
          lectureNumber: lec.lectureNumber,
          lectureCode: lec.code,
          lectureTitle: lec.title,
          title: card.title,
          excerpt: isMaskedCard
            ? getCardVisibleSummary(card, true)
            : `${card.shortExplanation} Visible: ${card.visibleNow} Wait/Confirm: ${card.waitingFor}`,
          sourceType: 'teacher-example',
          evidenceSourceKind: layer,
          sourceFileName:
            card.customImageName ??
            lec.assets.studyIndexName ??
            lec.assets.detailedNotesName ??
            lec.assets.translationDraftName ??
            `${lec.code} Study Card`,
          ...(matchingLinePart ? { partLabel: matchingLinePart } : {}),
          ruleId: card.linkedRuleId,
          cardId: card.id,
          ...(recName ? { recordingName: recName } : {}),
          timestamp: tsVerified ? card.watchExampleTimestamp ?? card.timestamp : '',
          timestampVerified: tsVerified,
          ...(card.customImageUrl
            ? {
                figureName: card.customImageName ?? `${card.id} diagram`,
                figureUrl: card.customImageUrl,
              }
            : {}),
          matchScore: totalScore + (lec.status === 'imported' ? 2 : 0),
        });
      }

      // Check card sub-moments too (skip post-reveal moments if masked!)
      for (const m of card.moments ?? []) {
        if (isMaskedCard && /reveal/i.test(m.label)) continue;
        const mText = `${m.label} ${m.summary ?? ''}`;
        const mHit = scoreTextOverlap(mText, normalizedQuery);
        if (mHit.score + lectureBonus >= 4) {
          const mTsVerified = m.timestampVerified !== false && Boolean(m.timestamp);
          candidates.push({
            id: `moment-${m.id}`,
            kind: 'video',
            lectureNumber: lec.lectureNumber,
            lectureCode: lec.code,
            lectureTitle: lec.title,
            title: `${card.title} · ${m.label}`,
            excerpt: m.summary || m.label,
            sourceType: 'teacher-example',
            evidenceSourceKind:
              lec.assets.sourceLabel === 'Bundled Lecture 03 Folder'
                ? 'course-seed'
                : 'imported-notes',
            sourceFileName:
              lec.assets.studyIndexName ??
              lec.assets.detailedNotesName ??
              `${lec.code} Study Card`,
            cardId: card.id,
            recordingName: m.recordingName ?? card.recordingName ?? lecRecDefault,
            timestamp: mTsVerified ? m.timestamp : '',
            timestampVerified: mTsVerified,
            matchScore: mHit.score + lectureBonus + 1,
          });
        }
      }
    }

    // 2. Detailed study notes paragraphs & timestamped topic sections
    if (lec.detailedNotesRaw.trim()) {
      const paragraphs = lec.detailedNotesRaw
        .split(/\r?\n\r?\n+|\r?\n(?=\s*\d{1,2}:[0-5]\d\b)/)
        .map((p) => p.trim())
        .filter((p) => p.length > 20 && !/^LECTURE\s+\d+/i.test(p) && !/^All timestamps refer to/i.test(p));
      for (let i = 0; i < paragraphs.length; i++) {
        const para = paragraphs[i];
        const tsMatch = para.match(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/);
        const recMatch = para.match(/\[Recording:\s*([^\]]+)\]/i);
        const { score, matchedTerms } = scoreTextOverlap(para, normalizedQuery);
        if (matchedTerms >= 2 || score + lectureBonus >= 6) {
          const inferredType: TutorSourceType =
            /\bresearch\b|\bbacktest\b/i.test(para)
              ? 'research-rule'
              : /\bparaphrase\b/i.test(para)
                ? 'translated-paraphrase'
                : tsMatch
                  ? 'teacher-example'
                  : 'our-interpretation';
          const tsString = tsMatch?.[1] ?? '';
          const recName = recMatch?.[1]?.trim() ?? lecRecDefault;
          const linkedCard = resolveTargetCardForCitation(lec, {
            timestamp: tsString,
            timestampVerified: Boolean(tsString),
            recordingName: recName,
          });
          candidates.push({
            id: `notes-L${lec.lectureNumber}-${i}`,
            kind: tsString ? 'video' : 'notes',
            lectureNumber: lec.lectureNumber,
            lectureCode: lec.code,
            lectureTitle: lec.title,
            title: linkedCard?.title ?? `${lec.code} Study Notes`,
            excerpt: para.slice(0, 320),
            sourceType: inferredType,
            evidenceSourceKind:
              lec.assets.sourceLabel === 'Bundled Lecture 03 Folder'
                ? 'course-seed'
                : 'imported-notes',
            sourceFileName: lec.assets.detailedNotesName ?? 'Detailed study notes.txt',
            cardId: linkedCard?.id,
            recordingName: linkedCard?.recordingName ?? recName,
            timestamp: tsString,
            timestampVerified: Boolean(tsString),
            matchScore: score + lectureBonus + (tsString ? 2 : 0),
          });
        }
      }
    }

    // 3. Translation draft lines (explicitly marked translated-paraphrase)
    if (lec.translationLines.length > 0) {
      for (let i = 0; i < lec.translationLines.length; i++) {
        const line = lec.translationLines[i];
        const windowLines = lec.translationLines.slice(i, i + 2);
        const combined = windowLines.map((w) => w.text).join(' ');
        const { score, matchedTerms } = scoreTextOverlap(combined, normalizedQuery);
        if (matchedTerms >= 2 || score + lectureBonus >= 6) {
          const tsOk = Boolean(line.timestamp && line.timestamp.trim());
          const recName = line.recordingName ?? lecRecDefault;
          const linkedCard = resolveTargetCardForCitation(lec, {
            timestamp: tsOk ? line.timestamp : '',
            timestampVerified: tsOk,
            recordingName: recName,
          });
          candidates.push({
            id: `trans-L${lec.lectureNumber}-${i}`,
            kind: 'video',
            lectureNumber: lec.lectureNumber,
            lectureCode: lec.code,
            lectureTitle: lec.title,
            title: linkedCard
              ? `${lec.code} Transcript · ${linkedCard.title}`
              : `${lec.code} Transcript / Translation Draft`,
            excerpt: combined.slice(0, 280),
            sourceType: 'translated-paraphrase',
            evidenceSourceKind: 'imported-transcript',
            sourceFileName:
              lec.assets.translationDraftName ?? 'Translation - working draft.txt',
            ...(line.partLabel ? { partLabel: line.partLabel } : {}),
            cardId: linkedCard?.id,
            recordingName: recName,
            timestamp: tsOk ? line.timestamp : '',
            timestampVerified: tsOk,
            matchScore: score + lectureBonus + (explicitLectureMention ? 6 : 1),
          });
        }
      }
    }

    // 4. Personal research / backtest notes per lecture
    const personalNote = state.progress.personalNotesByLecture[lec.lectureNumber] ?? '';
    if (personalNote.trim()) {
      const { score, matchedTerms } = scoreTextOverlap(personalNote, normalizedQuery);
      if (matchedTerms > 0) {
        const isResearch = /backtest|research|tested|profitable|extra\s+exit|we\s+added/i.test(
          personalNote,
        );
        candidates.push({
          id: `personal-L${lec.lectureNumber}`,
          kind: 'notes',
          lectureNumber: lec.lectureNumber,
          lectureCode: lec.code,
          lectureTitle: lec.title,
          title: `${lec.code} ${isResearch ? 'Research / Backtest Note' : 'Personal Study Note'}`,
          excerpt: personalNote.slice(0, 320),
          sourceType: isResearch ? 'research-rule' : 'our-interpretation',
          evidenceSourceKind: 'imported-notes',
          sourceFileName: `${lec.code} Personal Study Note`,
          recordingName: lecRecDefault,
          timestamp: '',
          timestampVerified: false,
          matchScore: score + lectureBonus + 1,
        });
      }
    }

    // 5. PDF guide mention when asking about slides/diagrams/reference
    if (lec.assets.pdfName && (lectureBonus > 0 || /pdf|guide|slide|diagram|fib|model/i.test(normalizedQuery.normalizedText))) {
      const pdfHit = scoreTextOverlap(`${lec.title} ${lec.assets.pdfName}`, normalizedQuery);
      if (pdfHit.score + lectureBonus >= 6) {
        candidates.push({
          id: `pdf-L${lec.lectureNumber}`,
          kind: 'pdf',
          lectureNumber: lec.lectureNumber,
          lectureCode: lec.code,
          lectureTitle: lec.title,
          title: `Illustrated Guide (${lec.assets.pdfName})`,
          excerpt: `Illustrated quick guide PDF attached to ${lec.code} (${lec.title}). Stored in browser only — open to inspect pages visually.`,
          sourceType: 'teacher-example',
          evidenceSourceKind: 'visual-frame',
          sourceFileName: lec.assets.pdfName,
          pdfName: lec.assets.pdfName,
          pdfUrl: lec.assets.pdfUrl,
          timestamp: '',
          timestampVerified: false,
          matchScore: pdfHit.score + lectureBonus - 1,
        });
      }
    }

    // 5b. Imported topic/Fib images (browser-only visual files)
    if (lec.assets.topicImages.length > 0) {
      for (let idx = 0; idx < lec.assets.topicImages.length; idx++) {
        const img = lec.assets.topicImages[idx];
        const imgHit = scoreTextOverlap(`${lec.code} ${lec.title} ${img.name}`, normalizedQuery);
        if (imgHit.score + lectureBonus >= 5) {
          candidates.push({
            id: `img-L${lec.lectureNumber}-${idx}`,
            kind: 'figure',
            lectureNumber: lec.lectureNumber,
            lectureCode: lec.code,
            lectureTitle: lec.title,
            title: `${lec.code} Visual Frame · ${img.name}`,
            excerpt: `Saved locally in browser for ${lec.code} (Ask Course cannot read raw pixels directly — click Open figure to inspect).`,
            sourceType: 'teacher-example',
            evidenceSourceKind: 'visual-frame',
            sourceFileName: img.name,
            figureName: img.name,
            figureUrl: img.url,
            timestamp: '',
            timestampVerified: false,
            matchScore: imgHit.score + lectureBonus - 1,
          });
        }
      }
    }
  }

  // 5c. Separate Reference Collections (Plan Z & Shared Course References)
  for (const col of state.referenceCollections ?? []) {
    if (col.files.length === 0) continue;
    const colMatchesQuery =
      (col.id === 'plan-z' && /plan\s*z|c\s*to\s*d|d\s*to\s*e|c→d|d→e/i.test(normalizedQuery.raw)) ||
      (col.id === 'shared-course' && /shared|handout|sbt|sheet|question/i.test(normalizedQuery.raw));

    for (let fIdx = 0; fIdx < col.files.length; fIdx++) {
      const f = col.files[fIdx];
      const hay = `${col.title} ${f.name} ${f.textContent ?? ''}`;
      const hit = scoreTextOverlap(hay, normalizedQuery);
      if (hit.score >= 5 || (colMatchesQuery && f.kind === 'text')) {
        candidates.push({
          id: `ref-${col.id}-${fIdx}`,
          kind: f.kind === 'pdf' ? 'pdf' : f.kind === 'image' ? 'figure' : 'notes',
          lectureNumber: 0,
          lectureCode: col.id === 'plan-z' ? 'PLAN-Z' : 'SHARED',
          lectureTitle: col.title,
          title: `${col.title} · ${f.name}`,
          excerpt:
            f.kind === 'text' && f.textContent
              ? f.textContent.slice(0, 300)
              : `${f.name} is saved in ${col.title} (browser-only ${f.kind.toUpperCase()} — open from Home > Reference Collections to inspect visually).`,
          sourceType: f.kind === 'text' ? 'translated-paraphrase' : 'teacher-example',
          evidenceSourceKind: 'reference-collection',
          sourceFileName: f.name,
          ...(f.kind === 'image' && f.url ? { figureName: f.name, figureUrl: f.url } : {}),
          ...(f.kind === 'pdf' && f.url ? { pdfName: f.name, pdfUrl: f.url } : {}),
          timestamp: '',
          timestampVerified: false,
          matchScore: Math.max(hit.score, colMatchesQuery ? 5 : 0),
        });
      }
    }
  }

  // 6. Rules across all lectures
  for (const rule of state.rules) {
    const lec = state.lectures.find((l) => l.lectureNumber === rule.lectureNumber);
    const lectureBonus =
      (rule.lectureNumber === context.activeLectureNumber && normalizedQuery.refersToCurrentChart ? 4 : 0) +
      (normalizedQuery.mentionedLectures.includes(rule.lectureNumber) ? 8 : 0);
    const ruleText = [
      rule.id,
      rule.title,
      rule.plainMeaning,
      rule.observableCondition,
      rule.invalidation,
      rule.teacherStatement,
      rule.approvedWording,
    ].join(' ');
    const { score, matchedTerms } = scoreTextOverlap(ruleText, normalizedQuery);
    if (matchedTerms > 0) {
      let sourceType: TutorSourceType = 'our-interpretation';
      if (rule.evidenceStatus === 'unresolved') {
        sourceType = 'unresolved-boundary';
      } else if (/\bresearch\b|\bbacktest\b|\bprofitable\b/i.test(ruleText)) {
        sourceType = 'research-rule';
      } else if (rule.evidenceStatus === 'teacher-stated') {
        sourceType = rule.quotationVerified ? 'teacher-example' : 'translated-paraphrase';
      }

      const tsOk = rule.timestampVerified !== false && Boolean(rule.timestamp);
      const card = lec?.topicCards.find((c) => c.id === rule.relatedTopicCardId);

      candidates.push({
        id: `rule-${rule.id}`,
        kind: 'rule',
        lectureNumber: rule.lectureNumber,
        lectureCode: lec?.code ?? `L${String(rule.lectureNumber).padStart(2, '0')}`,
        lectureTitle: lec?.title ?? `Lecture ${rule.lectureNumber}`,
        title: `${rule.id} · ${rule.title}`,
        excerpt: `${rule.approvedWording || rule.plainMeaning} Condition: ${rule.observableCondition}`,
        sourceType,
        evidenceSourceKind:
          lec?.assets.sourceLabel === 'Bundled Lecture 03 Folder'
            ? 'course-seed'
            : !lec?.detailedNotesRaw.trim() && lec?.assets.translationDraftName
              ? 'imported-transcript'
              : 'imported-notes',
        sourceFileName:
          lec?.assets.studyIndexName ??
          lec?.assets.detailedNotesName ??
          lec?.assets.translationDraftName ??
          `${rule.id} Draft Rule`,
        ruleId: rule.id,
        ruleReviewState: rule.reviewState,
        cardId: rule.relatedTopicCardId,
        recordingName: rule.recordingName ?? card?.recordingName ?? (lec ? defaultRecordingNameForLecture(lec) : undefined),
        timestamp: tsOk ? rule.timestamp : '',
        timestampVerified: tsOk,
        ...(card?.customImageUrl
          ? { figureName: card.customImageName ?? `${card.id} image`, figureUrl: card.customImageUrl }
          : {}),
        matchScore: score + lectureBonus + 3,
      });
    }
  }

  // 7. Open questions across all lectures
  for (const q of state.openQuestions) {
    const lec = state.lectures.find((l) => l.lectureNumber === q.lectureNumber);
    const qText = `${q.id} ${q.title} ${q.question} ${q.whyItMatters} ${q.comparison?.left.excerpt ?? ''} ${q.comparison?.right.excerpt ?? ''}`;
    const { score, matchedTerms } = scoreTextOverlap(qText, normalizedQuery);
    if (matchedTerms > 0) {
      candidates.push({
        id: `oq-${q.id}`,
        kind: 'question',
        lectureNumber: q.lectureNumber,
        lectureCode: lec?.code ?? `L${String(q.lectureNumber).padStart(2, '0')}`,
        lectureTitle: lec?.title ?? `Lecture ${q.lectureNumber}`,
        title: `Open Question ${q.id} · ${q.title}`,
        excerpt: `${q.question} (${q.status === 'unresolved' ? 'Still unresolved' : 'Resolved'})`,
        sourceType: 'unresolved-boundary',
        evidenceSourceKind: 'course-seed',
        sourceFileName: `Open Question ${q.id}`,
        ruleId: q.linkedRuleId,
        recordingName: q.recordingName ?? (lec ? defaultRecordingNameForLecture(lec) : undefined),
        timestamp: q.timestamp,
        timestampVerified: Boolean(q.timestamp && q.timestamp.trim()),
        matchScore: score + (q.status === 'unresolved' ? 3 : 1),
      });
    }
  }

  // 8. Glossary definitions & distinctions
  const glossaryNotes: Array<{ term: string; explanation: string }> = [];
  for (const g of state.glossary) {
    const lec = state.lectures.find((l) => l.lectureNumber === g.lectureNumber);
    const gText = `${g.term} ${g.shortTag} ${g.definition} ${g.distinctionNote}`;
    const { score, matchedTerms } = scoreTextOverlap(gText, normalizedQuery);
    if (matchedTerms > 0) {
      glossaryNotes.push({
        term: g.term,
        explanation: `${g.definition} (${g.distinctionNote})`,
      });
      const gTsOk = Boolean(g.timestamp && g.timestamp.trim());
      const gCard = resolveTargetCardForCitation(lec, {
        timestamp: g.timestamp,
        timestampVerified: gTsOk,
        recordingName: lec ? defaultRecordingNameForLecture(lec) : undefined,
      });
      candidates.push({
        id: `glossary-${g.id}`,
        kind: 'glossary',
        lectureNumber: g.lectureNumber,
        lectureCode: lec?.code ?? `L${String(g.lectureNumber).padStart(2, '0')}`,
        lectureTitle: lec?.title ?? `Lecture ${g.lectureNumber}`,
        title: `Glossary · ${g.term}`,
        excerpt: `${g.definition} Distinction: ${g.distinctionNote}`,
        sourceType: 'teacher-example',
        evidenceSourceKind: 'course-seed',
        sourceFileName: `Course Glossary (${g.id})`,
        cardId: gCard?.id,
        recordingName: gCard?.recordingName ?? (lec ? defaultRecordingNameForLecture(lec) : undefined),
        timestamp: g.timestamp,
        timestampVerified: gTsOk,
        matchScore: score + 2,
      });
    }
  }

  // Smallest sufficient set selection: sort by score, ensure multi-lecture coverage first
  // when multiple lectures answer different claims, then fill up to maxCitations.
  candidates.sort((a, b) => b.matchScore - a.matchScore);
  const qualifying = candidates.filter((c) => c.matchScore >= 3);
  const distinctQualifyingLectures = new Set(qualifying.map((c) => c.lectureNumber));
  const maxCitations = distinctQualifyingLectures.size >= 3 ? 8 : 6;

  const selected: TutorCitation[] = [];
  const seenKeys = new Set<string>();
  const perLectureCounts = new Map<number, number>();

  const trySelect = (cand: TutorCitation): boolean => {
    const tsKey = cand.timestampVerified && cand.timestamp ? cand.timestamp : 'unverified';
    const dedupKey = `${cand.lectureNumber}:${tsKey}:${cand.kind}:${cand.ruleId ?? cand.cardId ?? cand.title.slice(0, 24)}`;
    if (seenKeys.has(dedupKey)) return false;
    seenKeys.add(dedupKey);
    selected.push(cand);
    perLectureCounts.set(cand.lectureNumber, (perLectureCounts.get(cand.lectureNumber) ?? 0) + 1);
    return true;
  };

  // Pass 1: guarantee top match from each distinct qualifying lecture
  for (const cand of qualifying) {
    if (selected.length >= maxCitations) break;
    if (!perLectureCounts.has(cand.lectureNumber)) {
      trySelect(cand);
    }
  }

  // Pass 2: fill remaining slots by score
  for (const cand of candidates) {
    if (selected.length >= maxCitations) break;
    if (cand.matchScore < 3 && selected.length > 0) break;
    trySelect(cand);
  }

  // Detect coverage gaps honestly
  const coverageGaps: string[] = [];
  const activeCov = coverage.lectures.find((l) => l.lectureNumber === context.activeLectureNumber);
  if (activeCov && activeCov.status === 'pending' && activeCov.coverageLevel === 'none') {
    coverageGaps.push(
      `Active Lecture ${String(context.activeLectureNumber).padStart(2, '0')} is not imported yet, so its video, notes, and internal-structure examples cannot be inspected.`,
    );
  }

  for (const lecNum of normalizedQuery.mentionedLectures) {
    const cov = coverage.lectures.find((l) => l.lectureNumber === lecNum);
    if (cov && cov.status === 'pending' && cov.coverageLevel === 'none') {
      const msg = `Lecture ${String(lecNum).padStart(2, '0')} is not imported yet, so its video, notes, and timestamps cannot be inspected.`;
      if (!coverageGaps.includes(msg)) coverageGaps.push(msg);
    } else if (cov && cov.missingItems.length > 0) {
      coverageGaps.push(
        `Lecture ${String(lecNum).padStart(2, '0')} has partial files only (missing: ${cov.missingItems.join(', ')}).`,
      );
    }
  }

  // Topic-level coverage gap checks for core multi-lecture topics when those lectures aren't imported
  const topicLectureChecks: Array<{ active: boolean; lecNum: number; label: string }> = [
    { active: normalizedQuery.asksAboutHtfContext, lecNum: 9, label: 'H4/H1 multi-timeframe context & supply/bias (Lecture 09)' },
    { active: normalizedQuery.asksAboutLtfConfirm, lecNum: 10, label: 'M5 / HTF-LTF confirmation (Lecture 10)' },
    { active: normalizedQuery.asksAboutObjectiveRoom, lecNum: 11, label: 'Remaining room & pre-entry objective (Lecture 11)' },
    { active: normalizedQuery.asksAboutModel7, lecNum: 13, label: 'Model 7 TP1 (Lecture 13)' },
    { active: normalizedQuery.asksAboutTradeManagement, lecNum: 14, label: 'Trade management, exit alternatives & holding rules (Lecture 14)' },
    { active: normalizedQuery.asksAboutFibonacci, lecNum: 15, label: 'Fibonacci settings & anchors (Lecture 15)' },
  ];
  for (const check of topicLectureChecks) {
    if (!check.active) continue;
    const cov = coverage.lectures.find((l) => l.lectureNumber === check.lecNum);
    if (cov && cov.status === 'pending' && cov.coverageLevel === 'none') {
      const msg = `${check.label} is not imported in this workspace yet—only locally imported lectures can be verified.`;
      if (!coverageGaps.includes(msg)) coverageGaps.push(msg);
    }
  }

  // Epistemic guard notes
  const epistemicNotes: string[] = [];
  if (selected.some((c) => c.sourceType === 'translated-paraphrase')) {
    epistemicNotes.push(
      'One or more cited excerpts come from a machine-translated draft (Translated paraphrase) and have not been verified as direct word-for-word quotations.',
    );
  }
  if (selected.some((c) => c.sourceType === 'research-rule')) {
    epistemicNotes.push(
      'Research / backtest notes are shown separately from teacher rules—profitable test results are research evidence only, never auto-approved.',
    );
  }
  if (selected.some((c) => c.sourceType === 'unresolved-boundary')) {
    epistemicNotes.push(
      'An unresolved rule boundary applies here. Only the operator can approve final wording in the Codebook.',
    );
  }
  if (selected.some((c) => !c.timestampVerified)) {
    epistemicNotes.push(
      'At least one matching passage lacks a verified recording timestamp ("Timestamp unverified").',
    );
  }

  // Suggest Open Question when conflict, missing evidence, or unresolved rule is surfaced
  let suggestedOpenQuestion: TutorQuestionSuggestion | undefined;
  if (
    normalizedQuery.asksAboutBreakerConflict ||
    selected.some((c) => c.sourceType === 'unresolved-boundary') ||
    coverageGaps.length > 0
  ) {
    const firstCit = selected[0];
    const activeMissing =
      activeCov && activeCov.status === 'pending' && activeCov.coverageLevel === 'none';
    const lecNum = activeMissing
      ? context.activeLectureNumber
      : normalizedQuery.mentionedLectures[0] ??
        firstCit?.lectureNumber ??
        context.activeLectureNumber;
    const useFirstCitTs = firstCit && firstCit.lectureNumber === lecNum;
    const ts =
      useFirstCitTs && firstCit.timestampVerified && firstCit.timestamp
        ? firstCit.timestamp
        : '';
    suggestedOpenQuestion = {
      title: normalizedQuery.asksAboutBreakerConflict
        ? 'Price between opposing breaker blocks — missing tie-breaker'
        : coverageGaps.length > 0
          ? `Verify missing lecture evidence: ${normalizedQuery.raw.slice(0, 64)}`
          : `Clarify rule boundary: ${normalizedQuery.raw.slice(0, 64)}`,
      question: normalizedQuery.raw.trim(),
      whyItMatters:
        coverageGaps[0] ??
        'Conflicting or unresolved structural boundaries must remain open questions rather than guessed automation rules.',
      lectureNumber: lecNum,
      timestamp: ts,
      recordingName: useFirstCitTs ? firstCit?.recordingName : context.activeRecordingName,
      linkedRuleId: useFirstCitTs ? firstCit?.ruleId : undefined,
    };
  }

  const ruleStatesSummary = selected
    .filter((c) => Boolean(c.ruleId))
    .map((c) => {
      const r = state.rules.find((item) => item.id === c.ruleId);
      return r
        ? {
            id: r.id,
            lectureNumber: r.lectureNumber,
            reviewState: r.reviewState,
            evidenceStatus: r.evidenceStatus,
          }
        : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  return {
    normalizedQuery,
    coverage,
    citations: selected,
    glossaryNotes: glossaryNotes.slice(0, 3),
    epistemicNotes,
    coverageGaps,
    visibleChartSummary,
    suggestedOpenQuestion,
    ruleStatesSummary,
  };
}

function buildChartBreakdownFromEvidence(
  state: StudyDeskState,
  retrieval: RetrievedCourseEvidence,
  context: TutorQueryContext,
): TutorChartBreakdown | undefined {
  if (!retrieval.normalizedQuery.isChartQuestion) return undefined;

  const q = retrieval.normalizedQuery;
  const activeLec = state.lectures.find(
    (l) => l.lectureNumber === context.activeLectureNumber,
  );
  const activeCard = activeLec?.topicCards.find(
    (c) => c.id === context.activeCardId,
  );
  const linkedRule = activeCard
    ? state.rules.find((r) => r.id === activeCard.linkedRuleId)
    : undefined;

  const breakdown: TutorChartBreakdown = {};

  if (q.mentionedTimeframes.length >= 2) {
    breakdown.mainIdeaTimeframe = q.mentionedTimeframes.find((tf) => tf === 'H4' || tf === 'H1' || tf === 'D1') ?? q.mentionedTimeframes[0];
    breakdown.entryTimeframe = q.mentionedTimeframes.find((tf) => tf === 'M1' || tf === 'M5' || tf === 'M15') ?? q.mentionedTimeframes[1];
  } else if (activeCard?.diagram.timeframeLabel) {
    breakdown.mainIdeaTimeframe = activeCard.diagram.timeframeLabel;
  }

  if (activeCard) {
    if (linkedRule?.extremeCandleRef) {
      breakdown.firstPointToMark = linkedRule.extremeCandleRef;
    } else {
      breakdown.firstPointToMark = `Mark the swing extreme or reference candle from "${activeCard.title}" first before waiting for confirmation.`;
    }
    breakdown.visibleAtSelectedCandle = getCardVisibleSummary(
      activeCard,
      Boolean(context.replayMasked),
    );
    breakdown.confirmationAndInvalidation = `${activeCard.waitingFor} Invalidation: ${activeCard.invalidation}`;
  } else if (retrieval.citations.length > 0) {
    const primary = retrieval.citations[0];
    breakdown.confirmationAndInvalidation = primary.excerpt;
  }

  // Only populate stop / next objective if grounded in a retrieved citation mentioning SL / target / TP / BE
  const groundedMgmt = retrieval.citations.find((c) =>
    /\bstop\b|\bsl\b|\btp1?\b|\btarget\b|\bhalf\s+profit\b|\bbreakeven\b|\broom\b|\b1:2\b/i.test(
      c.excerpt,
    ),
  );
  if (groundedMgmt) {
    breakdown.stopAndNextObjective = groundedMgmt.excerpt;
  }

  if (retrieval.citations.length > 0) {
    const top = retrieval.citations[0];
    breakdown.verificationSource = `${top.lectureCode} · ${formatCitationTimestampLabel(top)}${
      top.figureName ? ` · Figure: ${top.figureName}` : ''
    }`;
  }

  return Object.keys(breakdown).length > 0 ? breakdown : undefined;
}

export function buildAskCourseSourceAudit(
  state: StudyDeskState,
  retrieval: RetrievedCourseEvidence | undefined,
  context: TutorQueryContext,
): AskCourseSourceAudit {
  const targetLecNums = new Set<number>([context.activeLectureNumber]);
  for (const m of retrieval?.normalizedQuery.mentionedLectures ?? []) {
    targetLecNums.add(m);
  }
  for (const cit of retrieval?.citations ?? []) {
    if (cit.lectureNumber >= 1) targetLecNums.add(cit.lectureNumber);
  }
  for (const lec of state.lectures) {
    if (lec.status === 'imported') {
      targetLecNums.add(lec.lectureNumber);
    }
  }

  const suppliedTextSources: AskCourseSourceAudit['suppliedTextSources'] = [];
  const browserOnlyMedia: AskCourseSourceAudit['browserOnlyMedia'] = [];
  const missingSources: AskCourseSourceAudit['missingSources'] = [];

  const sortedLecNums = Array.from(targetLecNums).sort((a, b) => a - b);
  for (const lecNum of sortedLecNums) {
    const lec = state.lectures.find((l) => l.lectureNumber === lecNum);
    if (!lec) continue;
    const isRequested =
      lecNum === context.activeLectureNumber ||
      (retrieval?.normalizedQuery.mentionedLectures.includes(lecNum) ?? false);

    if (lec.translationLines.length > 0) {
      suppliedTextSources.push({
        lectureCode: lec.code,
        fileName: lec.assets.translationDraftName ?? 'Translation working draft.txt',
        kind: 'imported-transcript',
        detail: `${lec.translationLines.length} timestamped lines (${lec.assets.translationDraftVerified ? 'verified' : 'unverified working draft'})`,
      });
    } else if (isRequested) {
      missingSources.push({
        lectureCode: lec.code,
        label: 'English transcript (.txt)',
        whereToAttach: `Import lecture folder -> assign .txt transcript to ${lec.code}`,
      });
    }

    if (lec.detailedNotesRaw.trim()) {
      suppliedTextSources.push({
        lectureCode: lec.code,
        fileName: lec.assets.detailedNotesName ?? 'Detailed study notes.txt',
        kind:
          lec.assets.sourceLabel === 'Bundled Lecture 03 Folder'
            ? 'course-seed'
            : 'imported-notes',
        detail: `${lec.detailedNotesRaw.length.toLocaleString()} chars of study notes`,
      });
    } else if (isRequested && lec.status === 'imported') {
      missingSources.push({
        lectureCode: lec.code,
        label: 'Detailed study notes (.txt)',
        whereToAttach: `Import lecture folder -> assign Detailed study notes .txt to ${lec.code}`,
      });
    }

    if (lec.status === 'pending' && isRequested) {
      missingSources.push({
        lectureCode: lec.code,
        label: `${lec.code} folder (pending)`,
        whereToAttach: `Import lecture folder -> select ${lec.code} folder or .txt transcript`,
      });
    }

    for (const img of lec.assets.topicImages) {
      browserOnlyMedia.push({
        lectureCode: lec.code,
        fileName: img.name,
        kind: 'image',
        howToInspect: `Saved in browser IndexedDB for ${lec.code}. Ask Course cannot read pixels directly—open in Deep Study image strip or click Open figure.`,
      });
    }

    if (lec.assets.pdfName) {
      browserOnlyMedia.push({
        lectureCode: lec.code,
        fileName: lec.assets.pdfName,
        kind: 'pdf',
        howToInspect: `PDF saved in browser only. Ask Course cannot extract PDF pages—open via Illustrated PDF button in ${lec.code}.`,
      });
    }

    if (lec.assets.videoName) {
      browserOnlyMedia.push({
        lectureCode: lec.code,
        fileName: lec.assets.videoName,
        kind: 'video',
        howToInspect: `Video saved in browser only—use timestamp jump clips in ${lec.code} to watch the frame.`,
      });
    }
  }

  for (const col of state.referenceCollections ?? []) {
    if (col.files.length === 0) {
      if (
        (col.id === 'plan-z' &&
          retrieval &&
          /plan\s*z|c\s*to\s*d|d\s*to\s*e|c→d|d→e/i.test(retrieval.normalizedQuery.raw)) ||
        (col.id === 'shared-course' &&
          retrieval &&
          /shared|handout|sbt/i.test(retrieval.normalizedQuery.raw))
      ) {
        missingSources.push({
          lectureCode: col.id === 'plan-z' ? 'PLAN-Z' : 'SHARED',
          label: col.title,
          whereToAttach: `Import lecture folder -> Choose "${col.title}" target`,
        });
      }
      continue;
    }

    const code = col.id === 'plan-z' ? 'PLAN-Z' : 'SHARED';
    for (const f of col.files) {
      if (f.kind === 'text') {
        suppliedTextSources.push({
          lectureCode: code,
          fileName: f.name,
          kind: 'reference-text',
          detail: `Text sheet inside ${col.title}`,
        });
      } else {
        browserOnlyMedia.push({
          lectureCode: code,
          fileName: f.name,
          kind: f.kind,
          howToInspect: `Saved in ${col.title} (browser only). Open from Home -> Reference Collections to inspect visually.`,
        });
      }
    }
  }

  return {
    suppliedTextSources,
    browserOnlyMedia,
    missingSources,
  };
}

export function buildFallbackTutorAnswer(
  state: StudyDeskState,
  rawQuestion: string,
  retrieval: RetrievedCourseEvidence,
  context: TutorQueryContext,
  serviceNote?: string,
): TutorTurn {
  const sourceAudit = buildAskCourseSourceAudit(state, retrieval, context);
  const q = retrieval.normalizedQuery;
  const parts: string[] = [];

  if (q.isWhyWaitQuestion) {
    const activeLec = state.lectures.find(
      (l) => l.lectureNumber === context.activeLectureNumber,
    );
    const activeCard = activeLec?.topicCards.find((c) => c.id === context.activeCardId);
    const missingEvent =
      activeCard?.waitingFor ||
      retrieval.citations[0]?.excerpt ||
      'a confirmed candle body close through the reference boundary';
    parts.push(`Missing event: you are still waiting for ${missingEvent.replace(/^[A-Z]/, (c) => c.toLowerCase())}`);
  }

  if (q.isPoint2Question) {
    parts.push(
      'Point 2 starts at the lowest intervening wick between the first impulse high (Point 1) and the confirming candle close, NOT on the later candle whose body closes above Point 1. You mark that lowest wick only after the later close above Point 1 confirms it (never in hindsight before the close).',
    );
  }

  // Check L03 retracement vs shift vs sweep distinctions if relevant
  if (
    /retracement|two[\s-]candle|two[\s-]close|shift|sweep|reclaim|wick/i.test(
      q.normalizedText,
    )
  ) {
    parts.push(
      'Keep these three rules distinct: (1) Two-candle retracement tests whether the second counter-candle closes beyond the first counter-candle’s extreme wick (a wick-only break leaves it unconfirmed); (2) Two-close market structure shift requires confirmed body closes establishing a shift rather than a single pullback candle; (3) Sweep + reclaim probes liquidity past a level with a wick and closes back inside.',
    );
  }

  // M1 sweep inside H1 rising toward H4 bearish supply nuance
  if (
    q.mentionedTimeframes.includes('M1') &&
    (q.mentionedTimeframes.includes('H1') || q.mentionedTimeframes.includes('H4'))
  ) {
    parts.push(
      'An M1 sweep inside a rising H1 leg toward H4 bearish supply by itself only shows short-term M1 liquidity probe—without higher-timeframe (H4/M5) confirmation, opposing H1 bullish structure can still carry price upward.',
    );
  }

  if (q.asksAboutBreakerConflict) {
    parts.push(
      'When price sits between a bullish breaker block below and a bearish breaker block above, do not guess from one block alone: hold both opposing references open until higher-timeframe bias, liquidity sweep, or an explicit tie-breaker rule from your imported lectures resolves which side controls.',
    );
  }

  const distinctSelectedLectures = new Set(retrieval.citations.map((c) => c.lectureNumber));
  if (retrieval.citations.length > 0 && parts.length === 0) {
    const lead = retrieval.citations[0];
    parts.push(
      `From ${lead.lectureCode} (${formatCitationTimestampLabel(lead)}, ${sourceTypeLabel(lead.sourceType)}): ${lead.excerpt}`,
    );
    if (retrieval.citations.length > 1) {
      const follow = retrieval.citations[1];
      parts.push(
        `Supporting context in ${follow.lectureCode} (${formatCitationTimestampLabel(follow)}, ${sourceTypeLabel(follow.sourceType)}): ${follow.excerpt}`,
      );
    }
  } else if (
    retrieval.citations.length > 0 &&
    (q.wantsDeepWalkthrough || distinctSelectedLectures.size >= 2)
  ) {
    const seenLec = new Set<number>();
    const perLecture = retrieval.citations.filter((c) => {
      if (seenLec.has(c.lectureNumber)) return false;
      seenLec.add(c.lectureNumber);
      return true;
    });
    for (const cit of perLecture.slice(0, 5)) {
      parts.push(
        `${cit.lectureCode} (${formatCitationTimestampLabel(cit)} · ${sourceTypeLabel(cit.sourceType)}): ${cit.excerpt}`,
      );
    }
  } else if (retrieval.citations.length > 0 && (q.asksAboutObjectiveRoom || q.asksAboutTradeManagement)) {
    const lead = retrieval.citations[0];
    parts.push(
      `${lead.lectureCode} (${formatCitationTimestampLabel(lead)} · ${sourceTypeLabel(lead.sourceType)}): ${lead.excerpt}`,
    );
  } else if (retrieval.citations.length === 0) {
    parts.push(
      `No matching passage was found across the ${retrieval.coverage.importedCount} currently imported lecture(s). Import the relevant lecture folder (notes, transcripts, or index.json) so the desk can verify the rule and timestamp without guessing.`,
    );
  }

  if (q.asksAboutTradeManagement || q.asksAboutLtfConfirm) {
    const allText = retrieval.citations.map((c) => c.excerpt).join(' ').toLowerCase();
    const missingSpecs: string[] = [];
    if (!/\bstop\s+buffer\b|\bpips?\b|\bbuffer\b/.test(allText)) missingSpecs.push('stop buffer size');
    if (!/\bexact\s+entry\b|\blimit\s+order\b|\bfvg\b|\bentry\s+price\b/.test(allText)) missingSpecs.push('exact entry order trigger');
    if (!/\brunner\b|\bextend(?:ing)?\s+(?:the\s+)?runner\b/.test(allText)) missingSpecs.push('explicit runner-extension rule');
    if (missingSpecs.length > 0) {
      parts.push(
        `Unspecified parameter gap: retrieved excerpts do not define ${missingSpecs.join(', ')}; treat any fill-in rule as a separate proposed / our-interpretation rule pending operator review.`,
      );
    }
  }

  if (retrieval.coverageGaps.length > 0) {
    parts.push(`Coverage note: ${retrieval.coverageGaps.join(' ')}`);
  }

  return {
    id: `TUT-${Date.now()}`,
    askedAt: new Date().toISOString(),
    question: rawQuestion.trim(),
    contextLectureNumber: context.activeLectureNumber,
    contextCardId: context.activeCardId,
    contextRecordingName: context.activeRecordingName,
    replayMasked: Boolean(context.replayMasked),
    mode: 'evidence-fallback',
    ...(serviceNote ? { serviceNote } : {}),
    plainAnswer: parts.join(' '),
    chartBreakdown: buildChartBreakdownFromEvidence(state, retrieval, context),
    glossaryNotes: retrieval.glossaryNotes,
    epistemicNotes: retrieval.epistemicNotes,
    coverageGaps: retrieval.coverageGaps,
    sourceAudit,
    citations: retrieval.citations,
    ...(retrieval.suggestedOpenQuestion
      ? { suggestedOpenQuestion: retrieval.suggestedOpenQuestion }
      : {}),
  };
}

export function saveTutorOpenQuestionToState(
  state: StudyDeskState,
  suggestion: TutorQuestionSuggestion,
): { nextState: StudyDeskState; createdQuestion: OpenQuestion } {
  const padLec = String(suggestion.lectureNumber).padStart(2, '0');
  const nextNum =
    state.openQuestions.filter((q) => q.lectureNumber === suggestion.lectureNumber)
      .length + 1;
  const createdQuestion: OpenQuestion = {
    id: `L${padLec}-Q${String(nextNum).padStart(2, '0')}-TUT`,
    lectureNumber: suggestion.lectureNumber,
    timestamp: suggestion.timestamp || 'Unverified',
    ...(suggestion.recordingName ? { recordingName: suggestion.recordingName } : {}),
    title: suggestion.title,
    question: suggestion.question,
    whyItMatters: suggestion.whyItMatters,
    status: 'unresolved',
    resolutionWording: '',
    ...(suggestion.linkedRuleId ? { linkedRuleId: suggestion.linkedRuleId } : {}),
  };

  return {
    nextState: {
      ...state,
      openQuestions: [createdQuestion, ...state.openQuestions],
    },
    createdQuestion,
  };
}

export function formatTutorTimeHint(seconds: number): string {
  return formatTimestamp(seconds);
}
