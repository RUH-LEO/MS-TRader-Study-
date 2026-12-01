import type {
  ChartMomentCandle,
  ChartMomentMark,
  ChartMomentPlan,
  ChartMomentSanityIssue,
  ChartMomentV1,
  CoursePackHistoryEntry,
  CoursePackLecture,
  CoursePackOpenQuestion,
  CoursePackRule,
  CoursePackSbtModelEntry,
  CoursePackSourceType,
  CoursePackV1,
  DeepLinkTarget,
  ImportedChartMomentRecord,
  MarketSessionWindow,
  TeachingSessionDiff,
} from '../types/exchange';
import type {
  LectureRecord,
  MarkingPointSlot,
  OpenQuestion,
  PointMarking,
  StudyDeskState,
  StudyRule,
  TopicCard,
} from '../types/study';
import { formatTimestamp, parseTimestampSeconds } from './studyLogic';

const SENSITIVE_KEY_PATTERN =
  /^(api[-_]?key|api[-_]?secret|secret|token|access[-_]?token|refresh[-_]?token|auth|authorization|password|passphrase|private[-_]?key|account[-_]?id|account[-_]?number|broker[-_]?account|client[-_]?id|bearer)$/i;

function padLecture(num: number): string {
  return String(num).padStart(2, '0');
}

function deterministicPackHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function inferCoursePackSourceType(rule: StudyRule): CoursePackSourceType {
  if (rule.evidenceStatus === 'teacher-stated') {
    return rule.teacherStatementSource === 'translated-paraphrase'
      ? 'translated-paraphrase'
      : 'teacher-example';
  }
  if (rule.evidenceStatus === 'our-interpretation') {
    return /backtest|hypothesis|research/i.test(
      `${rule.plainMeaning} ${rule.aiInterpretation}`,
    )
      ? 'research-hypothesis'
      : 'operator-interpretation';
  }
  return rule.teacherStatementSource === 'translated-paraphrase'
    ? 'translated-paraphrase'
    : 'operator-interpretation';
}

function extractTeacherTerminology(rule: StudyRule): string[] {
  const haystack = `${rule.title} ${rule.plainMeaning} ${rule.observableCondition} ${rule.teacherStatement}`.toLowerCase();
  const catalog: Array<[RegExp, string]> = [
    [/impulse|correction|\bici\b|1\s*[-–]\s*2\s*[-–]\s*3/i, 'ICI (1-2-3)'],
    [/two-candle|2-candle|second bearish|second bullish/i, 'Two-candle retracement'],
    [/wick-only|body close|close below|close above/i, 'Body-close confirmation'],
    [/mother candle|inside bar|opposite boundary/i, 'Mother-range inside bar'],
    [/engulf/i, 'Engulfing retracement'],
    [/\bbos\b|break of structure/i, 'BOS'],
    [/\bchoch\b|\bmss\b|market structure shift/i, 'CHoCH / MSS'],
    [/breaker/i, 'Breaker block'],
    [/order block|\bob\b/i, 'Order block'],
    [/fair value gap|\bfvg\b|imbalance/i, 'Fair Value Gap (FVG)'],
    [/sweep|liquidity/i, 'Liquidity sweep'],
    [/mitigat/i, 'Mitigation'],
    [/\bsbt\b|model\s*[1-8]/i, 'SBT model'],
    [/\bfib\b|fibonacci|1\.618|0\.618/i, 'Fibonacci anchor'],
    [/session|london|new york|asian|tokyo/i, 'Market session'],
    [/risk|1[–-]2%|1:2/i, 'Risk management'],
  ];
  const terms: string[] = [];
  for (const [re, label] of catalog) {
    if (re.test(haystack) && !terms.includes(label)) {
      terms.push(label);
    }
  }
  return terms.length > 0 ? terms : ['Structure criterion'];
}

function extractTimeframeApplicability(rule: StudyRule, card?: TopicCard): string[] {
  const combined = `${rule.plainMeaning} ${rule.observableCondition} ${card?.diagram?.timeframeLabel ?? ''}`;
  const matches = combined.match(/\b(M1|M2|M3|M5|M15|M30|M45|H1|H4|D1|W1|MN)\b/gi);
  if (!matches || matches.length === 0) return ['Multi-timeframe (structure-based)'];
  return Array.from(new Set(matches.map((m) => m.toUpperCase())));
}

function resolveVerifiedSeconds(
  timestamp: string | undefined,
  timestampVerified: boolean | undefined,
): { timestamp: string; seconds: number | null; timestampVerified: boolean } {
  const trimmed = (timestamp ?? '').trim();
  if (timestampVerified === false || !trimmed) {
    return { timestamp: '', seconds: null, timestampVerified: false };
  }
  // Preserve genuine 00:00 explicitly!
  if (/^0{1,2}:00(?::00)?$/.test(trimmed)) {
    return { timestamp: '00:00', seconds: 0, timestampVerified: true };
  }
  const sec = parseTimestampSeconds(trimmed);
  return {
    timestamp: trimmed,
    seconds: sec,
    timestampVerified: true,
  };
}

function resolveRecordingRef(
  lecture: LectureRecord | undefined,
  recordingName: string | undefined,
): { recordingId?: string; recordingName?: string } {
  if (!lecture) return recordingName ? { recordingName } : {};
  const recs = lecture.assets.recordings ?? [];
  if (recs.length === 0) {
    if (!recordingName && !lecture.assets.videoName) return {};
    return {
      recordingId: `L${padLecture(lecture.lectureNumber)}-REC-1`,
      recordingName: recordingName ?? lecture.assets.videoName,
    };
  }
  const matched = recordingName
    ? recs.find((r) => r.name === recordingName)
    : recs[0];
  if (!matched) {
    return {
      recordingId: recs[0].id,
      recordingName: recordingName ?? recs[0].name,
    };
  }
  return {
    recordingId: matched.id,
    recordingName: matched.name,
  };
}

export function auditSbtModelsAgainstCourse(
  state: StudyDeskState,
): CoursePackSbtModelEntry[] {
  const importedLecs = state.lectures.filter((l) => l.status === 'imported');
  const searchableByLec = importedLecs.map((lec) => ({
    code: lec.code,
    text: [
      lec.title,
      lec.detailedNotesRaw,
      ...lec.topicCards.map((c) => `${c.title} ${c.shortExplanation}`),
      ...lec.translationLines.map((t) => t.text),
    ]
      .join(' ')
      .toLowerCase(),
  }));

  return Array.from({ length: 8 }, (_, idx) => {
    const modelNumber = idx + 1;
    const regex = new RegExp(`\\b(?:sbt|model)\\s*[-_#:]?\\s*0?${modelNumber}\\b`, 'i');
    const matchingLecs = searchableByLec
      .filter((item) => regex.test(item.text))
      .map((item) => item.code);

    const matchingRules = state.rules.filter(
      (r) =>
        regex.test(`${r.title} ${r.plainMeaning} ${r.teacherStatement}`) &&
        r.approvalStateSafe !== 'missing',
    );

    if (matchingLecs.length > 0 && matchingRules.length > 0) {
      return {
        modelNumber,
        modelName: `SBT Model ${modelNumber}`,
        verificationStatus: 'verified-in-course',
        lectureRefs: matchingLecs,
        notes: `Explicitly referenced in imported course materials (${matchingLecs.join(', ')}).`,
      };
    }
    if (matchingLecs.length > 0) {
      return {
        modelNumber,
        modelName: `SBT Model ${modelNumber}`,
        verificationStatus: 'partial-reference',
        lectureRefs: matchingLecs,
        notes: `Mentioned in imported text (${matchingLecs.join(', ')}), awaiting dedicated approved rule wording.`,
      };
    }
    return {
      modelNumber,
      modelName: `SBT Model ${modelNumber}`,
      verificationStatus: 'unverified-pending-import',
      lectureRefs: [],
      notes:
        'Not yet imported in local lecture materials. Identity stays unverified until its lecture folder is imported.',
    };
  });
}

// Type guard helper for strict optional property check
declare module '../types/study' {
  interface StudyRule {
    approvalStateSafe?: string;
  }
}

export interface BuildCoursePackOptions {
  publishedAt?: string;
  includeDraftsForStudyPreview?: boolean;
  ruleIdsFilter?: string[];
  scopeLabel?: string;
}

