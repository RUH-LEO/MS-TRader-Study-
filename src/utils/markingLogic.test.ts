import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialStudyDeskState } from '../data/courseSeed';
import type { MarkingAttempt, TopicCard } from '../types/study';
import {
  buildVerifiedTeacher123Reference,
  createEmptyUserMarks,
  createOpenQuestionFromMarking,
  evaluateBot123Marking,
  findFirstMarkingDisagreement,
  getMarkingDecisionTimestamp,
  getReferenceKeyVersion,
  saveMarkingAttemptToState,
  verifyTeacher123ClipEvidence,
} from './markingLogic';
import {
  approveRuleInState,
  mergePersistedState,
  serializeStudyState,
  updateRuleInState,
} from './studyLogic';

test('31:55 close-vs-wick clip (L03-C03) never fabricates a 1-2-3 teacher reference key and bot keeps 1-2-3 unconfirmed', () => {
  const seed = createInitialStudyDeskState();
  const lec3 = seed.lectures.find((l) => l.lectureNumber === 3)!;
  const c03 = lec3.topicCards.find((c) => c.id === 'L03-C03')!;
  const r03 = seed.rules.find((r) => r.id === 'L03-R03')!;

  assert.equal(getMarkingDecisionTimestamp(c03), '31:55');

  // Even if imported topic image + study index are attached, 31:55 is close-vs-wick only
  const importedLec3 = {
    ...lec3,
    assets: {
      ...lec3.assets,
      sourceLabel: 'Local import (verified fixture)',
    },
  };
  const importedC03: TopicCard = {
    ...c03,
    customImageUrl: 'blob:mock-3155',
    customImageName: '03_two_candle_wick.jpg',
  };

  const verification = verifyTeacher123ClipEvidence(importedLec3, importedC03, r03);
  assert.equal(verification.verified, false);
  assert.match(verification.reason, /close-vs-wick|does not label points 1–2–3/i);

  const bot = evaluateBot123Marking(c03, r03, 3);
  assert.ok(bot);
  assert.equal(bot.points['1']?.status, 'unconfirmed');
  assert.equal(bot.points['2']?.status, 'unconfirmed');
  assert.equal(bot.points['3']?.status, 'unconfirmed');
  assert.match(bot.summary ?? '', /wicked|unconfirmed/i);

  const teacher = buildVerifiedTeacher123Reference(importedLec3, importedC03, r03, bot);
  assert.equal(teacher, undefined);
});

test('L03-C02 (10:25) bot evaluates Point 1 = C2, Point 2 = C5, Point 3 = Still unconfirmed from visible candles', () => {
  const seed = createInitialStudyDeskState();
  const lec3 = seed.lectures.find((l) => l.lectureNumber === 3)!;
  const c02 = lec3.topicCards.find((c) => c.id === 'L03-C02')!;
  const r04 = seed.rules.find((r) => r.id === 'L03-R04')!;

  // Bundled demo fixture must not invent a teacher snapshot
  assert.equal(buildVerifiedTeacher123Reference(lec3, c02, r04), undefined);

  const bot = evaluateBot123Marking(c02, r04, 3);
  assert.ok(bot);
  assert.equal(bot.points['1']?.status, 'marked');
  assert.equal(bot.points['1']?.candleId, 'c2');
  assert.equal(bot.points['2']?.status, 'marked');
  assert.equal(bot.points['2']?.candleId, 'c5');
  assert.equal(bot.points['3']?.status, 'unconfirmed');
  assert.equal(bot.ruleId, 'L03-R04');
  assert.match(bot.pivotCandle ?? '', /C2.*112\.5.*C5.*104\.2/i);
  assert.match(bot.confirmationCandle ?? '', /C7/i);
});

