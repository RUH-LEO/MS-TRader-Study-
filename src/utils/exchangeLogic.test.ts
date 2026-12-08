import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialStudyDeskState } from '../data/courseSeed';
import {
  analyzeTeachingSessionChanges,
  auditSbtModelsAgainstCourse,
  buildCoursePackV1,
  CHART_MOMENT_V1_JSON_SCHEMA,
  COURSE_PACK_V1_JSON_SCHEMA,
  evaluateChartMomentBlindMarking,
  getMarketSessionsStatus,
  parseTradyDeepLink,
  publishCoursePackV1,
  SAMPLE_CHART_MOMENT_XAUUSD_V1,
  SAMPLE_DIAGNOSTIC_CHART_MOMENT_V1,
  saveChartMomentDisagreementToOpenQuestion,
  validateAndImportChartMomentV1,
  validateCandidatePlan,
} from './exchangeLogic';
import { applyImportedFolderToLecture, approveRuleInState, updateRuleInState } from './studyLogic';

test('CoursePack v1 exports only approved rules by default, preserves genuine 00:00 and Lecture 18 recording IDs, and keeps pack history', () => {
  let state = createInitialStudyDeskState();

  // Approve L03-R02 and give L03-R01 a genuine 00:00 timestamp and approve it
  state = updateRuleInState(state, 'L03-R01', {
    timestamp: '00:00',
    timestampVerified: true,
    approvedWording: 'Separate impulse leg from correction leg starting at 00:00.',
    evidenceStatus: 'teacher-stated',
  });
  state = approveRuleInState(state, 'L03-R01');

  // Import Lecture 18 with two recordings and a rule referencing Part 2
  state = applyImportedFolderToLecture(state, 18, {
    sourceLabel: 'L18 Multipart Fixture',
    recordings: [
      { id: 'L18-REC-1', name: 'L18_Part1.mp4', url: 'blob:1' },
      { id: 'L18-REC-2', name: 'L18_Part2.mp4', url: 'blob:2' },
    ],
    topicImages: [],
    studyIndex: {
      name: 'index.json',
      text: JSON.stringify({
        lectureNumber: 18,
        title: 'Execution Wrap-Up',
        topicCards: [
          {
            id: 'L18-C01',
            title: 'Part 2 Execution Checklist',
            seconds: 0,
            recordingName: 'L18_Part2.mp4',
            linkedRuleId: 'L18-R01',
          },
        ],
        rules: [
          {
            id: 'L18-R01',
            title: 'Part 2 Risk Gate',
            timestamp: '00:00',
            timestampVerified: true,
            recordingName: 'L18_Part2.mp4',
            plainMeaning: 'Verify risk gate before entry.',
            observableCondition: 'Stop size within 1-2% account cap.',
            invalidation: 'Oversized stop.',
            evidenceStatus: 'teacher-stated',
          },
        ],
      }),
    },
  });
  state = updateRuleInState(state, 'L18-R01', {
    approvedWording: 'Part 2 Risk Gate: keep stop within 1-2% account cap.',
  });
  state = approveRuleInState(state, 'L18-R01');

  const { nextState: state1, publishedPack: pack1 } = publishCoursePackV1(state, {
    publishedAt: '2026-11-28T10:00:00Z',
  });

  assert.equal(pack1.schemaVersion, 'course-pack.v1');
  assert.equal(pack1.packVersion, 1);
  assert.equal(pack1.includesUnapprovedDrafts, false);
  assert.equal(pack1.approvedRuleCount, 2);

  const r01 = pack1.rules.find((r) => r.ruleId === 'L03-R01')!;
  assert.equal(r01.timestamp, '00:00');
  assert.equal(r01.seconds, 0);
  assert.equal(r01.timestampVerified, true);

  const r18 = pack1.rules.find((r) => r.ruleId === 'L18-R01')!;
  assert.equal(r18.recordingId, 'L18-REC-2');
  assert.equal(r18.recordingName, 'L18_Part2.mp4');
  assert.equal(r18.seconds, 0);

  // Publish v2 after approving another rule; v1 must remain preserved in packHistory
  const state2Base = approveRuleInState(
    updateRuleInState(state1, 'L03-R03', {
      approvedWording: 'Two bearish candles with body close below first low.',
    }),
    'L03-R03',
  );
  const { nextState: state2, publishedPack: pack2 } = publishCoursePackV1(state2Base, {
    publishedAt: '2026-11-28T12:00:00Z',
  });

  assert.equal(pack2.packVersion, 2);
  assert.equal(state2.coursePackHistory?.length, 2);
  assert.equal(state2.coursePackHistory?.[1].packVersion, 1);
  assert.equal(state2.coursePackHistory?.[1].approvedRuleCount, 2);
});