export function buildCoursePackV1(
  state: StudyDeskState,
  options: BuildCoursePackOptions = {},
): CoursePackV1 {
  const publishedAt = options.publishedAt ?? new Date().toISOString();
  const includeDrafts = Boolean(options.includeDraftsForStudyPreview);
  const existingHistory = state.coursePackHistory ?? [];
  const nextPackVersion =
    existingHistory.length > 0
      ? Math.max(...existingHistory.map((h) => h.packVersion)) + 1
      : 1;

  const lecturesByNum = new Map(
    state.lectures.map((l) => [l.lectureNumber, l]),
  );

  const candidateRules = state.rules.filter((rule) => {
    if (options.ruleIdsFilter && options.ruleIdsFilter.length > 0) {
      if (!options.ruleIdsFilter.includes(rule.id)) return false;
    }
    if (includeDrafts) return true;
    return (
      Boolean(rule.approvedSnapshot) &&
      rule.approvedSnapshot!.approvedWording.trim().length > 0 &&
      rule.approvedSnapshot!.evidenceStatus !== 'unresolved'
    );
  });

  const packedRules: CoursePackRule[] = candidateRules.map((rule) => {
    const lec = lecturesByNum.get(rule.lectureNumber);
    const card = lec?.topicCards.find(
      (c) => c.id === rule.relatedTopicCardId || c.linkedRuleId === rule.id,
    );
    const snap = rule.approvedSnapshot;
    const useSnap = Boolean(snap) && !includeDrafts;

    const rawTs = useSnap ? snap!.sourceTimestamp : rule.timestamp;
    const tsInfo = resolveVerifiedSeconds(rawTs, rule.timestampVerified);
    const recRef = resolveRecordingRef(
      lec,
      rule.recordingName ?? card?.recordingName,
    );

    const linkedQuestions: CoursePackRule['unresolvedQuestions'] =
      state.openQuestions
        .filter((q) => q.linkedRuleId === rule.id || q.lectureNumber === rule.lectureNumber)
        .slice(0, 6)
        .map((q) => {
          const qRec = resolveRecordingRef(lec, q.recordingName);
          return {
            questionId: q.id,
            title: q.title,
            question: q.question,
            status: q.status,
            timestamp: q.timestamp,
            ...(qRec.recordingId ? { recordingId: qRec.recordingId } : {}),
          };
        });

    const examples: CoursePackRule['examples'] = [];
    if (card) {
      const cardTs = resolveVerifiedSeconds(
        card.watchExampleTimestamp || card.timestamp,
        card.timestampVerified,
      );
      const cardRec = resolveRecordingRef(lec, card.recordingName);
      examples.push({
        exampleId: card.id,
        title: card.title,
        timestamp: cardTs.timestamp,
        seconds: cardTs.seconds,
        timestampVerified: cardTs.timestampVerified,
        ...(cardRec.recordingId ? { recordingId: cardRec.recordingId } : {}),
        ...(cardRec.recordingName ? { recordingName: cardRec.recordingName } : {}),
        summary: card.shortExplanation,
      });
    }

    const exceptions: string[] = [];
    if (!tsInfo.timestampVerified) {
      exceptions.push('Source timestamp is unverified in local lecture metadata.');
    }
    if (rule.evidenceStatus === 'our-interpretation') {
      exceptions.push('Working operator interpretation — verify against teacher clip before trusting as strict rule.');
    }
    if (rule.evidenceStatus === 'unresolved') {
      exceptions.push('Boundary remains unresolved; see linked Open Questions.');
    }
    if (rule.reviewState === 'in-review' && snap) {
      exceptions.push(
        `Newer edit (v${rule.version}) is in review; exporting earlier explicitly approved v${snap.version} snapshot.`,
      );
    }

    return {
      ruleId: rule.id,
      ruleVersion: useSnap ? snap!.version : rule.version,
      lectureNumber: rule.lectureNumber,
      lectureCode: `L${padLecture(rule.lectureNumber)}`,
      ...(recRef.recordingId ? { recordingId: recRef.recordingId } : {}),
      ...(recRef.recordingName ? { recordingName: recRef.recordingName } : {}),
      topic: card?.title ?? (lec?.titleVerified ? lec.title : `Lecture ${padLecture(rule.lectureNumber)}`),
      title: rule.title,
      teacherTerminology: extractTeacherTerminology(rule),
      sourceType: inferCoursePackSourceType(rule),
      approvalState: useSnap ? 'approved' : rule.reviewState,
      ...(useSnap ? { approvedAt: snap!.approvedAt } : rule.approvedAt ? { approvedAt: rule.approvedAt } : {}),
      ...(useSnap
        ? { approvedWording: snap!.approvedWording }
        : rule.approvedWording.trim()
          ? { approvedWording: rule.approvedWording }
          : {}),
      timestamp: tsInfo.timestamp,
      seconds: tsInfo.seconds,
      timestampVerified: tsInfo.timestampVerified,
      conditions: useSnap ? snap!.observableCondition : rule.observableCondition,
      invalidation: useSnap ? snap!.invalidation : rule.invalidation,
      timeframeApplicability: extractTimeframeApplicability(rule, card),
      ...(useSnap && snap!.extremeCandleRef
        ? { extremeCandleRef: snap!.extremeCandleRef }
        : rule.extremeCandleRef
          ? { extremeCandleRef: rule.extremeCandleRef }
          : {}),
      ...(useSnap && snap!.confirmationCandleRef
        ? { confirmationCandleRef: snap!.confirmationCandleRef }
        : rule.confirmationCandleRef
          ? { confirmationCandleRef: rule.confirmationCandleRef }
          : {}),
      examples,
      exceptions,
      unresolvedQuestions: linkedQuestions,
      ...(rule.evidenceStatus !== 'teacher-stated'
        ? {
            disputedOrResearchNote:
              rule.aiInterpretation ||
              'Marked as operator interpretation or research hypothesis; do not treat as verified teacher quote.',
          }
        : {}),
    };
  });

  const referencedLectures = new Set<number>([
    ...packedRules.map((r) => r.lectureNumber),
    ...state.lectures.filter((l) => l.status === 'imported').map((l) => l.lectureNumber),
  ]);

  const packedLectures: CoursePackLecture[] = state.lectures
    .filter((l) => referencedLectures.has(l.lectureNumber))
    .map((lec) => {
      const recs =
        lec.assets.recordings && lec.assets.recordings.length > 0
          ? lec.assets.recordings.map((r, idx) => ({
              recordingId: r.id || `L${padLecture(lec.lectureNumber)}-REC-${idx + 1}`,
              name: r.name,
              ...(r.durationSeconds ? { durationSeconds: r.durationSeconds } : {}),
              ...(r.durationLabel ? { durationLabel: r.durationLabel } : {}),
            }))
          : lec.assets.videoName
            ? [
                {
                  recordingId: `L${padLecture(lec.lectureNumber)}-REC-1`,
                  name: lec.assets.videoName,
                  ...(lec.durationSeconds ? { durationSeconds: lec.durationSeconds } : {}),
                  ...(lec.durationLabel ? { durationLabel: lec.durationLabel } : {}),
                },
              ]
            : [];

      const studyTopics = lec.topicCards.map((c) => {
        const tsInfo = resolveVerifiedSeconds(c.timestamp, c.timestampVerified);
        const recRef = resolveRecordingRef(lec, c.recordingName);
        return {
          topicId: c.id,
          title: c.title,
          timestamp: tsInfo.timestamp,
          seconds: tsInfo.seconds,
          timestampVerified: tsInfo.timestampVerified,
          ...(recRef.recordingId ? { recordingId: recRef.recordingId } : {}),
          ...(recRef.recordingName ? { recordingName: recRef.recordingName } : {}),
          ...(c.linkedRuleId ? { linkedRuleId: c.linkedRuleId } : {}),
        };
      });

      return {
        lectureNumber: lec.lectureNumber,
        lectureCode: lec.code,
        title: lec.title,
        titleVerified: lec.titleVerified,
        status: lec.status,
        recordings: recs,
        studyTopics,
      };
    });

  const packedQuestions: CoursePackOpenQuestion[] = state.openQuestions.map((q) => {
    const lec = lecturesByNum.get(q.lectureNumber);
    const recRef = resolveRecordingRef(lec, q.recordingName);
    return {
      id: q.id,
      lectureNumber: q.lectureNumber,
      lectureCode: `L${padLecture(q.lectureNumber)}`,
      ...(recRef.recordingId ? { recordingId: recRef.recordingId } : {}),
      timestamp: q.timestamp,
      title: q.title,
      question: q.question,
      whyItMatters: q.whyItMatters,
      status: q.status,
      resolutionWording: q.resolutionWording,
      ...(q.linkedRuleId ? { linkedRuleId: q.linkedRuleId } : {}),
    };
  });

  const approvedCount = packedRules.filter((r) => r.approvalState === 'approved').length;
  const sig = deterministicPackHash(
    `${nextPackVersion}|${publishedAt}|${packedRules.map((r) => `${r.ruleId}:${r.ruleVersion}:${r.approvalState}`).join(',')}`,
  );

  return {
    schemaVersion: 'course-pack.v1',
    packId: `CP-v1-${nextPackVersion}-${sig}`,
    packVersion: nextPackVersion,
    publishedAt,
    course: 'MS Trader — 18-Lecture Trading Course',
    sourceApp: 'ms-trader-study-desk',
    includesUnapprovedDrafts: includeDrafts && packedRules.some((r) => r.approvalState !== 'approved'),
    scopeLabel:
      options.scopeLabel ??
      (includeDrafts
        ? 'Study reference pack (includes labeled drafts/in-review rules — Trady must only auto-mark approved rules)'
        : 'Approved rules only (safe for Trady automated scanner mapping)'),
    approvedRuleCount: approvedCount,
    totalRuleCount: packedRules.length,
    lectures: packedLectures,
    rules: packedRules,
    sbtModels: auditSbtModelsAgainstCourse(state),
    openQuestions: packedQuestions,
  };
}

