import type {
  CandlePoint,
  LectureRecord,
  MarkingAttempt,
  MarkingComparisonSide,
  MarkingPointSlot,
  OpenQuestion,
  PointMarking,
  StudyDeskState,
  StudyRule,
  TopicCard,
} from '../types/study';
import { formatTimestamp } from './studyLogic';

export function createEmptyUserMarks(): Record<MarkingPointSlot, PointMarking> {
  return {
    '1': { slot: '1', status: 'unconfirmed' },
    '2': { slot: '2', status: 'unconfirmed' },
    '3': { slot: '3', status: 'unconfirmed' },
  };
}

export function getMarkingDecisionTimestamp(card: TopicCard): string {
  return card.quiz?.pauseTimestamp || card.watchExampleTimestamp || card.timestamp || '00:00';
}

export function getDiagramVisibleCandles(card: TopicCard): CandlePoint[] {
  return card.diagram.candles.filter((c) => !c.isFutureInQuiz);
}

export function isDemonstrationFixtureCard(
  lecture: LectureRecord,
  card: TopicCard,
  surfaceMode: 'diagram' | 'still-frame',
): boolean {
  if (surfaceMode === 'still-frame') {
    return !lecture.assets.videoUrl;
  }
  return (
    lecture.assets.sourceLabel === 'Bundled Lecture 03 Folder' ||
    !card.customImageUrl
  );
}