test('auditSbtModelsAgainstCourse never fabricates unimported SBT models', () => {
  const state = createInitialStudyDeskState();
  const models = auditSbtModelsAgainstCourse(state);
  assert.equal(models.length, 8);
  assert.ok(models.every((m) => m.verificationStatus === 'unverified-pending-import'));
});

test('validateAndImportChartMomentV1 validates schema, strips credentials/account IDs, and prevents duplicates while preserving notes', () => {
  const state = createInitialStudyDeskState();

  const badVersion = validateAndImportChartMomentV1(state, {
    ...SAMPLE_CHART_MOMENT_XAUUSD_V1,
    schemaVersion: 'chart-moment.v0',
  });
  assert.equal(badVersion.ok, false);
  if (!badVersion.ok) {
    assert.ok(badVersion.error.includes('Incompatible schemaVersion'));
  }

  const withCreds = {
    ...SAMPLE_CHART_MOMENT_XAUUSD_V1,
    apiKey: 'secret-key-123',
    accountId: 'ACC-999',
    instrument: {
      ...SAMPLE_CHART_MOMENT_XAUUSD_V1.instrument,
      token: 'bearer-xyz',
    },
  };
  const imported = validateAndImportChartMomentV1(state, withCreds);
  assert.equal(imported.ok, true);
  if (!imported.ok) return;

  assert.equal(imported.duplicateUpdated, false);
  assert.deepEqual(
    imported.record.strippedSensitiveKeys.sort(),
    ['accountId', 'apiKey', 'instrument.token'],
  );
  assert.equal('apiKey' in imported.record.moment, false);

  // Add operator notes and re-import same snapshotId -> notes must survive
  const stateWithNotes = {
    ...imported.nextState,
    chartMoments: imported.nextState.chartMoments?.map((m) =>
      m.snapshotId === imported.record.snapshotId
        ? { ...m, operatorNotes: 'Keep waiting for M5 body close below 2739.40.' }
        : m,
    ),
  };
  const reimported = validateAndImportChartMomentV1(
    stateWithNotes,
    SAMPLE_CHART_MOMENT_XAUUSD_V1,
  );
  assert.equal(reimported.ok, true);
  if (!reimported.ok) return;
  assert.equal(reimported.duplicateUpdated, true);
  assert.equal(
    reimported.record.operatorNotes,
    'Keep waiting for M5 body close below 2739.40.',
  );
  assert.equal(reimported.nextState.chartMoments?.length, 1);
});

test('validateCandidatePlan enforces WAIT vs Actual entry, short/long target direction, Lecture 15 Fib isolation, and lesson card matching', () => {
  const state = createInitialStudyDeskState();
  const diag = validateCandidatePlan(SAMPLE_DIAGNOSTIC_CHART_MOMENT_V1, state);

  assert.equal(diag.priceFieldLabel, 'Planning reference');
  assert.equal(diag.validatedRunnerTarget, undefined);
  assert.equal(diag.opposingReferenceLabel, 'Opposing upside reference: 2755.95');
  assert.ok(diag.issues.some((i) => i.category === 'wait-label'));
  assert.ok(diag.issues.some((i) => i.category === 'target-direction'));
  assert.ok(diag.issues.some((i) => i.category === 'fib-anchor'));

  // Mirrored LONG check: runner target below entry must be flagged as invalid
  const longBad = validateCandidatePlan({
    ...SAMPLE_CHART_MOMENT_XAUUSD_V1,
    candidatePlan: {
      direction: 'long',
      status: 'CONFIRMED',
      entryPrice: 2743.9,
      stopPrice: 2740.0,
      tp1Price: 2752.0,
      runnerTargetPrice: 2731.5,
    },
  });
  assert.equal(longBad.validatedRunnerTarget, undefined);
  assert.equal(longBad.opposingReferenceLabel, 'Opposing downside reference: 2731.50');

  // Inside Lecture 15 sample, anchors 3216.41 and 3257.12 compute 1.618 = 3282.28 cleanly
  const l15Valid = validateCandidatePlan({
    ...SAMPLE_CHART_MOMENT_XAUUSD_V1,
    linkedLectureNumber: 15,
    candidatePlan: {
      direction: 'long',
      status: 'CONFIRMED',
      entryPrice: 3257.12,
      stopPrice: 3216.41,
      tp1Price: 3282.28,
      fibAnchors: {
        instrument: 'XAU/USD',
        timeframe: 'M5',
        anchor0Price: 3216.41,
        anchor0TimeUtc: '2026-11-28T13:30:00Z',
        anchor1Price: 3257.12,
        anchor1TimeUtc: '2026-11-28T14:00:00Z',
        mode: 'measured-extension',
        exampleId: 'L15-FIB-SAMPLE',
      },
    },
  });
  assert.equal(l15Valid.fibComputation?.extension1618, 3282.28);
  assert.equal(
    l15Valid.issues.some((i) => i.category === 'fib-anchor'),
    false,
  );
});