export function publishCoursePackV1(
  state: StudyDeskState,
  options: BuildCoursePackOptions = {},
): { nextState: StudyDeskState; publishedPack: CoursePackV1 } {
  const pack = buildCoursePackV1(state, options);
  const entry: CoursePackHistoryEntry = {
    packId: pack.packId,
    packVersion: pack.packVersion,
    publishedAt: pack.publishedAt,
    scopeLabel: pack.scopeLabel,
    approvedRuleCount: pack.approvedRuleCount,
    ruleIds: pack.rules.map((r) => r.ruleId),
    packSnapshot: pack,
  };
  return {
    publishedPack: pack,
    nextState: {
      ...state,
      coursePackHistory: [entry, ...(state.coursePackHistory ?? [])].slice(0, 20),
    },
  };
}

function stripSensitiveFieldsDeep(
  value: unknown,
  strippedOut: string[],
  prefix = '',
): unknown {
  if (Array.isArray(value)) {
    return value.map((item, idx) =>
      stripSensitiveFieldsDeep(item, strippedOut, `${prefix}[${idx}]`),
    );
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        strippedOut.push(prefix ? `${prefix}.${k}` : k);
        continue;
      }
      out[k] = stripSensitiveFieldsDeep(v, strippedOut, prefix ? `${prefix}.${k}` : k);
    }
    return out;
  }
  return value;
}