function hashStringDeterministic(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic version number for the reference answer key of a card.
 * The bundled baseline stays at 1. Imported references use a content fingerprint,
 * including the candle labels, without changing any saved attempt snapshots.
 */
export function getReferenceKeyVersion(
  card: TopicCard,
  lecture: LectureRecord,
): number {
  const hasImportedOverrides =
    Boolean(card.customImageName || card.customImageUrl || lecture.assets.studyIndexRaw);
  const candleSig = getDiagramVisibleCandles(card)
    .map((c) => JSON.stringify([c.id, c.open, c.high, c.low, c.close, c.label, c.isForming]))
    .join('|');
  const quizSig = `${getMarkingDecisionTimestamp(card)}|${card.quiz?.revealTimestamp ?? ''}`;
  if (!hasImportedOverrides) {
    return 1;
  }
  const signature = JSON.stringify([lecture.lectureNumber, card.id, card.recordingName,
    card.customImageName, lecture.assets.studyIndexRaw, candleSig, quizSig]);
  return 2 + hashStringDeterministic(signature);
}

// studyLogic retains the bundled diagram when an index or picture is attached.
// Only independently labelled candles on this imported card can supply a key.
function importedTeacherPoints(lecture: LectureRecord, card: TopicCard) {
  const raw = lecture.assets.studyIndexRaw;
  if (!raw) return;
  let index: { lectureNumber?: number; topicCards?: Partial<TopicCard>[] };
  try {
    index = JSON.parse(raw);
  } catch {
    return;
  }
  if (!Array.isArray(index?.topicCards) ||
      (index.lectureNumber != null && index.lectureNumber !== lecture.lectureNumber)) return;
  const matching = index.topicCards.filter(item => item?.id === card.id);
  if (matching.length !== 1) return;
  const item = matching[0];
  const decision = item.quiz?.pauseTimestamp || item.watchExampleTimestamp || item.timestamp;
  if (decision !== getMarkingDecisionTimestamp(card) || item.timestampVerified === false ||
      (item.lectureNumber != null && item.lectureNumber !== lecture.lectureNumber) ||
      (item.recordingName && item.recordingName !== card.recordingName) ||
      (item.quiz?.cardId && item.quiz.cardId !== card.id)) return;
  const annotations = item.diagram?.candles;
  if (!Array.isArray(annotations)) return;
  const visible = getDiagramVisibleCandles(card);
  const points: Record<MarkingPointSlot, PointMarking> = createEmptyUserMarks();
  for (const slot of ['1', '2', '3'] as const) {
    const matches = annotations.filter(c => c?.label === slot);
    if (matches.length !== 1) return;
    const ref = matches[0];
    if (!ref.id || ref.isFutureInQuiz || ref.isForming ||
        annotations.filter(c => c?.id === ref.id).length !== 1 ||
        visible.filter(c => c.id === ref.id).length !== 1) return;
    const idx = visible.findIndex(c => c.id === ref.id);
    const candle = visible[idx];
    if (candle.isForming || (['open', 'high', 'low', 'close'] as const).some(
      key => ref[key] != null && ref[key] !== candle[key],
    )) return;
    points[slot] = { slot, status: 'marked', candleId: ref.id, label: `C${idx + 1}` };
  }
  return points;
}

/**
 * Verifies whether real imported lecture evidence explicitly labels points 1-2-3
 * for this specific clip/card before allowing it to serve as a Teacher reference key.
 * In particular, Lecture 03's 31:55 pause / 32:08 reveal ONLY tests close-vs-wick and
 * does NOT label points 1, 2, and 3.
 */
export function verifyTeacher123ClipEvidence(
  lecture: LectureRecord,
  card: TopicCard,
  _rule?: StudyRule,
) {
  if (lecture.lectureNumber !== 3 || card.lectureNumber !== 3) {
    return {
      verified: false,
      reason: 'Check the marking currently supports verified Lecture 03 exercises only.',
    };
  }

  const decisionTs = getMarkingDecisionTimestamp(card);
  const isCloseVsWickClip =
    card.id === 'L03-C03' ||
    decisionTs === '31:55' ||
    card.quiz?.revealTimestamp === '32:08';

  if (isCloseVsWickClip) {
    return {
      verified: false,
      reason:
        'Clip 31:55–32:08 tests the close-vs-wick retracement condition (L03-R03) and does not label points 1–2–3.',
    };
  }

  const points = importedTeacherPoints(lecture, card);
  if (!points) {
    return {
      verified: false,
      reason:
        'Imported clip evidence does not explicitly label points 1, 2, and 3 for this decision time.',
    };
  }

  return {
    verified: true,
    points,
    reason: 'Verified imported Lecture 03 evidence explicitly labels points 1–2–3.',
  };
}

function isBearish(c: CandlePoint): boolean {
  return c.close < c.open;
}

function isBullish(c: CandlePoint): boolean {
  return c.close > c.open;
}

function detectFirstRetracementAfterPeak(
  candles: CandlePoint[],
  peakIdx: number,
  direction: 'rising' | 'falling',
  options?: { twoCandleOnly?: boolean },
): { confirmedIdx: number; ruleTag: string } | null {
  let motherIdx: number | null = null;
  const twoCandleOnly = Boolean(options?.twoCandleOnly);

  for (let i = peakIdx + 1; i < candles.length; i += 1) {
    const curr = candles[i];
    const prev = candles[i - 1];

    if (direction === 'rising') {
      // Rule 3: Single bearish engulfing candle closing below preceding candle's low
      if (!twoCandleOnly && isBearish(curr) && isBullish(prev) && curr.close < prev.low) {
        return { confirmedIdx: i, ruleTag: 'Engulfing close < prior low (L03-R06)' };
      }

      // Rule 1: Two consecutive bearish candles where 2nd closes below 1st low
      if (isBearish(curr) && isBearish(prev) && curr.close < prev.low) {
        return { confirmedIdx: i, ruleTag: 'Two-candle close < Bear 1 low (L03-R03)' };
      }

      if (twoCandleOnly) continue;

      // Rule 2: Track first bearish candle as Mother Candle
      if (motherIdx === null && isBearish(curr)) {
        motherIdx = i;
        continue;
      }

      if (motherIdx !== null) {
        const mc = candles[motherIdx];
        if (isBearish(curr) && curr.close < mc.low) {
          return { confirmedIdx: i, ruleTag: 'Inside-bar break < Mother low (L03-R05)' };
        }
        // Opposite boundary close cancels current candidate
        if (isBullish(curr) && curr.close > mc.open) {
          motherIdx = null;
        }
      }
    } else {
      // Falling leg mirrored: bullish retracement triggers
      if (isBullish(curr) && isBearish(prev) && curr.close > prev.high) {
        return { confirmedIdx: i, ruleTag: 'Engulfing close > prior high (L03-R06)' };
      }

      if (isBullish(curr) && isBullish(prev) && curr.close > prev.high) {
        return { confirmedIdx: i, ruleTag: 'Two-candle close > Bull 1 high (L03-R03)' };
      }

      if (motherIdx === null && isBullish(curr)) {
        motherIdx = i;
        continue;
      }

      if (motherIdx !== null) {
        const mc = candles[motherIdx];
        if (isBullish(curr) && curr.close > mc.high) {
          return { confirmedIdx: i, ruleTag: 'Inside-bar break > Mother high (L03-R05)' };
        }
        if (isBearish(curr) && curr.close < mc.open) {
          motherIdx = null;
        }
      }
    }
  }

  return null;
}

function findExtremeCandleIndex(
  candles: CandlePoint[],
  fromIdx: number,
  toIdx: number,
  kind: 'high' | 'low',
): number {
  let bestIdx = fromIdx;
  for (let i = fromIdx + 1; i <= toIdx; i += 1) {
    if (kind === 'high') {
      if (candles[i].high >= candles[bestIdx].high) bestIdx = i;
    } else {
      if (candles[i].low <= candles[bestIdx].low) bestIdx = i;
    }
  }
  return bestIdx;
}

function candleRefLabel(
  candles: CandlePoint[],
  idx: number,
  kind: 'high' | 'low' | 'close',
): string {
  const c = candles[idx];
  const neutral = `C${idx + 1}`;
  const price =
    kind === 'high' ? c.high : kind === 'low' ? c.low : c.close;
  return `${neutral} (${kind[0].toUpperCase()}${kind.slice(1)} ${price.toFixed(1)})`;
}

/**
 * Evaluates Lecture 03's 1-2-3 sequence rules strictly from visible (non-future) OHLC candles.
 * Returns undefined when no candle data exists (e.g., video-only imported lectures).
 */
export function evaluateBot123Marking(
  card: TopicCard,
  rule: StudyRule | undefined,
  lectureNumber: number,
): MarkingComparisonSide | undefined {
  const visible = getDiagramVisibleCandles(card);
  if (visible.length === 0) {
    return undefined;
  }

  const decisionTs = getMarkingDecisionTimestamp(card);
  const ruleId = rule?.id ?? card.linkedRuleId;

  // Detect initial leg bias from visible opening candles
  const firstDirectional = visible.find((c) => Math.abs(c.close - c.open) > 0.05) ?? visible[0];
  const initialDirection: 'rising' | 'falling' =
    visible[0].close >= visible[0].open && (visible[1]?.close ?? visible[0].close) >= visible[0].open
      ? 'rising'
      : firstDirectional.close < firstDirectional.open
        ? 'falling'
        : 'rising';

  // Find initial peak/trough before scanning for retracement
  let anchorIdx = 0;
  for (let i = 1; i < visible.length; i += 1) {
    if (initialDirection === 'rising') {
      if (visible[i].high >= visible[anchorIdx].high) {
        anchorIdx = i;
      } else if (visible[i].close < visible[i].open) {
        break;
      }
    } else {
      if (visible[i].low <= visible[anchorIdx].low) {
        anchorIdx = i;
      } else if (visible[i].close > visible[i].open) {
        break;
      }
    }
  }

  const ret1 = detectFirstRetracementAfterPeak(visible, anchorIdx, initialDirection, {
    twoCandleOnly: ruleId === 'L03-R03',
  });

  if (!ret1) {
    const candidateStr =
      initialDirection === 'rising'
        ? candleRefLabel(visible, anchorIdx, 'high')
        : candleRefLabel(visible, anchorIdx, 'low');
    const last = visible[visible.length - 1];
    const prev = visible[visible.length - 2];

    const wickOnlySummary =
      initialDirection === 'rising' && prev && last.low < prev.low && last.close >= prev.low
        ? `Retracement still unconfirmed: C${visible.length} wicked to ${last.low.toFixed(1)} below C${visible.length - 1} low (${prev.low.toFixed(1)}) but closed at ${last.close.toFixed(1)}. Waiting for body close < ${prev.low.toFixed(1)}; all 1–2–3 points remain unconfirmed.`
        : `No qualifying Lecture 03 retracement rule has closed beyond the prior boundary yet; points 1, 2, and 3 remain unconfirmed.`;

    return {
      source: 'bot',
      points: {
        '1': { slot: '1', status: 'unconfirmed' },
        '2': { slot: '2', status: 'unconfirmed' },
        '3': { slot: '3', status: 'unconfirmed' },
      },
      summary: wickOnlySummary,
      ruleId,
      timeframeLabel: card.diagram.timeframeLabel,
      lectureNumber,
      timestamp: decisionTs,
      pivotCandle: `${candidateStr} — candidate`,
      confirmationCandle: 'Unconfirmed at current pause',
    };
  }

  // Point 1 confirmed at ret1.confirmedIdx
  const p1Idx = findExtremeCandleIndex(
    visible,
    0,
    ret1.confirmedIdx,
    initialDirection === 'rising' ? 'high' : 'low',
  );
  const p1Candle = visible[p1Idx];
  const p1Point: PointMarking = {
    slot: '1',
    status: 'marked',
    candleId: p1Candle.id,
    label: `C${p1Idx + 1}`,
  };

  // Scan after ret1.confirmedIdx for body close beyond Point 1 extreme to confirm Point 2
  let p2ConfirmIdx: number | null = null;
  for (let i = ret1.confirmedIdx + 1; i < visible.length; i += 1) {
    if (initialDirection === 'rising') {
      if (visible[i].close > p1Candle.high) {
        p2ConfirmIdx = i;
        break;
      }
    } else {
      if (visible[i].close < p1Candle.low) {
        p2ConfirmIdx = i;
        break;
      }
    }
  }

  if (p2ConfirmIdx === null) {
    return {
      source: 'bot',
      points: {
        '1': p1Point,
        '2': { slot: '2', status: 'unconfirmed' },
        '3': { slot: '3', status: 'unconfirmed' },
      },
      summary: `Point 1 confirmed at C${p1Idx + 1} via ${ret1.ruleTag}. Waiting for a candle body close ${initialDirection === 'rising' ? `> ${p1Candle.high.toFixed(1)}` : `< ${p1Candle.low.toFixed(1)}`} to confirm Point 2.`,
      ruleId,
      timeframeLabel: card.diagram.timeframeLabel,
      lectureNumber,
      timestamp: decisionTs,
      pivotCandle: candleRefLabel(visible, p1Idx, initialDirection === 'rising' ? 'high' : 'low'),
      confirmationCandle: candleRefLabel(visible, ret1.confirmedIdx, 'close'),
    };
  }

  const p2Idx = findExtremeCandleIndex(
    visible,
    p1Idx,
    p2ConfirmIdx,
    initialDirection === 'rising' ? 'low' : 'high',
  );
  const p2Candle = visible[p2Idx];
  const p2Point: PointMarking = {
    slot: '2',
    status: 'marked',
    candleId: p2Candle.id,
    label: `C${p2Idx + 1}`,
  };

  // Scan after p2ConfirmIdx for the next qualifying retracement to confirm Point 3
  const ret3 = detectFirstRetracementAfterPeak(visible, p2ConfirmIdx, initialDirection);
  if (!ret3) {
    return {
      source: 'bot',
      points: {
        '1': p1Point,
        '2': p2Point,
        '3': { slot: '3', status: 'unconfirmed' },
      },
      summary: `Point 1 (C${p1Idx + 1}) and Point 2 (C${p2Idx + 1}, confirmed on C${p2ConfirmIdx + 1} close beyond Point 1) are locked. Point 3 remains unconfirmed until a subsequent retracement qualifies.`,
      ruleId,
      timeframeLabel: card.diagram.timeframeLabel,
      lectureNumber,
      timestamp: decisionTs,
      pivotCandle: `${candleRefLabel(visible, p1Idx, initialDirection === 'rising' ? 'high' : 'low')} / ${candleRefLabel(visible, p2Idx, initialDirection === 'rising' ? 'low' : 'high')}`,
      confirmationCandle: candleRefLabel(visible, p2ConfirmIdx, 'close'),
    };
  }

  const p3Idx = findExtremeCandleIndex(
    visible,
    p2ConfirmIdx,
    ret3.confirmedIdx,
    initialDirection === 'rising' ? 'high' : 'low',
  );
  const p3Candle = visible[p3Idx];
  const p3Point: PointMarking = {
    slot: '3',
    status: 'marked',
    candleId: p3Candle.id,
    label: `C${p3Idx + 1}`,
  };

  return {
    source: 'bot',
    points: {
      '1': p1Point,
      '2': p2Point,
      '3': p3Point,
    },
    summary: `Full 1–2–3 sequence confirmed across visible candles: Point 1 = C${p1Idx + 1}, Point 2 = C${p2Idx + 1} (confirmed C${p2ConfirmIdx + 1}), Point 3 = C${p3Idx + 1} (confirmed C${ret3.confirmedIdx + 1}).`,
    ruleId,
    timeframeLabel: card.diagram.timeframeLabel,
    lectureNumber,
    timestamp: decisionTs,
    pivotCandle: candleRefLabel(visible, p3Idx, initialDirection === 'rising' ? 'high' : 'low'),
    confirmationCandle: candleRefLabel(visible, ret3.confirmedIdx, 'close'),
  };
}

/**
 * Builds a verified Teacher reference side ONLY when real imported evidence passes
 * `verifyTeacher123ClipEvidence`. Never fabricates a teacher 1-2-3 key for unverified
 * clips (including 31:55 close-vs-wick) or demonstration fixtures.
 */
export function buildVerifiedTeacher123Reference(
  lecture: LectureRecord,
  card: TopicCard,
  rule?: StudyRule,
  _botSide?: MarkingComparisonSide,
): MarkingComparisonSide | undefined {
  const verification = verifyTeacher123ClipEvidence(lecture, card, rule);
  if (!verification.verified || !verification.points) {
    return undefined;
  }

  const decisionTs = getMarkingDecisionTimestamp(card);
  return {
    source: 'teacher',
    points: verification.points,
    summary: verification.reason,
    ruleId: rule?.id ?? card.linkedRuleId,
    timeframeLabel: card.diagram.timeframeLabel || 'Imported frame',
    lectureNumber: lecture.lectureNumber,
    timestamp: decisionTs,
    referenceImageUrl: card.customImageUrl,
    referenceImageName: card.customImageName,
    verifiedLabel: 'Imported study index candle labels',
  };
}

export function formatPointMarkingLabel(point: PointMarking | null | undefined): string {
  if (!point) return 'Not available';
  if (point.status === 'unconfirmed') return 'Still unconfirmed';
  if (point.candleId) {
    return point.label ? `${point.label} (${point.candleId})` : point.candleId;
  }
  if (typeof point.xPct === 'number' && typeof point.yPct === 'number') {
    return `Frame (${Math.round(point.xPct * 100)}%, ${Math.round(point.yPct * 100)}%)`;
  }
  return 'Marked';
}

function pointsMatch(a: PointMarking | null | undefined, b: PointMarking | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.status !== b.status) return false;
  if (a.status === 'unconfirmed' && b.status === 'unconfirmed') return true;
  if (a.candleId && b.candleId) {
    return a.candleId === b.candleId;
  }
  if (
    typeof a.xPct === 'number' &&
    typeof a.yPct === 'number' &&
    typeof b.xPct === 'number' &&
    typeof b.yPct === 'number'
  ) {
    return Math.hypot(a.xPct - b.xPct, a.yPct - b.yPct) <= 0.08;
  }
  return false;
}