test('buildVerifiedTeacher123Reference succeeds only when real imported Lecture 03 evidence explicitly labels 1-2-3', () => {
  const seed = createInitialStudyDeskState();
  const lec3 = seed.lectures.find((l) => l.lectureNumber === 3)!;
  const c02 = lec3.topicCards.find((c) => c.id === 'L03-C02')!;
  const r04 = seed.rules.find((r) => r.id === 'L03-R04')!;

  const importedLec3 = {
    ...lec3,
    assets: {
      ...lec3.assets,
      sourceLabel: 'Local import (2026-11-28)',
      studyIndexName: 'index.json',
      studyIndexRaw: '{"topicCards":[{"id":"L03-C02"}]}',
    },
  };
  const importedC02: TopicCard = {
    ...c02,
    customImageUrl: 'blob:l03-c02-annotated',
    customImageName: '02_tracing_1_2_3_sequence.jpg',
  };

  const bot = evaluateBot123Marking(importedC02, r04, 3);
  // An image filename and a matching card ID are not an answer key. Bundled C8 is hidden.
  assert.equal(buildVerifiedTeacher123Reference(importedLec3, importedC02, r04, bot), undefined);
  const withLabels = (points: string[], timestamp = getMarkingDecisionTimestamp(c02)) => ({
    ...importedLec3,
    assets: {
      ...importedLec3.assets,
      studyIndexRaw: JSON.stringify({ lectureNumber: 3, topicCards: [{
        id: c02.id, timestamp,
        diagram: { candles: points.map((id, i) => ({ id, label: String(i + 1) })) },
      }] }),
    },
  });
  for (const invalid of [
    withLabels(['c2', 'c5']),
    withLabels(['c2', 'c5', 'c8']),
    withLabels(['c2', 'c5', 'c5']),
    withLabels(['c2', 'c5', 'c7'], '00:01'),
  ]) {
    assert.equal(buildVerifiedTeacher123Reference(invalid, importedC02, r04, bot), undefined);
  }
  const imported = withLabels(['c2', 'c5', 'c7']);
  const teacher = buildVerifiedTeacher123Reference(imported, importedC02, r04, bot);
  assert.ok(teacher);
  assert.equal(teacher.source, 'teacher');
  assert.equal(teacher.points['1']?.candleId, 'c2');
  assert.equal(teacher.points['2']?.candleId, 'c5');
  assert.equal(teacher.points['3']?.candleId, 'c7');
  assert.equal(bot?.points['3']?.status, 'unconfirmed');
  assert.equal(teacher.pivotCandle, undefined);
  assert.equal(teacher.confirmationCandle, undefined);
  assert.equal(teacher.referenceImageName, '02_tracing_1_2_3_sequence.jpg');
  const relabelled = { ...importedC02, diagram: { ...c02.diagram,
    candles: c02.diagram.candles.map(c => c.id === 'c2' ? { ...c, label: 'changed' } : c),
  } };
  assert.notEqual(getReferenceKeyVersion(importedC02, imported), getReferenceKeyVersion(relabelled, imported));
  assert.notEqual(getReferenceKeyVersion(importedC02, imported),
    getReferenceKeyVersion(importedC02, withLabels(['c2', 'c6', 'c7'])));
});

test('findFirstMarkingDisagreement identifies the earliest mismatching slot across diagram candles and still-frame coordinates', () => {
  const seed = createInitialStudyDeskState();
  const lec3 = seed.lectures.find((l) => l.lectureNumber === 3)!;
  const c02 = lec3.topicCards.find((c) => c.id === 'L03-C02')!;
  const r04 = seed.rules.find((r) => r.id === 'L03-R04')!;
  const bot = evaluateBot123Marking(c02, r04, 3)!;

  const userMarks = createEmptyUserMarks();
  userMarks['1'] = { slot: '1', status: 'marked', candleId: 'c2', label: 'C2' };
  userMarks['2'] = { slot: '2', status: 'marked', candleId: 'c4', label: 'C4' }; // disagrees with bot C5
  userMarks['3'] = { slot: '3', status: 'unconfirmed' };

  const diff = findFirstMarkingDisagreement(userMarks, undefined, bot);
  assert.equal(diff.slot, '2');
  assert.equal(diff.comparedAgainst, 'bot');
  assert.match(diff.summary, /Point 2/i);

  // Match case
  userMarks['2'] = { slot: '2', status: 'marked', candleId: 'c5', label: 'C5' };
  const matchRes = findFirstMarkingDisagreement(userMarks, undefined, bot);
  assert.equal(matchRes.slot, 'none');

  // Normalized coordinate still-frame distance tolerance (<= 0.08 matches, > 0.08 disagrees)
  const stillBot = {
    source: 'bot' as const,
    points: {
      '1': { slot: '1' as const, status: 'marked' as const, xPct: 0.25, yPct: 0.3 },
      '2': { slot: '2' as const, status: 'marked' as const, xPct: 0.52, yPct: 0.7 },
      '3': { slot: '3' as const, status: 'unconfirmed' as const },
    },
  };
  const stillUser = {
    '1': { slot: '1' as const, status: 'marked' as const, xPct: 0.27, yPct: 0.31 },
    '2': { slot: '2' as const, status: 'marked' as const, xPct: 0.85, yPct: 0.4 },
    '3': { slot: '3' as const, status: 'unconfirmed' as const },
  };
  const stillDiff = findFirstMarkingDisagreement(stillUser, undefined, stillBot);
  assert.equal(stillDiff.slot, '2');
});