test('evaluateChartMomentBlindMarking & saveChartMomentDisagreementToOpenQuestion preserve approvals', () => {
  let state = createInitialStudyDeskState();
  const res = validateAndImportChartMomentV1(state, SAMPLE_CHART_MOMENT_XAUUSD_V1);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  state = res.nextState;

  const evalResult = evaluateChartMomentBlindMarking(
    res.record.userBlindMarks,
    SAMPLE_CHART_MOMENT_XAUUSD_V1.timeframes.M5.visibleCandles,
    SAMPLE_CHART_MOMENT_XAUUSD_V1.timeframes.M5.observedMarks,
  );
  assert.equal(evalResult.firstDisagreement.slot, '1');

  const beforeApproved = state.rules.filter((r) => r.approvedForCodebook).length;
  const { nextState, createdQuestion } = saveChartMomentDisagreementToOpenQuestion(
    state,
    res.record,
    'M5',
    '2026-11-28T13:50:00Z',
    'L03-R02',
    'Scanner marked Point 1 at 13:50 before lower low check.',
  );
  assert.equal(nextState.openQuestions[0].id, createdQuestion.id);
  assert.equal(createdQuestion.linkedRuleId, 'L03-R02');
  assert.equal(
    nextState.rules.filter((r) => r.approvedForCodebook).length,
    beforeApproved,
  );
});

test('analyzeTeachingSessionChanges detects clarifications and contradictions across existing rules', () => {
  const state = createInitialStudyDeskState();
  const diffs = analyzeTeachingSessionChanges(
    state,
    10,
    'Retracement & Breaker Clarifications',
    '12:15 | Never accept a wick-only break on a two-candle retracement; wait for a full body close.\n18:40 | Confirming candle for 1-2-3 impulse and correction also requires closing past Point 1.',
  );
  assert.ok(diffs.length >= 1);
  assert.ok(diffs.some((d) => d.relation === 'contradicts' || d.relation === 'clarifies'));
});

test('parseTradyDeepLink preserves genuine 00:00 and recording selection', () => {
  const target0 = parseTradyDeepLink(
    '?view=deep-study&lecture=18&recording=L18_Part2.mp4&ts=00:00&ruleId=L18-R01&from=trady&returnUrl=https%3A%2F%2Ftrady.example%2F',
  );
  assert.ok(target0);
  assert.equal(target0.lectureNumber, 18);
  assert.equal(target0.recordingName, 'L18_Part2.mp4');
  assert.equal(target0.timestamp, '00:00');
  assert.equal(target0.seconds, 0);
  assert.equal(target0.fromApp, 'trady');
  assert.equal(target0.returnUrl, 'https://trady.example/');
});

test('getMarketSessionsStatus accurately detects London-NY overlap and weekend closure', () => {
  // Thursday 14:45 UTC -> London, NY, Overlap, and US Equities all open
  const thuOverlap = getMarketSessionsStatus(new Date('2026-11-26T14:45:00Z'));
  assert.equal(thuOverlap.isWeekend, false);
  assert.equal(
    thuOverlap.windows.find((w) => w.id === 'london-ny-overlap')?.isOpen,
    true,
  );
  assert.equal(
    thuOverlap.windows.find((w) => w.id === 'us-equities')?.isOpen,
    true,
  );

  // Saturday 14:45 UTC -> all FX/Equities closed
  const sat = getMarketSessionsStatus(new Date('2026-11-28T14:45:00Z'));
  assert.equal(sat.isWeekend, true);
  assert.ok(sat.windows.every((w) => !w.isOpen));
});