export function findFirstMarkingDisagreement(
  userPoints: Record<MarkingPointSlot, PointMarking>,
  teacherSide?: MarkingComparisonSide,
  botSide?: MarkingComparisonSide,
): {
  slot: MarkingPointSlot | 'none';
  comparedAgainst: 'teacher' | 'bot' | 'none';
  summary: string;
} {
  const target =
    teacherSide && Object.values(teacherSide.points).some(Boolean)
      ? teacherSide
      : botSide;

  if (!target) {
    return {
      slot: 'none',
      comparedAgainst: 'none',
      summary:
        'No automated candle key or verified 1–2–3 teacher reference is available for this frame; inspect your marks or save an open question.',
    };
  }

  const comparedAgainst = target.source === 'teacher' ? 'teacher' : 'bot';
  const sideLabel = comparedAgainst === 'teacher' ? 'teacher reference' : "bot's marking";

  for (const slot of ['1', '2', '3'] as const) {
    const refPoint = target.points[slot];
    if (!refPoint) continue;
    const userPoint = userPoints[slot];
    if (!pointsMatch(userPoint, refPoint)) {
      return {
        slot,
        comparedAgainst,
        summary: `First disagreement at Point ${slot}: you marked "${formatPointMarkingLabel(userPoint)}" while ${sideLabel} has "${formatPointMarkingLabel(refPoint)}".`,
      };
    }
  }

  return {
    slot: 'none',
    comparedAgainst,
    summary: `All comparable 1–2–3 points match the ${sideLabel}.`,
  };
}