test('createOpenQuestionFromMarking preserves user marks and replay time without modifying codebook approvals', () => {
  let state = createInitialStudyDeskState();
  // User approves L03-R04 first
  state = updateRuleInState(state, 'L03-R04', {
    approvedWording: 'Wait for a body close above 1 before confirming 2.',
  });
  state = approveRuleInState(state, 'L03-R04');
  const approvedBefore = state.rules.find((r) => r.id === 'L03-R04')!;
  assert.equal(approvedBefore.approvedForCodebook, true);
  assert.equal(approvedBefore.version, 1);

  const lec3 = state.lectures.find((l) => l.lectureNumber === 3)!;
  const c03 = lec3.topicCards.find((c) => c.id === 'L03-C03')!;

  const userMarks = createEmptyUserMarks();
  userMarks['1'] = { slot: '1', status: 'marked', xPct: 0.34, yPct: 0.22 };
  userMarks['2'] = { slot: '2', status: 'unconfirmed' };
  userMarks['3'] = { slot: '3', status: 'unconfirmed' };

  const { nextState, createdQuestion } = createOpenQuestionFromMarking(state, {
    lectureNumber: 3,
    card: c03,
    rule: approvedBefore,
    decisionTimestamp: '31:55',
    userPoints: userMarks,
    userNote: 'Unclear whether wick qualifies when candle closes flat.',
  });

  // Rule approval & snapshot must be completely untouched
  const approvedAfter = nextState.rules.find((r) => r.id === 'L03-R04')!;
  assert.equal(approvedAfter.approvedForCodebook, true);
  assert.equal(approvedAfter.version, 1);
  assert.deepEqual(approvedAfter.approvedSnapshot, approvedBefore.approvedSnapshot);

  // Open question embeds timestamp + marks and survives reload merge
  assert.equal(createdQuestion.lectureNumber, 3);
  assert.equal(createdQuestion.timestamp, '31:55');
  assert.match(createdQuestion.question, /34%, 22%/);
  assert.match(createdQuestion.question, /Still unconfirmed/);

  const reloaded = mergePersistedState(
    createInitialStudyDeskState(),
    serializeStudyState(nextState),
  );
  const reloadedQuestion = reloaded.openQuestions.find(
    (q) => q.id === createdQuestion.id,
  );
  assert.ok(reloadedQuestion);
  assert.equal(reloadedQuestion.timestamp, '31:55');
});

test('MarkingAttempt persists by lecture, example, ruleVersion, and referenceKeyVersion and retains historical snapshots when rule/key later changes', () => {
  let state = createInitialStudyDeskState();
  const lec3 = state.lectures.find((l) => l.lectureNumber === 3)!;
  const c02 = lec3.topicCards.find((c) => c.id === 'L03-C02')!;
  const r04 = state.rules.find((r) => r.id === 'L03-R04')!;

  const botV1 = evaluateBot123Marking(c02, r04, 3)!;
  const refV1 = getReferenceKeyVersion(c02, lec3);
  assert.equal(refV1, 1);

  const attempt: MarkingAttempt = {
    id: 'MA-01',
    lectureNumber: 3,
    cardId: 'L03-C02',
    cardTitle: c02.title,
    ruleId: r04.id,
    ruleVersion: r04.version,
    referenceKeyVersion: refV1,
    decisionTimestamp: getMarkingDecisionTimestamp(c02),
    surfaceMode: 'diagram',
    isDemoFixture: true,
    submittedAt: '2026-11-28T10:00:00.000Z',
    userPoints: {
      '1': { slot: '1', status: 'marked', candleId: 'c2', label: 'C2' },
      '2': { slot: '2', status: 'marked', candleId: 'c5', label: 'C5' },
      '3': { slot: '3', status: 'unconfirmed' },
    },
    botSnapshot: botV1,
    firstDisagreement: {
      slot: 'none',
      comparedAgainst: 'bot',
      summary: 'Matches bot key',
    },
  };

  state = saveMarkingAttemptToState(state, attempt);
  // Approve then edit L03-R04 to bump rule version from 1 -> 2
  state = updateRuleInState(state, 'L03-R04', {
    approvedWording: 'Initial approved wording.',
  });
  state = approveRuleInState(state, 'L03-R04');
  state = updateRuleInState(state, 'L03-R04', {
    approvedWording: 'Revised v2 wording.',
  });

  const updatedRule = state.rules.find((r) => r.id === 'L03-R04')!;
  assert.equal(updatedRule.version, 2);

  // Also bump reference key version via imported studyIndex on L03
  const updatedLec3 = {
    ...lec3,
    assets: {
      ...lec3.assets,
      studyIndexRaw: '{"topicCards":[{"id":"L03-C02"}]}',
    },
  };
  const refV2 = getReferenceKeyVersion(c02, updatedLec3);
  assert.notEqual(refV2, refV1);

  const reloaded = mergePersistedState(
    createInitialStudyDeskState(),
    serializeStudyState(state),
  );
  const savedAttempt = reloaded.markingAttempts?.find((a) => a.id === 'MA-01');
  assert.ok(savedAttempt);
  assert.equal(savedAttempt.ruleVersion, 1);
  assert.equal(savedAttempt.referenceKeyVersion, 1);
  assert.equal(savedAttempt.botSnapshot?.points['1']?.candleId, 'c2');
  assert.equal(savedAttempt.decisionTimestamp, '08:21');
});