test('Shared CoursePack v1 and ChartMoment v1 JSON Schemas validate sample exports and public/exchange sample is labeled test data', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  const state = createInitialStudyDeskState();
  const pack = buildCoursePackV1(state, { includeDraftsForStudyPreview: true });
  assert.equal(pack.schemaVersion, COURSE_PACK_V1_JSON_SCHEMA.properties.schemaVersion.const);
  assert.equal(
    SAMPLE_CHART_MOMENT_XAUUSD_V1.schemaVersion,
    CHART_MOMENT_V1_JSON_SCHEMA.properties.schemaVersion.const,
  );

  const coursePackSchema = JSON.parse(
    readFileSync(resolve(process.cwd(), 'public/exchange/course-pack.v1.schema.json'), 'utf8'),
  ) as { required: string[]; properties: { schemaVersion: { const: string } } };
  const sampleCoursePack = JSON.parse(
    readFileSync(resolve(process.cwd(), 'public/exchange/sample-course-pack.v1.json'), 'utf8'),
  ) as Record<string, unknown>;
  const chartMomentSchema = JSON.parse(
    readFileSync(resolve(process.cwd(), 'public/exchange/chart-moment.v1.schema.json'), 'utf8'),
  ) as { required: string[]; properties: { schemaVersion: { const: string } } };

  for (const reqKey of coursePackSchema.required) {
    assert.ok(reqKey in sampleCoursePack, `Missing required CoursePack key: ${reqKey}`);
  }
  assert.equal(sampleCoursePack.schemaVersion, coursePackSchema.properties.schemaVersion.const);
  assert.equal(sampleCoursePack.isTestData, true);
  assert.match(String(sampleCoursePack.testDataNotice ?? ''), /TEST DATA/i);
  assert.match(String(sampleCoursePack.scopeLabel ?? ''), /TEST DATA/i);
  assert.equal(chartMomentSchema.properties.schemaVersion.const, 'chart-moment.v1');
});

test('Synthetic Chart Moment normalizes candles and a WAIT plan, and preserves notes on re-import', () => {
  const sample = SAMPLE_CHART_MOMENT_XAUUSD_V1;
  const rawJson = JSON.stringify({
    ...sample,
    snapshotId: 'synthetic-chart-moment-wait',
    provider: 'demo-offline',
    decisionTimeUtc: '2026-11-28T14:15:00Z',
    timeframes: {
      M5: { timeframe: 'M5', visibleCandles: sample.timeframes.M5!.visibleCandles.filter((c) => c.isClosed), observedMarks: [] },
    },
    candidatePlan: { status: 'WAIT', direction: 'short', planningReferencePrice: 2731, stopPrice: 2735.4 },
    linkedRuleIds: [{ ruleId: 'RULE-L10-H4H1M5' }],
  });

  const state0 = createInitialStudyDeskState();
  const res1 = validateAndImportChartMomentV1(state0, rawJson);
  assert.equal(res1.ok, true);
  if (!res1.ok) return;

  assert.equal(res1.record.snapshotId, 'synthetic-chart-moment-wait');
  assert.equal(res1.record.moment.instrument.symbol, 'XAU/USD');
  assert.equal(res1.record.moment.primaryTimeframe, 'M5');
  assert.equal(res1.record.moment.provider, 'demo-offline');
  assert.equal(Date.parse(res1.record.moment.decisionTimeUtc), Date.parse('2026-11-28T14:15:00Z'));
  assert.equal(res1.record.futureRevealed, false);

  const tf5m = res1.record.moment.timeframes.M5;
  assert.ok(tf5m);
  assert.equal(tf5m.visibleCandles.length, 8);
  assert.equal(tf5m.observedMarks.length, 0);
  assert.equal(tf5m.futureCandles, undefined);
  assert.ok(tf5m.visibleCandles[0].timeUtc.endsWith('Z'));
  assert.equal(tf5m.visibleCandles[0].isClosed, true);
  assert.equal(res1.record.moment.candidatePlan?.status, 'WAIT');
  assert.equal(res1.record.moment.candidatePlan?.direction, 'short');
  assert.equal(res1.record.moment.candidatePlan?.planningReferencePrice, 2731);
  assert.equal(res1.record.moment.candidatePlan?.stopPrice, 2735.4);
  assert.equal(res1.record.moment.linkedRuleIds?.[0]?.ruleId, 'RULE-L10-H4H1M5');

  const withNote = {
    ...res1.nextState,
    chartMoments: res1.nextState.chartMoments?.map((m) =>
      m.snapshotId === 'synthetic-chart-moment-wait'
        ? { ...m, operatorNotes: 'Protected swing at 2735.40; wait for body close.' }
        : m,
    ),
  };

  const res2 = validateAndImportChartMomentV1(withNote, rawJson);
  assert.equal(res2.ok, true);
  if (!res2.ok) return;
  assert.equal(res2.duplicateUpdated, true);
  assert.equal(res2.nextState.chartMoments?.length, 1);
  assert.equal(
    res2.record.operatorNotes,
    'Protected swing at 2735.40; wait for body close.',
  );
});