export function validateAndImportChartMomentV1(
  state: StudyDeskState,
  rawJsonOrObject: string | unknown,
  importedAt = new Date().toISOString(),
): {
  ok: true;
  nextState: StudyDeskState;
  record: ImportedChartMomentRecord;
  duplicateUpdated: boolean;
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown = rawJsonOrObject;
  if (typeof rawJsonOrObject === 'string') {
    const trimmed = rawJsonOrObject.trim();
    if (!trimmed) {
      return { ok: false, error: 'ChartMoment JSON is empty.' };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      return {
        ok: false,
        error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`,
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'ChartMoment payload must be a JSON object.' };
  }

  const strippedSensitiveKeys: string[] = [];
  const sanitized = stripSensitiveFieldsDeep(parsed, strippedSensitiveKeys) as Record<
    string,
    unknown
  >;

  if (sanitized.schemaVersion !== 'chart-moment.v1') {
    return {
      ok: false,
      error: `Incompatible schemaVersion "${String(sanitized.schemaVersion ?? 'missing')}". Expected "chart-moment.v1".`,
    };
  }

  const snapshotId =
    typeof sanitized.snapshotId === 'string' && sanitized.snapshotId.trim()
      ? sanitized.snapshotId.trim()
      : typeof sanitized.momentId === 'string' && sanitized.momentId.trim()
        ? sanitized.momentId.trim()
        : '';
  if (!snapshotId) {
    return { ok: false, error: 'ChartMoment v1 requires a non-empty snapshotId.' };
  }

  const rawInstrument = (sanitized.instrument ?? {}) as Record<string, unknown>;
  const resolvedSymbol =
    typeof rawInstrument.symbol === 'string' && rawInstrument.symbol.trim()
      ? rawInstrument.symbol.trim()
      : typeof sanitized.symbol === 'string' && sanitized.symbol.trim()
        ? sanitized.symbol.trim()
        : '';
  const resolvedVenue =
    typeof rawInstrument.venue === 'string' && rawInstrument.venue.trim()
      ? rawInstrument.venue.trim()
      : typeof sanitized.venue === 'string' && sanitized.venue.trim()
        ? sanitized.venue.trim()
        : '';

  if (!resolvedSymbol || !resolvedVenue) {
    return {
      ok: false,
      error: 'ChartMoment v1 requires instrument.symbol and instrument.venue.',
    };
  }

  if (typeof sanitized.decisionTimeUtc !== 'string' || !sanitized.decisionTimeUtc.trim()) {
    return { ok: false, error: 'ChartMoment v1 requires decisionTimeUtc (ISO UTC string).' };
  }

  const rawTimeframes = sanitized.timeframes as Record<string, unknown> | undefined;
  if (!rawTimeframes || typeof rawTimeframes !== 'object' || Object.keys(rawTimeframes).length === 0) {
    return {
      ok: false,
      error: 'ChartMoment v1 requires at least one timeframe entry with visibleCandles.',
    };
  }

  const normalizeCandle = (raw: Record<string, unknown>): ChartMomentCandle => {
    const rawTimeUtc = typeof raw.timeUtc === 'string' && raw.timeUtc.trim() ? raw.timeUtc.trim() : '';
    const openMs =
      typeof raw.openTimeMs === 'number' && Number.isFinite(raw.openTimeMs)
        ? raw.openTimeMs
        : typeof raw.timeSec === 'number' && Number.isFinite(raw.timeSec)
          ? raw.timeSec * 1000
          : typeof raw.closeTimeMs === 'number' && Number.isFinite(raw.closeTimeMs)
            ? raw.closeTimeMs
            : undefined;
    const timeUtc =
      rawTimeUtc ||
      (openMs !== undefined ? new Date(openMs).toISOString() : sanitized.decisionTimeUtc as string);
    const isForming = Boolean(raw.isForming);
    const isClosed = typeof raw.isClosed === 'boolean' ? raw.isClosed : !isForming;

    return {
      timeUtc,
      open: Number(raw.open),
      high: Number(raw.high),
      low: Number(raw.low),
      close: Number(raw.close),
      ...(typeof raw.volume === 'number' ? { volume: raw.volume } : {}),
      isClosed,
      isForming,
    };
  };

  const normalizedTimeframes: Record<string, ChartMomentV1['timeframes'][string]> = {};
  for (const [tfKey, tfVal] of Object.entries(rawTimeframes)) {
    const tfObj = tfVal as Record<string, unknown> | null;
    if (!tfObj || !Array.isArray(tfObj.visibleCandles) || tfObj.visibleCandles.length === 0) {
      return {
        ok: false,
        error: `Timeframe "${tfKey}" must include a non-empty visibleCandles array.`,
      };
    }
    const visibleCandles = (tfObj.visibleCandles as Array<Record<string, unknown>>).map(
      normalizeCandle,
    );
    const futureCandles = Array.isArray(tfObj.futureCandles)
      ? (tfObj.futureCandles as Array<Record<string, unknown>>).map(normalizeCandle)
      : undefined;
    const observedMarks = Array.isArray(tfObj.observedMarks)
      ? (tfObj.observedMarks as ChartMomentMark[])
      : Array.isArray(sanitized.observedMarks)
        ? (sanitized.observedMarks as ChartMomentMark[])
        : [];

    normalizedTimeframes[tfKey] = {
      timeframe:
        typeof tfObj.timeframe === 'string' && tfObj.timeframe.trim()
          ? tfObj.timeframe.trim()
          : tfKey,
      ...(typeof tfObj.derived === 'boolean' ? { derived: tfObj.derived } : {}),
      visibleCandles,
      ...(futureCandles && futureCandles.length > 0 ? { futureCandles } : {}),
      observedMarks,
    };
  }

  let normalizedPlan: ChartMomentPlan | undefined;
  if (sanitized.candidatePlan && typeof sanitized.candidatePlan === 'object') {
    const rawPlan = sanitized.candidatePlan as Record<string, unknown>;
    const rawSide =
      typeof rawPlan.direction === 'string'
        ? rawPlan.direction
        : typeof rawPlan.side === 'string'
          ? rawPlan.side
          : 'wait';
    const normalizedDirection: ChartMomentPlan['direction'] =
      /long|buy/i.test(rawSide)
        ? 'long'
        : /short|sell/i.test(rawSide)
          ? 'short'
          : 'wait';

    const statusSource =
      typeof rawPlan.status === 'string'
        ? rawPlan.status
        : typeof rawPlan.statusLabel === 'string'
          ? rawPlan.statusLabel
          : 'WAIT';
    const normalizedStatus: ChartMomentPlan['status'] =
      /FILLED/i.test(statusSource)
        ? 'FILLED'
        : /CONFIRMED/i.test(statusSource) && !/WAIT/i.test(statusSource)
          ? 'CONFIRMED'
          : 'WAIT';

    normalizedPlan = {
      direction: normalizedDirection,
      status: normalizedStatus,
      ...(typeof rawPlan.planningReferencePrice === 'number'
        ? { planningReferencePrice: rawPlan.planningReferencePrice }
        : typeof rawPlan.referencePrice === 'number'
          ? { planningReferencePrice: rawPlan.referencePrice }
          : {}),
      ...(typeof rawPlan.entryPrice === 'number' ? { entryPrice: rawPlan.entryPrice } : {}),
      ...(typeof rawPlan.stopPrice === 'number'
        ? { stopPrice: rawPlan.stopPrice }
        : typeof rawPlan.stopLoss === 'number'
          ? { stopPrice: rawPlan.stopLoss }
          : {}),
      ...(typeof rawPlan.tp1Price === 'number' ? { tp1Price: rawPlan.tp1Price } : {}),
      ...(typeof rawPlan.runnerTargetPrice === 'number'
        ? { runnerTargetPrice: rawPlan.runnerTargetPrice }
        : {}),
      ...(typeof rawPlan.opposingReferencePrice === 'number'
        ? { opposingReferencePrice: rawPlan.opposingReferencePrice }
        : {}),
      ...(rawPlan.fibAnchors
        ? { fibAnchors: rawPlan.fibAnchors as ChartMomentPlan['fibAnchors'] }
        : {}),
      ...(typeof rawPlan.notes === 'string'
        ? { notes: rawPlan.notes }
        : typeof rawPlan.invalidationText === 'string'
          ? { notes: rawPlan.invalidationText }
          : {}),
    };
  }

  const ruleVersionsMap =
    sanitized.ruleVersions && typeof sanitized.ruleVersions === 'object'
      ? (sanitized.ruleVersions as Record<string, unknown>)
      : undefined;
  const normalizedLinkedRuleIds = Array.isArray(sanitized.linkedRuleIds)
    ? (sanitized.linkedRuleIds as unknown[])
        .map((entry) => {
          if (typeof entry === 'string' && entry.trim()) {
            const ruleId = entry.trim();
            const rawVer = ruleVersionsMap?.[ruleId];
            const parsedVer =
              typeof rawVer === 'number'
                ? rawVer
                : typeof rawVer === 'string'
                  ? Number.parseInt(rawVer.replace(/[^\d]/g, ''), 10) || 1
                  : 1;
            return { ruleId, ruleVersion: parsedVer };
          }
          if (entry && typeof entry === 'object' && 'ruleId' in entry) {
            const obj = entry as { ruleId?: unknown; ruleVersion?: unknown };
            if (typeof obj.ruleId === 'string' && obj.ruleId.trim()) {
              return {
                ruleId: obj.ruleId.trim(),
                ruleVersion: typeof obj.ruleVersion === 'number' ? obj.ruleVersion : 1,
              };
            }
          }
          return null;
        })
        .filter((x): x is { ruleId: string; ruleVersion: number } => Boolean(x))
    : undefined;

  const moment: ChartMomentV1 = {
    ...(sanitized as unknown as ChartMomentV1),
    snapshotId,
    instrument: {
      ...(rawInstrument as unknown as ChartMomentV1['instrument']),
      symbol: resolvedSymbol,
      venue: resolvedVenue,
      displayName:
        typeof rawInstrument.displayName === 'string' && rawInstrument.displayName.trim()
          ? rawInstrument.displayName.trim()
          : resolvedSymbol,
      assetClass:
        (rawInstrument.assetClass as ChartMomentV1['instrument']['assetClass']) ?? 'other',
      quoteCurrency:
        typeof rawInstrument.quoteCurrency === 'string' && rawInstrument.quoteCurrency.trim()
          ? rawInstrument.quoteCurrency.trim()
          : 'USD',
    },
    primaryTimeframe:
      typeof sanitized.primaryTimeframe === 'string' && sanitized.primaryTimeframe.trim()
        ? sanitized.primaryTimeframe.trim()
        : Object.keys(normalizedTimeframes)[0],
    timeframes: normalizedTimeframes,
    ...(normalizedPlan ? { candidatePlan: normalizedPlan } : {}),
    ...(normalizedLinkedRuleIds ? { linkedRuleIds: normalizedLinkedRuleIds } : {}),
  };
  const existingList = state.chartMoments ?? [];
  const existing = existingList.find((m) => m.snapshotId === snapshotId);

  const record: ImportedChartMomentRecord = {
    snapshotId,
    importedAt: existing?.importedAt ?? importedAt,
    moment,
    strippedSensitiveKeys,
    // Retain operator's existing notes, blind marks, pinned lesson, and open questions on re-import!
    operatorNotes: existing?.operatorNotes ?? '',
    futureRevealed: existing?.futureRevealed ?? false,
    scannerRevealed: existing?.scannerRevealed ?? false,
    userBlindMarks: existing?.userBlindMarks ?? {
      '1': { slot: '1', status: 'unconfirmed' },
      '2': { slot: '2', status: 'unconfirmed' },
      '3': { slot: '3', status: 'unconfirmed' },
    },
    ...(existing?.pinnedLesson ? { pinnedLesson: existing.pinnedLesson } : {}),
    linkedOpenQuestionIds: existing?.linkedOpenQuestionIds ?? [],
  };

  const nextList = existing
    ? existingList.map((m) => (m.snapshotId === snapshotId ? record : m))
    : [record, ...existingList];

  return {
    ok: true,
    nextState: {
      ...state,
      chartMoments: nextList,
    },
    record,
    duplicateUpdated: Boolean(existing),
  };
}

export function validateCandidatePlan(
  moment: ChartMomentV1,
  state?: StudyDeskState,
  pinnedLesson?: { lectureNumber: number; cardId: string; label: string },
): {
  priceFieldLabel: 'Planning reference' | 'Last close' | 'Actual entry';
  lifecycleEvents: Array<{ stage: 'Setup confirmation' | 'Order submission' | 'Fill'; label: string; active: boolean }>;
  validatedRunnerTarget?: number;
  opposingReferenceLabel?: string;
  fibComputation?: {
    anchor0: number;
    anchor1: number;
    extension1618: number;
    scopedToInstrument: string;
    isLecture15Example: boolean;
  };
  resolvedLessonCard?: {
    lectureNumber: number;
    cardId: string;
    title: string;
    isPinnedReference: boolean;
  };
  issues: ChartMomentSanityIssue[];
} {
  const issues: ChartMomentSanityIssue[] = [];
  const plan: ChartMomentPlan | undefined = moment.candidatePlan;

  const isWait = !plan || plan.status === 'WAIT' || plan.direction === 'wait';
  const isFilled = plan?.status === 'FILLED';
  const priceFieldLabel: 'Planning reference' | 'Last close' | 'Actual entry' = isFilled
    ? 'Actual entry'
    : plan?.planningReferencePrice !== undefined || plan?.entryPrice !== undefined
      ? 'Planning reference'
      : 'Last close';

  if (isWait && plan?.entryPrice !== undefined) {
    issues.push({
      id: 'wait-entry-label',
      severity: 'warning',
      category: 'wait-label',
      title: 'WAIT state cannot display "Actual entry"',
      detail: `Setup is in WAIT (${plan.entryPrice}). Relabeled as "Planning reference" / "Last close" until a real fill occurs.`,
    });
  }

  const lifecycleEvents: Array<{
    stage: 'Setup confirmation' | 'Order submission' | 'Fill';
    label: string;
    active: boolean;
  }> = [
    {
      stage: 'Setup confirmation',
      label: plan?.status === 'CONFIRMED' || plan?.status === 'FILLED' ? 'Confirmed' : 'Pending confirmation',
      active: plan?.status === 'CONFIRMED' || plan?.status === 'FILLED',
    },
    {
      stage: 'Order submission',
      label: plan?.status === 'FILLED' ? 'Submitted (manual paper)' : 'Not submitted',
      active: plan?.status === 'FILLED',
    },
    {
      stage: 'Fill',
      label: plan?.status === 'FILLED' ? 'Filled' : 'No fill recorded',
      active: plan?.status === 'FILLED',
    },
  ];

  let validatedRunnerTarget = plan?.runnerTargetPrice;
  let opposingReferenceLabel: string | undefined;

  if (plan) {
    const refEntry =
      plan.entryPrice ??
      plan.planningReferencePrice ??
      moment.timeframes[moment.primaryTimeframe]?.visibleCandles.slice(-1)[0]?.close;

    if (
      plan.direction === 'short' &&
      refEntry !== undefined &&
      plan.runnerTargetPrice !== undefined &&
      plan.runnerTargetPrice > refEntry
    ) {
      issues.push({
        id: 'short-target-direction',
        severity: 'error',
        category: 'target-direction',
        title: 'Invalid upside runner target on SHORT plan',
        detail: `Short plan around ${refEntry.toFixed(2)} cannot use ${plan.runnerTargetPrice.toFixed(2)} as a downside runner target. Reclassified as an opposing upside reference only.`,
      });
      validatedRunnerTarget = undefined;
      opposingReferenceLabel = `Opposing upside reference: ${plan.runnerTargetPrice.toFixed(2)}`;
    }

    if (
      plan.direction === 'long' &&
      refEntry !== undefined &&
      plan.runnerTargetPrice !== undefined &&
      plan.runnerTargetPrice < refEntry
    ) {
      issues.push({
        id: 'long-target-direction',
        severity: 'error',
        category: 'target-direction',
        title: 'Invalid downside runner target on LONG plan',
        detail: `Long plan around ${refEntry.toFixed(2)} cannot use ${plan.runnerTargetPrice.toFixed(2)} as an upside runner target. Reclassified as an opposing downside reference only.`,
      });
      validatedRunnerTarget = undefined;
      opposingReferenceLabel = `Opposing downside reference: ${plan.runnerTargetPrice.toFixed(2)}`;
    }

    if (plan.opposingReferencePrice !== undefined && !opposingReferenceLabel) {
      opposingReferenceLabel = `Opposing ${plan.direction === 'short' ? 'upside' : 'downside'} reference: ${plan.opposingReferencePrice.toFixed(2)}`;
    }
  }

  let fibComputation:
    | {
        anchor0: number;
        anchor1: number;
        extension1618: number;
        scopedToInstrument: string;
        isLecture15Example: boolean;
      }
    | undefined;

  if (plan?.fibAnchors) {
    const { anchor0Price, anchor1Price, instrument, exampleId } = plan.fibAnchors;
    const isLecture15Example =
      Math.abs(anchor0Price - 3216.41) < 0.01 && Math.abs(anchor1Price - 3257.12) < 0.01;
    // Standard measured 1.618 extension: anchor0 + 1.618 * (anchor1 - anchor0)
    const computed1618 = Number(
      (anchor0Price + 1.618 * (anchor1Price - anchor0Price)).toFixed(2),
    );

    if (
      instrument &&
      instrument.toUpperCase() !== moment.instrument.symbol.toUpperCase()
    ) {
      issues.push({
        id: 'fib-instrument-mismatch',
        severity: 'error',
        category: 'fib-anchor',
        title: 'Cross-instrument Fib anchor leak blocked',
        detail: `Fib anchors from ${instrument} (${anchor0Price} → ${anchor1Price}) cannot be projected onto ${moment.instrument.symbol}. Select fresh anchors from ${moment.instrument.symbol} candles.`,
      });
    } else if (
      isLecture15Example &&
      exampleId !== 'L15-FIB-SAMPLE' &&
      moment.linkedLectureNumber !== 15
    ) {
      issues.push({
        id: 'fib-l15-leak',
        severity: 'error',
        category: 'fib-anchor',
        title: 'Lecture 15 sample anchors isolated from unrelated setup',
        detail: `Lecture 15 sample anchors (3216.41 and 3257.12, 1.618 = 3282.28) belong strictly inside Lecture 15. Use candles from this ${moment.instrument.symbol} chart instead.`,
      });
    } else {
      fibComputation = {
        anchor0: anchor0Price,
        anchor1: anchor1Price,
        extension1618: computed1618,
        scopedToInstrument: moment.instrument.symbol,
        isLecture15Example,
      };
    }
  }

  // Lesson card matching check
  let resolvedLessonCard:
    | {
        lectureNumber: number;
        cardId: string;
        title: string;
        isPinnedReference: boolean;
      }
    | undefined;

  if (pinnedLesson) {
    resolvedLessonCard = {
      lectureNumber: pinnedLesson.lectureNumber,
      cardId: pinnedLesson.cardId,
      title: pinnedLesson.label,
      isPinnedReference: true,
    };
  } else if (state && moment.linkedLectureNumber) {
    const lec = state.lectures.find((l) => l.lectureNumber === moment.linkedLectureNumber);
    const card =
      lec?.topicCards.find((c) => c.id === moment.linkedCardId) ??
      lec?.topicCards.find((c) =>
        moment.linkedRuleIds?.some((lr) => lr.ruleId === c.linkedRuleId),
      ) ??
      lec?.topicCards[0];

    if (lec && card) {
      resolvedLessonCard = {
        lectureNumber: lec.lectureNumber,
        cardId: card.id,
        title: card.title,
        isPinnedReference: false,
      };
    } else if (lec) {
      resolvedLessonCard = {
        lectureNumber: lec.lectureNumber,
        cardId: '',
        title: lec.titleVerified ? lec.title : `Lecture ${padLecture(lec.lectureNumber)}`,
        isPinnedReference: false,
      };
    }
  }

  if (
    resolvedLessonCard &&
    !resolvedLessonCard.isPinnedReference &&
    moment.linkedLectureNumber &&
    resolvedLessonCard.lectureNumber !== moment.linkedLectureNumber
  ) {
    issues.push({
      id: 'lesson-mismatch',
      severity: 'warning',
      category: 'lesson-match',
      title: 'Lesson card mismatch detected',
      detail: `Active setup references Lecture ${padLecture(moment.linkedLectureNumber)}, not Lecture ${padLecture(resolvedLessonCard.lectureNumber)}. Pin explicitly if keeping as "Pinned reference".`,
    });
  }

  return {
    priceFieldLabel,
    lifecycleEvents,
    validatedRunnerTarget,
    opposingReferenceLabel,
    fibComputation,
    resolvedLessonCard,
    issues,
  };
}

export function evaluateChartMomentBlindMarking(
  userMarks: Record<MarkingPointSlot, PointMarking>,
  visibleCandles: ChartMomentCandle[],
  scannerMarks: ChartMomentMark[],
): {
  scanner123: Record<MarkingPointSlot, PointMarking | null>;
  firstDisagreement: {
    slot: MarkingPointSlot | 'none';
    summary: string;
  };
} {
  const scanner123: Record<MarkingPointSlot, PointMarking | null> = {
    '1': null,
    '2': null,
    '3': null,
  };

  for (const slot of ['1', '2', '3'] as MarkingPointSlot[]) {
    const matched = scannerMarks.find((m) => m.kind === slot);
    if (matched) {
      const cIdx = visibleCandles.findIndex((c) => c.timeUtc === matched.candleTimeUtc);
      scanner123[slot] = {
        slot,
        status: 'marked',
        candleId: matched.candleTimeUtc,
        label: cIdx >= 0 ? `C${cIdx + 1} (${matched.price})` : `${matched.price}`,
      };
    } else {
      scanner123[slot] = {
        slot,
        status: 'unconfirmed',
        label: 'Still unconfirmed',
      };
    }
  }

  for (const slot of ['1', '2', '3'] as MarkingPointSlot[]) {
    const u = userMarks[slot];
    const s = scanner123[slot];
    if (!s) continue;
    if (u.status !== s.status) {
      return {
        scanner123,
        firstDisagreement: {
          slot,
          summary: `First disagreement at Point ${slot}: you marked "${u.status === 'unconfirmed' ? 'Still unconfirmed' : u.label ?? u.candleId}", while Trady scanner recorded "${s.status === 'unconfirmed' ? 'Still unconfirmed' : s.label ?? s.candleId}".`,
        },
      };
    }
    if (u.status === 'marked' && s.status === 'marked' && u.candleId !== s.candleId) {
      return {
        scanner123,
        firstDisagreement: {
          slot,
          summary: `First disagreement at Point ${slot}: you selected candle ${u.label ?? u.candleId}, while Trady scanner selected ${s.label ?? s.candleId}.`,
        },
      };
    }
  }

  return {
    scanner123,
    firstDisagreement: {
      slot: 'none',
      summary: 'Your blind 1–2–3 marks match the Trady scanner marks at this decision time.',
    },
  };
}

export function saveChartMomentDisagreementToOpenQuestion(
  state: StudyDeskState,
  record: ImportedChartMomentRecord,
  timeframe: string,
  candleTimeUtc: string,
  ruleId: string,
  userNote: string,
): { nextState: StudyDeskState; createdQuestion: OpenQuestion } {
  const { moment } = record;
  const tfData = moment.timeframes[timeframe];
  const evaluation = evaluateChartMomentBlindMarking(
    record.userBlindMarks,
    tfData?.visibleCandles ?? [],
    tfData?.observedMarks ?? [],
  );

  const lectureNumber = moment.linkedLectureNumber ?? 3;
  const ts = moment.linkedTimestamp ?? '';
  const questionId = `OQ-CM-${Date.now()}`;
  const createdQuestion: OpenQuestion = {
    id: questionId,
    lectureNumber,
    timestamp: ts,
    ...(moment.linkedRecordingName ? { recordingName: moment.linkedRecordingName } : {}),
    title: `${moment.instrument.symbol} (${timeframe}) · Candle ${candleTimeUtc} · Rule ${ruleId || 'Unassigned'}`,
    question:
      userNote.trim() ||
      `Disagreement saved from ChartMoment ${moment.snapshotId} on ${moment.instrument.symbol} ${timeframe} at ${candleTimeUtc}: ${evaluation.firstDisagreement.summary}`,
    whyItMatters: `Saved from frozen Trady snapshot (${moment.provider} · decision ${moment.decisionTimeUtc}). Disagreements stay in Open Questions and never auto-approve rules.`,
    status: 'unresolved',
    resolutionWording: '',
    ...(ruleId ? { linkedRuleId: ruleId } : {}),
  };

  const nextMoments = (state.chartMoments ?? []).map((m) =>
    m.snapshotId === record.snapshotId
      ? {
          ...m,
          linkedOpenQuestionIds: [...m.linkedOpenQuestionIds, questionId],
        }
      : m,
  );

  return {
    createdQuestion,
    nextState: {
      ...state,
      chartMoments: nextMoments,
      openQuestions: [createdQuestion, ...state.openQuestions],
    },
  };
}

export function analyzeTeachingSessionChanges(
  state: StudyDeskState,
  incomingLectureNumber: number,
  incomingTitle: string,
  incomingNotesText: string,
): TeachingSessionDiff[] {
  const lines = incomingNotesText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const diffs: TeachingSessionDiff[] = [];
  const contradictionCue = /\b(never|do not|don't|instead|cancel|invalid|not valid|reject|not sufficient|contrary|only if|wrong)\b/i;
  const clarificationCue = /\b(clarif|confirm|also|when|mirror|exception|specifically|remember|define|requires)\b/i;

  for (const rule of state.rules) {
    const keywords = [
      ...rule.title.toLowerCase().split(/[^a-z0-9]+/),
      ...extractTeacherTerminology(rule).join(' ').toLowerCase().split(/[^a-z0-9]+/),
    ].filter((w) => w.length >= 4);

    const matchedLine = lines.find((line) => {
      const lower = line.toLowerCase();
      return keywords.filter((kw) => lower.includes(kw)).length >= 2;
    });

    if (!matchedLine) continue;

    const tsMatch = matchedLine.match(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/);
    const isContradiction = contradictionCue.test(matchedLine);
    const isClarification = clarificationCue.test(matchedLine);
    if (!isContradiction && !isClarification && rule.lectureNumber === incomingLectureNumber) {
      continue;
    }

    diffs.push({
      id: `TSD-L${padLecture(incomingLectureNumber)}-${rule.id}`,
      lectureNumber: incomingLectureNumber,
      lectureCode: `L${padLecture(incomingLectureNumber)}`,
      sessionTitle: incomingTitle,
      targetRuleId: rule.id,
      targetRuleTitle: rule.title,
      relation: isContradiction ? 'contradicts' : 'clarifies',
      summary: matchedLine.slice(0, 220),
      sourceTimestamp: tsMatch?.[1] ?? '00:00',
      reviewed: false,
    });
  }

  return diffs.slice(0, 12);
}

export function parseTradyDeepLink(search: string): DeepLinkTarget | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const lectureRaw = params.get('lecture') ?? params.get('lec');
  const recordingName = params.get('recording') ?? params.get('recordingName') ?? undefined;
  const recordingId = params.get('recordingId') ?? undefined;
  const ts = params.get('ts') ?? params.get('timestamp') ?? undefined;
  const secondsRaw = params.get('seconds');
  const cardId = params.get('card') ?? params.get('cardId') ?? undefined;
  const ruleId = params.get('rule') ?? params.get('ruleId') ?? undefined;
  const returnUrl = params.get('returnUrl') ?? undefined;
  const fromApp = params.get('from') ?? undefined;
  const viewRaw = params.get('view') ?? undefined;

  if (!lectureRaw && !cardId && !ruleId && !viewRaw) {
    return null;
  }

  const parsedLec = lectureRaw ? Number.parseInt(lectureRaw, 10) : undefined;
  const lectureNumber =
    parsedLec && Number.isFinite(parsedLec) && parsedLec >= 1 && parsedLec <= 18
      ? parsedLec
      : undefined;

  // Preserve genuine 00:00 / seconds=0 explicitly
  let seconds: number | undefined;
  let normalizedTs = ts;
  if (secondsRaw !== null && secondsRaw.trim() !== '') {
    const n = Number(secondsRaw);
    if (Number.isFinite(n) && n >= 0) {
      seconds = Math.floor(n);
      if (!normalizedTs) {
        normalizedTs = formatTimestamp(seconds);
      }
    }
  } else if (ts !== undefined && ts.trim() !== '') {
    seconds = parseTimestampSeconds(ts);
  }

  const allowedViews = new Set([
    'deep-study',
    'quick-review',
    'chart-moments',
    'market-sessions',
    'ask-course',
  ]);
  const view =
    viewRaw && allowedViews.has(viewRaw)
      ? (viewRaw as DeepLinkTarget['view'])
      : lectureNumber || cardId || ruleId
        ? 'deep-study'
        : undefined;

  return {
    view,
    lectureNumber,
    recordingName,
    recordingId,
    timestamp: normalizedTs,
    seconds,
    cardId,
    ruleId,
    returnUrl,
    fromApp,
  };
}

export function getMarketSessionsStatus(utcNow: Date = new Date()): {
  utcIso: string;
  utcClockLabel: string;
  isWeekend: boolean;
  windows: MarketSessionWindow[];
} {
  const day = utcNow.getUTCDay(); // 0=Sun, 6=Sat
  const hour = utcNow.getUTCHours();
  const minute = utcNow.getUTCMinutes();
  const totalMinutes = hour * 60 + minute;

  // FX / Metals market roughly closed Fri 22:00 UTC -> Sun 22:00 UTC
  const isWeekend =
    day === 6 ||
    (day === 5 && totalMinutes >= 22 * 60) ||
    (day === 0 && totalMinutes < 22 * 60);

  const checkWindow = (openH: number, openM: number, closeH: number, closeM: number): boolean => {
    if (isWeekend) return false;
    const start = openH * 60 + openM;
    const end = closeH * 60 + closeM;
    if (start < end) {
      return totalMinutes >= start && totalMinutes < end;
    }
    return totalMinutes >= start || totalMinutes < end;
  };

  const formatCountdown = (targetH: number, targetM: number, currentlyOpen: boolean): string => {
    if (isWeekend) return 'Closed (Weekend)';
    const targetMin = targetH * 60 + targetM;
    let diff = targetMin - totalMinutes;
    if (diff < 0) diff += 24 * 60;
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    return `${currentlyOpen ? 'Closes' : 'Opens'} in ${h}h ${String(m).padStart(2, '0')}m`;
  };

  const sydneyOpen = checkWindow(22, 0, 7, 0);
  const tokyoOpen = checkWindow(0, 0, 9, 0);
  const londonOpen = checkWindow(8, 0, 17, 0);
  const nyOpen = checkWindow(13, 0, 22, 0);
  const overlapOpen = checkWindow(13, 0, 17, 0);
  const equitiesOpen =
    day >= 1 && day <= 5 && totalMinutes >= 14 * 60 + 30 && totalMinutes < 21 * 60;

  const windows: MarketSessionWindow[] = [
    {
      id: 'sydney',
      name: 'Sydney Session',
      shortLabel: 'Sydney (22:00–07:00 UTC)',
      openUtcHour: 22,
      openUtcMinute: 0,
      closeUtcHour: 7,
      closeUtcMinute: 0,
      isOpen: sydneyOpen,
      nextTransitionLabel: sydneyOpen
        ? formatCountdown(7, 0, true)
        : formatCountdown(22, 0, false),
      assetFocus: 'AUD / NZD crosses, early XAU/USD range',
      courseRelevance: 'Marks rollover & initial Asian boundary liquidity.',
    },
    {
      id: 'tokyo',
      name: 'Tokyo / Asian Session',
      shortLabel: 'Asian (00:00–09:00 UTC)',
      openUtcHour: 0,
      openUtcMinute: 0,
      closeUtcHour: 9,
      closeUtcMinute: 0,
      isOpen: tokyoOpen,
      nextTransitionLabel: tokyoOpen
        ? formatCountdown(9, 0, true)
        : formatCountdown(0, 0, false),
      assetFocus: 'USD/JPY, XAU/USD Asian range highs/lows',
      courseRelevance: 'Forms the Asian high/low liquidity pool often swept during London open.',
    },
    {
      id: 'london',
      name: 'London Session',
      shortLabel: 'London (08:00–17:00 UTC)',
      openUtcHour: 8,
      openUtcMinute: 0,
      closeUtcHour: 17,
      closeUtcMinute: 0,
      isOpen: londonOpen,
      nextTransitionLabel: londonOpen
        ? formatCountdown(17, 0, true)
        : formatCountdown(8, 0, false),
      assetFocus: 'EUR/USD, GBP/USD, XAU/USD primary impulse',
      courseRelevance: 'Wait for a confirmed body close after London sweep of Asian highs/lows rather than chasing wick breaks.',
    },
    {
      id: 'london-ny-overlap',
      name: 'London–New York Overlap',
      shortLabel: 'LDN–NY Overlap (13:00–17:00 UTC)',
      openUtcHour: 13,
      openUtcMinute: 0,
      closeUtcHour: 17,
      closeUtcMinute: 0,
      isOpen: overlapOpen,
      nextTransitionLabel: overlapOpen
        ? formatCountdown(17, 0, true)
        : formatCountdown(13, 0, false),
      assetFocus: 'Peak liquidity across FX majors, XAU/USD, and WTI',
      courseRelevance: 'Highest displacement window for 1-2-3 continuations and breaker/FVG mitigation.',
    },
    {
      id: 'new-york',
      name: 'New York Session',
      shortLabel: 'New York (13:00–22:00 UTC)',
      openUtcHour: 13,
      openUtcMinute: 0,
      closeUtcHour: 22,
      closeUtcMinute: 0,
      isOpen: nyOpen,
      nextTransitionLabel: nyOpen
        ? formatCountdown(22, 0, true)
        : formatCountdown(13, 0, false),
      assetFocus: 'USD pairs, XAU/USD, US indices & commodities',
      courseRelevance: 'Distinguish London continuation from NY reversal sweeps against H1/H4 objectives.',
    },
    {
      id: 'us-equities',
      name: 'US Equities Regular Hours',
      shortLabel: 'NYSE/NASDAQ (14:30–21:00 UTC)',
      openUtcHour: 14,
      openUtcMinute: 30,
      closeUtcHour: 21,
      closeUtcMinute: 0,
      isOpen: equitiesOpen,
      nextTransitionLabel:
        day === 0 || day === 6
          ? 'Closed (Weekend)'
          : equitiesOpen
            ? formatCountdown(21, 0, true)
            : formatCountdown(14, 30, false),
      assetFocus: 'NVDA, MSFT, RKLB (equities closed outside regular session unless extended feed)',
      courseRelevance: 'Respect venue session boundaries so stale/closed equity prints are never treated as live fills.',
    },
  ];

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const utcClockLabel = `${utcNow.getUTCFullYear()}-${pad2(utcNow.getUTCMonth() + 1)}-${pad2(utcNow.getUTCDate())} ${pad2(hour)}:${pad2(minute)} UTC`;

  return {
    utcIso: utcNow.toISOString(),
    utcClockLabel,
    isWeekend,
    windows,
  };
}

export const SAMPLE_CHART_MOMENT_XAUUSD_V1: ChartMomentV1 = {
  schemaVersion: 'chart-moment.v1',
  snapshotId: 'CM-XAUUSD-M5-20261128-1415',
  capturedAt: '2026-11-28T14:15:00Z',
  sourceApp: 'trady-la-desk',
  provider: 'OANDA Practice Feed',
  instrument: {
    symbol: 'XAU/USD',
    displayName: 'Spot Gold / US Dollar',
    assetClass: 'commodities',
    venue: 'OANDA',
    quoteCurrency: 'USD',
    tickSize: 0.01,
    contractSize: 1,
    productType: 'cfd',
  },
  timezone: 'UTC',
  decisionTimeUtc: '2026-11-28T14:15:00Z',
  primaryTimeframe: 'M5',
  timeframes: {
    M5: {
      timeframe: 'M5',
      visibleCandles: [
        { timeUtc: '2026-11-28T13:30:00Z', open: 2738.4, high: 2742.1, low: 2737.9, close: 2741.6, isClosed: true },
        { timeUtc: '2026-11-28T13:35:00Z', open: 2741.6, high: 2746.8, low: 2741.1, close: 2746.2, isClosed: true },
        { timeUtc: '2026-11-28T13:40:00Z', open: 2746.2, high: 2747.4, low: 2744.0, close: 2744.5, isClosed: true },
        { timeUtc: '2026-11-28T13:45:00Z', open: 2744.5, high: 2745.1, low: 2742.2, close: 2742.7, isClosed: true },
        { timeUtc: '2026-11-28T13:50:00Z', open: 2742.7, high: 2743.6, low: 2739.4, close: 2739.8, isClosed: true },
        { timeUtc: '2026-11-28T13:55:00Z', open: 2739.8, high: 2741.9, low: 2739.2, close: 2741.4, isClosed: true },
        { timeUtc: '2026-11-28T14:00:00Z', open: 2741.4, high: 2744.9, low: 2741.0, close: 2744.2, isClosed: true },
        { timeUtc: '2026-11-28T14:05:00Z', open: 2744.2, high: 2745.6, low: 2743.4, close: 2743.9, isClosed: true },
        { timeUtc: '2026-11-28T14:10:00Z', open: 2743.9, high: 2744.6, low: 2742.6, close: 2743.1, isClosed: false, isForming: true },
      ],
      futureCandles: [
        { timeUtc: '2026-11-28T14:15:00Z', open: 2743.1, high: 2743.5, low: 2737.2, close: 2737.8, isClosed: true },
        { timeUtc: '2026-11-28T14:20:00Z', open: 2737.8, high: 2738.4, low: 2732.0, close: 2732.4, isClosed: true },
      ],
      observedMarks: [
        {
          id: 'M5-P1',
          kind: '1',
          label: 'Point 1 (Impulse Low)',
          candleTimeUtc: '2026-11-28T13:50:00Z',
          extremeCandleTimeUtc: '2026-11-28T13:50:00Z',
          confirmationCandleTimeUtc: '2026-11-28T13:50:00Z',
          price: 2739.4,
          timeframe: 'M5',
          parentContext: 'H1 bearish supply mitigation',
          ruleId: 'L03-R02',
          ruleVersion: 1,
          evidenceText: 'Bearish leg low after two-candle retracement off 2747.40 high.',
        },
        {
          id: 'M5-P2',
          kind: '2',
          label: 'Point 2 (Confirmed Pullback High)',
          candleTimeUtc: '2026-11-28T14:00:00Z',
          extremeCandleTimeUtc: '2026-11-28T14:05:00Z',
          confirmationCandleTimeUtc: '2026-11-28T14:05:00Z',
          price: 2745.6,
          timeframe: 'M5',
          parentContext: 'M15 lower high',
          ruleId: 'L03-R03',
          ruleVersion: 1,
          evidenceText: 'Pullback candle inside bearish supply; awaiting body close below Point 1 (2739.40) for Point 3.',
        },
      ],
    },
    M15: {
      timeframe: 'M15',
      visibleCandles: [
        { timeUtc: '2026-11-28T13:15:00Z', open: 2736.2, high: 2741.8, low: 2735.5, close: 2738.4, isClosed: true },
        { timeUtc: '2026-11-28T13:30:00Z', open: 2738.4, high: 2747.4, low: 2737.9, close: 2744.5, isClosed: true },
        { timeUtc: '2026-11-28T13:45:00Z', open: 2744.5, high: 2745.1, low: 2739.2, close: 2741.4, isClosed: true },
        { timeUtc: '2026-11-28T14:00:00Z', open: 2741.4, high: 2745.6, low: 2741.0, close: 2743.1, isClosed: false, isForming: true },
      ],
      observedMarks: [
        {
          id: 'M15-SWEEP',
          kind: 'SWEEP',
          label: 'M15 High Sweep',
          candleTimeUtc: '2026-11-28T13:30:00Z',
          price: 2747.4,
          timeframe: 'M15',
          ruleId: 'L03-R03',
          ruleVersion: 1,
          evidenceText: 'Wick rejection at 2747.40 without body close above H1 high.',
        },
      ],
    },
    H1: {
      timeframe: 'H1',
      visibleCandles: [
        { timeUtc: '2026-11-28T12:00:00Z', open: 2749.0, high: 2751.2, low: 2734.8, close: 2736.2, isClosed: true },
        { timeUtc: '2026-11-28T13:00:00Z', open: 2736.2, high: 2747.4, low: 2735.5, close: 2741.4, isClosed: true },
        { timeUtc: '2026-11-28T14:00:00Z', open: 2741.4, high: 2745.6, low: 2741.0, close: 2743.1, isClosed: false, isForming: true },
      ],
      observedMarks: [],
    },
    H4: {
      timeframe: 'H4',
      visibleCandles: [
        { timeUtc: '2026-11-28T08:00:00Z', open: 2756.5, high: 2758.0, low: 2734.8, close: 2736.2, isClosed: true },
        { timeUtc: '2026-11-28T12:00:00Z', open: 2736.2, high: 2747.4, low: 2734.8, close: 2743.1, isClosed: false, isForming: true },
      ],
      observedMarks: [],
    },
  },
  candidatePlan: {
    direction: 'short',
    status: 'WAIT',
    planningReferencePrice: 2743.9,
    stopPrice: 2747.2,
    tp1Price: 2732.0,
    opposingReferencePrice: 2755.95,
    notes:
      'WAIT for M5 body close below 2739.40 before entering short. 2755.95 stays an opposing upside reference only.',
  },
  linkedRuleIds: [
    { ruleId: 'L03-R02', ruleVersion: 1 },
    { ruleId: 'L03-R03', ruleVersion: 1 },
  ],
  linkedLectureNumber: 3,
  linkedCardId: 'L03-C03',
  linkedTimestamp: '15:33',
  operatorQuestion:
    'Is Point 3 confirmed yet on M5 at 2743.10, or must I wait for a body close below 2739.40?',
};

export const SAMPLE_DIAGNOSTIC_CHART_MOMENT_V1: ChartMomentV1 = {
  ...SAMPLE_CHART_MOMENT_XAUUSD_V1,
  snapshotId: 'CM-DIAGNOSTIC-PLAN-CHECK-01',
  candidatePlan: {
    direction: 'short',
    status: 'WAIT',
    entryPrice: 2743.9,
    stopPrice: 2747.2,
    tp1Price: 2732.0,
    runnerTargetPrice: 2755.95,
    fibAnchors: {
      instrument: 'XAU/USD',
      timeframe: 'M5',
      anchor0Price: 3216.41,
      anchor0TimeUtc: '2026-11-28T13:30:00Z',
      anchor1Price: 3257.12,
      anchor1TimeUtc: '2026-11-28T14:00:00Z',
      mode: 'measured-extension',
    },
    notes:
      'Diagnostic sample demonstrating WAIT vs Actual entry guard, wrong-direction 2755.95 runner guard, and Lecture 15 anchor isolation.',
  },
  operatorQuestion:
    'Verify why 2755.95 cannot be a downside runner target on a 2743.90 short and why WAIT shows Planning reference instead of Actual entry.',
};

export const COURSE_PACK_V1_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'CoursePack v1',
  type: 'object',
  required: [
    'schemaVersion',
    'packId',
    'packVersion',
    'publishedAt',
    'sourceApp',
    'lectures',
    'rules',
    'openQuestions',
  ],
  properties: {
    schemaVersion: { const: 'course-pack.v1' },
    packId: { type: 'string' },
    packVersion: { type: 'integer', minimum: 1 },
    publishedAt: { type: 'string', format: 'date-time' },
    sourceApp: { const: 'ms-trader-study-desk' },
    includesUnapprovedDrafts: { type: 'boolean' },
    lectures: { type: 'array' },
    rules: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'ruleId',
          'ruleVersion',
          'lectureNumber',
          'sourceType',
          'approvalState',
          'timestampVerified',
          'conditions',
          'invalidation',
        ],
      },
    },
    sbtModels: { type: 'array' },
    openQuestions: { type: 'array' },
  },
};

export const CHART_MOMENT_V1_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'ChartMoment v1',
  type: 'object',
  required: [
    'schemaVersion',
    'snapshotId',
    'capturedAt',
    'sourceApp',
    'provider',
    'instrument',
    'timezone',
    'decisionTimeUtc',
    'primaryTimeframe',
    'timeframes',
    'operatorQuestion',
  ],
  properties: {
    schemaVersion: { const: 'chart-moment.v1' },
    snapshotId: { type: 'string' },
    capturedAt: { type: 'string', format: 'date-time' },
    sourceApp: { enum: ['trady-la-desk', 'zeela', 'study-desk-sample'] },
    provider: { type: 'string' },
    instrument: {
      type: 'object',
      required: ['symbol', 'venue', 'quoteCurrency', 'assetClass'],
    },
    timezone: { type: 'string' },
    decisionTimeUtc: { type: 'string', format: 'date-time' },
    primaryTimeframe: { type: 'string' },
    timeframes: { type: 'object' },
    candidatePlan: { type: 'object' },
    operatorQuestion: { type: 'string' },
  },
};