export function saveMarkingAttemptToState(
  state: StudyDeskState,
  attempt: MarkingAttempt,
): StudyDeskState {
  const existing = state.markingAttempts ?? [];
  const next = [attempt, ...existing.filter((a) => a.id !== attempt.id)].slice(0, 60);
  return {
    ...state,
    markingAttempts: next,
  };
}

export function createOpenQuestionFromMarking(
  state: StudyDeskState,
  params: {
    lectureNumber: number;
    card: TopicCard;
    rule?: StudyRule;
    decisionTimestamp: string;
    userPoints: Record<MarkingPointSlot, PointMarking>;
    userNote: string;
    attemptId?: string;
  },
): { nextState: StudyDeskState; createdQuestion: OpenQuestion } {
  const existingNums = state.openQuestions
    .map((q) => {
      const m = q.id.match(/^OQ-M(\d+)$/i);
      return m ? Number.parseInt(m[1], 10) : 0;
    })
    .filter((n) => n > 0);
  const nextNum = (existingNums.length > 0 ? Math.max(...existingNums) : 0) + 1;
  const id = `OQ-M${String(nextNum).padStart(2, '0')}`;

  const marksSummary = (['1', '2', '3'] as const)
    .map((slot) => `Point ${slot}: ${formatPointMarkingLabel(params.userPoints[slot])}`)
    .join(' · ');

  const trimmedNote = params.userNote.trim();
  const questionBody = trimmedNote
    ? `${trimmedNote} [Saved marks at ${params.decisionTimestamp}: ${marksSummary}]`
    : `Insufficient verified evidence to settle 1–2–3 marking on "${params.card.title}" at ${params.decisionTimestamp}. Saved marks — ${marksSummary}.`;

  const createdQuestion: OpenQuestion = {
    id,
    lectureNumber: params.lectureNumber,
    timestamp: params.decisionTimestamp,
    title: `Check the marking · ${params.card.title} (${params.decisionTimestamp})`,
    question: questionBody,
    whyItMatters:
      'Preserves unresolved replay marks independently without changing any approved codebook rule wording.',
    status: 'unresolved',
    resolutionWording: '',
    linkedRuleId: params.rule?.id ?? params.card.linkedRuleId,
  };

  const nextAttempts = params.attemptId
    ? (state.markingAttempts ?? []).map((att) =>
        att.id === params.attemptId ? { ...att, linkedOpenQuestionId: id } : att,
      )
    : state.markingAttempts;

  return {
    createdQuestion,
    nextState: {
      ...state,
      openQuestions: [createdQuestion, ...state.openQuestions],
      markingAttempts: nextAttempts,
    },
  };
}

export function captureVideoStillFrame(
  video: HTMLVideoElement | null,
): { dataUrl?: string; label: string } {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return {
      label: video
        ? `Paused video at ${formatTimestamp(Math.floor(video.currentTime || 0))}`
        : 'Still-frame coordinate canvas',
    };
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        label: `Paused video at ${formatTimestamp(Math.floor(video.currentTime || 0))}`,
      };
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return {
      dataUrl,
      label: `Captured frame at ${formatTimestamp(Math.floor(video.currentTime || 0))}`,
    };
  } catch {
    return {
      label: `Paused video at ${formatTimestamp(Math.floor(video.currentTime || 0))}`,
    };
  }
}
