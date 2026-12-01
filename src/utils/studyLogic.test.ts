import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialStudyDeskState } from '../data/courseSeed';
import {
  applyImportedFolderToLecture,
  applyImportedReferenceCollection,
  approveRuleInState,
  buildApprovedCodebookExport,
  calculateStudyProgress,
  classifyImportedFiles,
  doesTranslationPassageSupportRule,
  formatTimestamp,
  matchTopicImageForCard,
  mergePersistedState,
  parseTimestampSeconds,
  parseTranslationDraftLines,
  reclassifyImportedTextFiles,
  resolveOpenQuestionInState,
  searchStudyDesk,
  serializeStudyState,
  updateRuleInState,
  verifyLectureMediaAfterReload,
  verifyReferenceCollectionsAfterReload,
} from './studyLogic';

test('seed catalog keeps unknown lectures as Lecture XX + Pending with all rules starting in draft', () => {
  const seed = createInitialStudyDeskState();
  const l01 = seed.lectures.find((l) => l.lectureNumber === 1);
  const l02 = seed.lectures.find((l) => l.lectureNumber === 2);
  const l03 = seed.lectures.find((l) => l.lectureNumber === 3);

  assert.equal(l01?.title, 'Lecture 01');
  assert.equal(l01?.titleVerified, false);
  assert.equal(l01?.subtitle, 'Pending');
  assert.equal(l02?.title, 'Lecture 02');
  assert.equal(l02?.titleVerified, false);
  assert.equal(l03?.titleVerified, true);
  assert.equal(l03?.durationLabel, undefined);

  assert.ok(seed.rules.every((r) => r.reviewState === 'draft'));
  assert.ok(seed.rules.every((r) => r.approvedForCodebook === false));
  assert.ok(seed.rules.every((r) => r.approvedSnapshot === undefined));
  assert.equal(buildApprovedCodebookExport(seed.rules).approvedRuleCount, 0);
});

test('parseTimestampSeconds and formatTimestamp handle mm:ss, hh:mm:ss, and ranges', () => {
  assert.equal(parseTimestampSeconds('15:33'), 933);
  assert.equal(parseTimestampSeconds('28:11'), 1691);
  assert.equal(parseTimestampSeconds('31:55'), 1915);
  assert.equal(parseTimestampSeconds('32:08'), 1928);
  assert.equal(parseTimestampSeconds('15:05-15:33'), 905);
  assert.equal(parseTimestampSeconds('01:02:03'), 3723);
  assert.equal(formatTimestamp(933), '15:33');
  assert.equal(formatTimestamp(1691), '28:11');
  assert.equal(formatTimestamp(3723), '01:02:03');
});

test('classifyImportedFiles handles nested Topic pictures JPGs and ignores system dotfiles', () => {
  const img2 = new File(['img2'], '02_bos_example.jpg', { type: 'image/jpeg' });
  Object.defineProperty(img2, 'webkitRelativePath', {
    value: 'Lecture 04/Topic pictures/02_bos_example.jpg',
  });
  const img1 = new File(['img1'], '01_structure_shift.jpg', { type: 'image/jpeg' });
  Object.defineProperty(img1, 'webkitRelativePath', {
    value: 'Lecture 04/Topic pictures/01_structure_shift.jpg',
  });
  const dsStore = new File(['junk'], '.DS_Store', { type: 'application/octet-stream' });

  const mockFiles = [
    dsStore,
    new File(['vid'], 'Lecture 04 - Market Structure_mobile.mp4', { type: 'video/mp4' }),
    new File(['pdf'], 'Lecture 04 - Illustrated quick guide.pdf', { type: 'application/pdf' }),
    img2,
    img1,
    new File(['notes'], 'Lecture_04_Detailed_study_notes.txt', { type: 'text/plain' }),
    new File(['trans'], 'Translation - working draft.txt', { type: 'text/plain' }),
  ];

  const classified = classifyImportedFiles(mockFiles);
  assert.equal(classified.detectedLectureNumber, 4);
  assert.equal(classified.videoFile?.name, 'Lecture 04 - Market Structure_mobile.mp4');
  assert.equal(classified.pdfFile?.name, 'Lecture 04 - Illustrated quick guide.pdf');
  assert.deepEqual(
    classified.topicImageFiles.map((f) => f.name),
    ['01_structure_shift.jpg', '02_bos_example.jpg'],
  );
  assert.equal(classified.unrecognizedFiles.length, 0);
});

test('applyImportedFolderToLecture activates Lecture 02 with MP4 + TXT only (no JPGs), builds timestamped topics without 15:33 or placeholder', () => {
  const seed = createInitialStudyDeskState();
  const l02Notes = `LECTURE 02 | CANDLESTICK ANATOMY AND RISK MANAGEMENT
18:59 — Retail sentiment
How trapped retail sentiment forms around obvious highs and lows.
24:53 — Bullish and bearish candle anatomy
Open, high, low, close, and wick rejection mechanics.
28:11 — Risk management
The slide gives 1–2% account risk per trade and 1:2 risk/reward.`;

  const l02Draft = `18:59 Most retail traders enter right into liquidity.
24:53 A bullish candle opens lower and closes higher; inspect the upper and lower wicks.
28:11 Keep account risk between 1-2% per trade and target at least 1:2 risk/reward.`;

  const updated = applyImportedFolderToLecture(seed, 2, {
    sourceLabel: 'Lecture 02 Folder',
    video: { name: 'Lecture_02_mobile.mp4', url: 'blob:l02-video' },
    topicImages: [],
    detailedNotes: { name: 'Detailed study notes.txt', text: l02Notes },
    translationDraft: { name: 'Translation - working draft.txt', text: l02Draft },
  });

  const l02 = updated.lectures.find((l) => l.lectureNumber === 2);
  assert.equal(l02?.status, 'imported');
  assert.equal(l02?.title, 'CANDLESTICK ANATOMY AND RISK MANAGEMENT');
  assert.equal(l02?.titleVerified, true);
  assert.equal(l02?.assets.recognition?.video, 'present');
  assert.equal(l02?.assets.recognition?.detailedNotes, 'present');
  assert.equal(l02?.assets.recognition?.translationDraft, 'present');
  assert.equal(l02?.assets.recognition?.topicImages, 'missing-optional');
  assert.equal(l02?.assets.recognition?.pdfGuide, 'missing-optional');
  assert.equal(l02?.topicCards.length, 3);
  assert.deepEqual(
    l02?.topicCards.map((c) => c.timestamp),
    ['18:59', '24:53', '28:11'],
  );
  assert.equal(l02?.topicCards.some((c) => c.watchExampleTimestamp === '15:33'), false);

  const l02Rules = updated.rules.filter((r) => r.lectureNumber === 2);
  assert.equal(l02Rules.length, 3);
  assert.ok(l02Rules.every((r) => r.reviewState === 'draft'));
  assert.ok(l02Rules.every((r) => r.approvedForCodebook === false));
  assert.equal(
    l02Rules.some((r) => /Auto-created placeholder/i.test(r.aiInterpretation)),
    false,
  );
});

test('editing an approved rule increments version, returns new version to in-review, and JSON export outputs strictly the earlier approvedSnapshot', () => {
  let state = createInitialStudyDeskState();
  // Set wording and explicitly approve v1
  state = updateRuleInState(state, 'L03-R03', {
    approvedWording:
      'v1 approved: second bearish candle must close below first bearish candle low; wick-only leaves setup unconfirmed.',
    approvedForCodebook: true,
    evidenceStatus: 'teacher-stated',
  });

  let r03 = state.rules.find((r) => r.id === 'L03-R03');
  assert.equal(r03?.reviewState, 'approved');
  assert.equal(r03?.version, 1);
  assert.ok(r03?.approvedSnapshot);
  assert.equal(r03?.approvedSnapshot?.version, 1);

  // Edit wording WITHOUT re-approving -> returns to in-review v2 while export preserves v1 snapshot
  state = updateRuleInState(state, 'L03-R03', {
    approvedWording: 'v2 draft edit still waiting for operator approval',
  });
  r03 = state.rules.find((r) => r.id === 'L03-R03');
  assert.equal(r03?.reviewState, 'in-review');
  assert.equal(r03?.version, 2);
  assert.equal(r03?.approvedForCodebook, false);

  const exportDoc = buildApprovedCodebookExport(state.rules, '2026-11-27T08:00:00.000Z');
  assert.equal(exportDoc.approvedRuleCount, 1);
  assert.equal(exportDoc.rules[0].version, 1);
  assert.equal(
    exportDoc.rules[0].approvedWording,
    'v1 approved: second bearish candle must close below first bearish candle low; wick-only leaves setup unconfirmed.',
  );

  // Now explicitly approve v2
  state = approveRuleInState(state, 'L03-R03');
  const exportDocV2 = buildApprovedCodebookExport(state.rules, '2026-11-27T08:05:00.000Z');
  assert.equal(exportDocV2.rules[0].version, 2);
  assert.equal(
    exportDocV2.rules[0].approvedWording,
    'v2 draft edit still waiting for operator approval',
  );
});

test('re-importing a lecture preserves personal notes and genuine rule approvals', () => {
  let state = createInitialStudyDeskState();
  state = updateRuleInState(state, 'L03-R03', {
    approvedWording: 'Verified L03-R03 wording',
    approvedForCodebook: true,
    evidenceStatus: 'teacher-stated',
  });
  state.progress.personalNotesByLecture[3] = 'My private wick observation note';

  const reimported = applyImportedFolderToLecture(state, 3, {
    sourceLabel: 'Re-imported L03',
    video: { name: 'L03_new.mp4', url: 'blob:new-l03' },
    topicImages: [{ name: '01_wick.jpg', url: 'blob:wick-jpg' }],
  });

  assert.equal(
    reimported.progress.personalNotesByLecture[3],
    'My private wick observation note',
  );
  const r03 = reimported.rules.find((r) => r.id === 'L03-R03');
  assert.equal(r03?.reviewState, 'approved');
  assert.equal(r03?.approvedSnapshot?.approvedWording, 'Verified L03-R03 wording');
});

test('mergePersistedState scrubs untouched auto-generated L02 placeholder and unedited legacy seed approvals', () => {
  const legacyPayload = JSON.stringify({
    rules: [
      {
        id: 'L03-R01',
        lectureNumber: 3,
        timestamp: '05:25',
        title: 'Impulse and correction',
        plainMeaning: 'Legacy',
        observableCondition: 'Legacy',
        invalidation: 'Legacy',
        evidenceStatus: 'teacher-stated',
        teacherStatement: 'Legacy',
        aiInterpretation: 'Legacy',
        approvedWording: 'Legacy seed pre-approval without userEditedAt',
        approvedForCodebook: true,
      },
      {
        id: 'L02-R01',
        lectureNumber: 2,
        timestamp: '00:00',
        title: 'Lecture 02 working rule',
        plainMeaning: 'Imported lecture starter rule',
        observableCondition: 'Verify exact candle',
        invalidation: 'Verify opposite',
        evidenceStatus: 'our-interpretation',
        teacherStatement: 'Pending verification',
        aiInterpretation: 'Auto-created placeholder from imported lecture folder. Review before approving.',
        approvedWording: '',
        approvedForCodebook: false,
      },
    ],
  });

  const restored = mergePersistedState(createInitialStudyDeskState(), legacyPayload);
  assert.equal(restored.rules.find((r) => r.id === 'L03-R01')?.approvedForCodebook, false);
  assert.equal(restored.rules.find((r) => r.id === 'L03-R01')?.reviewState, 'draft');
  assert.equal(restored.rules.some((r) => r.id === 'L02-R01'), false);
});

test('calculateStudyProgress reports import progress, study coverage, and operator approval separately', () => {
  let state = createInitialStudyDeskState();
  state.progress.completedCardIds = ['L03-C01', 'L03-C02'];
  state.progress.completedQuizIds = ['L03-Q01'];
  state = approveRuleInState(state, 'L03-R01');

  const progress = calculateStudyProgress(state);
  assert.equal(progress.importedLectureCount, 1);
  assert.equal(progress.pendingLectureCount, 17);
  assert.equal(progress.completedCardCount, 2);
  assert.equal(progress.completedQuizCount, 1);
  assert.equal(progress.approvedRuleCount, 1);
  assert.equal(progress.draftRuleCount, progress.totalRuleCount - 1);
});

test('resolveOpenQuestionInState and searchStudyDesk work cleanly across lectures', () => {
  const seed = createInitialStudyDeskState();
  const resolved = resolveOpenQuestionInState(
    seed,
    'OQ-01',
    'Use Mother Candle high wick as the opposite boundary.',
    true,
  );
  assert.equal(resolved.openQuestions.find((q) => q.id === 'OQ-01')?.status, 'resolved');
  assert.equal(resolved.rules.find((r) => r.id === 'L03-R05')?.reviewState, 'approved');

  const wickResults = searchStudyDesk(seed, 'wick-only');
  assert.ok(wickResults.some((r) => r.kind === 'rule' && r.targetRuleId === 'L03-R03'));
  assert.ok(wickResults.some((r) => r.kind === 'card'));
});

test('serializeStudyState strips blob URLs while preserving edits', () => {
  const seed = createInitialStudyDeskState();
  const edited = updateRuleInState(seed, 'L03-R03', {
    approvedWording: 'Persisted rule wording',
    approvedForCodebook: true,
  });
  edited.progress.lastVideoSeconds = 1915;

  const json = serializeStudyState(edited);
  const restored = mergePersistedState(createInitialStudyDeskState(), json);
  assert.equal(restored.progress.lastVideoSeconds, 1915);
  assert.equal(
    restored.rules.find((r) => r.id === 'L03-R03')?.approvedSnapshot?.approvedWording,
    'Persisted rule wording',
  );
});

test('parseTranslationDraftLines parses timestamped lines in multiple formats', () => {
  const lines = parseTranslationDraftLines(
    'Header line\n00:19 First line\n[18:59] - Retail sentiment\n28:11 | Risk management\n',
  );
  assert.equal(lines.length, 3);
  assert.equal(lines[1].timestamp, '18:59');
  assert.equal(lines[1].text, 'Retail sentiment');
  assert.equal(lines[2].timestamp, '28:11');
});

test('time-range heading creates one topic with start timestamp as playback link and endTimestamp preserved', () => {
  const seed = createInitialStudyDeskState();
  const l05Notes = `LECTURE 05 | POSITION SIZING AND EXECUTION
28:11 to 38:05 | A reusable risk rule
Keep risk at 1-2% per trade and target minimum 1:2 risk/reward.
- 31:40 — Position sizing worked example
At 34:15 the instructor moves the stop to breakeven after structure shifts.`;

  const updated = applyImportedFolderToLecture(seed, 5, {
    sourceLabel: 'Lecture 05 Fixture',
    video: { name: 'Lecture_05_mobile.mp4', url: 'blob:l05-video' },
    topicImages: [],
    detailedNotes: { name: 'Detailed study notes.txt', text: l05Notes },
  });

  const l05 = updated.lectures.find((l) => l.lectureNumber === 5);
  assert.ok(l05);
  assert.equal(l05.topicCards.length, 1);
  assert.equal(l05.topicCards[0].title, 'A reusable risk rule');
  assert.equal(l05.topicCards[0].timestamp, '28:11');
  assert.equal(l05.topicCards[0].watchExampleTimestamp, '28:11');
  assert.equal(l05.topicCards[0].endTimestamp, '38:05');
  assert.equal(parseTimestampSeconds('28:11 to 38:05'), 1691);

  // Separately documented teaching moments inside the broader topic stay clickable
  const momentTimestamps = (l05.topicCards[0].moments ?? []).map((m) => m.timestamp);
  assert.deepEqual(momentTimestamps, ['31:40', '34:15']);
  assert.deepEqual(
    (l05.moments ?? []).map((m) => m.timestamp),
    ['31:40', '34:15'],
  );
});

test('Lecture 02 TXT lacking 24:53 merges verified metadata without duplicating 28:11 risk topic', () => {
  const seed = createInitialStudyDeskState();
  const l02NotesWithout2453 = `LECTURE 02 | MARKET PSYCHOLOGY AND RISK
18:59 — Retail sentiment
How retail traders enter into obvious liquidity highs and lows.
28:11 to 38:05 | A reusable risk rule
The slide gives 1–2% account risk per trade and 1:2 risk/reward.
- 31:40 — Calculating stop-based lot size`;

  const updated = applyImportedFolderToLecture(seed, 2, {
    sourceLabel: 'Lecture 02 Fixture (no 24:53 in TXT)',
    video: { name: 'Lecture_02_mobile.mp4', url: 'blob:l02-video' },
    topicImages: [],
    detailedNotes: { name: 'Detailed study notes.txt', text: l02NotesWithout2453 },
  });

  const l02 = updated.lectures.find((l) => l.lectureNumber === 2);
  assert.ok(l02);
  assert.equal(l02.topicCards.length, 3);
  assert.deepEqual(
    l02.topicCards.map((c) => c.timestamp),
    ['18:59', '24:53', '28:11'],
  );
  assert.equal(l02.topicCards[0].title, 'Retail sentiment');
  assert.equal(l02.topicCards[1].title, 'Bullish and bearish candle anatomy');
  assert.equal(l02.topicCards[2].title, 'Risk management');
  assert.equal(l02.topicCards[2].endTimestamp, '38:05');

  // Exactly one risk topic (no duplicate from VERIFIED_LECTURE_METADATA[2])
  const riskCards = l02.topicCards.filter((c) =>
    /risk/i.test(`${c.title} ${c.shortExplanation}`),
  );
  assert.equal(riskCards.length, 1);

  // Sub-moment inside 28:11–38:05 remains clickable
  assert.deepEqual(
    (l02.topicCards[2].moments ?? []).map((m) => m.timestamp),
    ['31:40'],
  );
});

test('broad topic range keeps separately documented top-level headings clickable inside it', () => {
  const seed = createInitialStudyDeskState();
  const l06Notes = `LECTURE 06 | BROAD RANGE TEST
00:00 to 27:00 | Market psychology & candle foundations
Overview of session timing and market participants.
18:59 — Retail sentiment
Where retail traders cluster entries.
24:53 — Bullish and bearish candle anatomy
Reading wicks and body closes.
28:11 to 38:05 | Risk management
Keep account risk at 1-2% and minimum 1:2 risk/reward.`;

  const updated = applyImportedFolderToLecture(seed, 6, {
    sourceLabel: 'Lecture 06 Fixture',
    video: { name: 'Lecture_06_mobile.mp4', url: 'blob:l06-video' },
    topicImages: [],
    detailedNotes: { name: 'Detailed study notes.txt', text: l06Notes },
  });

  const l06 = updated.lectures.find((l) => l.lectureNumber === 6);
  assert.ok(l06);
  assert.deepEqual(
    l06.topicCards.map((c) => c.timestamp),
    ['00:00', '18:59', '24:53', '28:11'],
  );
  assert.equal(l06.topicCards[0].endTimestamp, '27:00');
  assert.equal(l06.topicCards[3].endTimestamp, '38:05');
});

test('05:05 and 10:02 | Repetition and uncertainty creates one topic at 05:05 with clickable 10:02 moment, displays verified 18:59 Retail sentiment label, and preserves 24:53/28:11 links, notes, and approvals', () => {
  let state = createInitialStudyDeskState();
  const l02Notes = `LECTURE 02 | CANDLESTICK ANATOMY AND RISK MANAGEMENT
05:05 and 10:02 | Repetition and uncertainty
How repeated setups produce hesitation and uncertainty before clean structure resolves.
18:59 — Crowd expectations before the move
How retail traders enter into obvious highs and lows.
28:11 to 38:05 | A reusable risk rule
Risk 1–2% per trade and target at least 1:2 risk/reward.`;

  state = applyImportedFolderToLecture(state, 2, {
    sourceLabel: 'L02 Import 1',
    video: { name: 'Lecture_02_mobile.mp4', url: 'blob:l02-1' },
    topicImages: [],
    detailedNotes: { name: 'Detailed study notes.txt', text: l02Notes },
  });

  // Save personal note and approve the 28:11 risk rule
  state.progress.personalNotesByLecture[2] =
    'Check 05:05/10:02 repetition, 18:59 sentiment, 24:53 anatomy, 28:11 risk.';
  const riskRule = state.rules.find(
    (r) => r.lectureNumber === 2 && r.timestamp === '28:11',
  );
  assert.ok(riskRule);
  state = updateRuleInState(state, riskRule.id, {
    approvedWording:
      'Approved L02 risk rule: 1–2% risk per trade and minimum 1:2 risk/reward.',
    approvedForCodebook: true,
    evidenceStatus: 'teacher-stated',
  });

  // Re-import twice and refresh
  for (const label of ['L02 Re-import 2', 'L02 Re-import 3']) {
    state = applyImportedFolderToLecture(state, 2, {
      sourceLabel: label,
      video: { name: 'Lecture_02_mobile.mp4', url: `blob:${label}` },
      topicImages: [],
      detailedNotes: { name: 'Detailed study notes.txt', text: l02Notes },
    });
  }
  const reloaded = mergePersistedState(
    createInitialStudyDeskState(),
    serializeStudyState(state),
  );

  const l02 = reloaded.lectures.find((l) => l.lectureNumber === 2);
  assert.ok(l02);
  assert.deepEqual(
    l02.topicCards.map((c) => c.timestamp),
    ['05:05', '18:59', '24:53', '28:11'],
  );

  // 05:05 and 10:02 | Repetition and uncertainty -> 1 topic at 05:05 with clickable 10:02 moment
  const repetitionCard = l02.topicCards[0];
  assert.equal(repetitionCard.title, 'Repetition and uncertainty');
  assert.equal(repetitionCard.timestamp, '05:05');
  assert.equal(repetitionCard.watchExampleTimestamp, '05:05');
  assert.equal(repetitionCard.endTimestamp, undefined);
  assert.deepEqual(
    (repetitionCard.moments ?? []).map((m) => m.timestamp),
    ['10:02'],
  );
  assert.ok(l02.moments?.some((m) => m.timestamp === '10:02'));

  // Verified labels applied cleanly
  assert.equal(l02.topicCards[1].timestamp, '18:59');
  assert.equal(l02.topicCards[1].title, 'Retail sentiment');
  assert.equal(l02.topicCards[2].timestamp, '24:53');
  assert.equal(l02.topicCards[2].title, 'Bullish and bearish candle anatomy');
  assert.equal(l02.topicCards[2].watchExampleTimestamp, '24:53');
  assert.equal(l02.topicCards[3].timestamp, '28:11');
  assert.equal(l02.topicCards[3].endTimestamp, '38:05');
  assert.equal(l02.topicCards[3].title, 'Risk management');
  assert.equal(l02.topicCards[3].watchExampleTimestamp, '28:11');

  // Notes & approval preserved
  assert.equal(
    reloaded.progress.personalNotesByLecture[2],
    'Check 05:05/10:02 repetition, 18:59 sentiment, 24:53 anatomy, 28:11 risk.',
  );
  const approvedRiskRule = reloaded.rules.find(
    (r) => r.lectureNumber === 2 && r.timestamp === '28:11',
  );
  assert.equal(approvedRiskRule?.reviewState, 'approved');
  assert.equal(
    approvedRiskRule?.approvedSnapshot?.approvedWording,
    'Approved L02 risk rule: 1–2% risk per trade and minimum 1:2 risk/reward.',
  );
});

test('re-importing Lecture 02 twice and refreshing preserves exactly one risk topic, personal notes, and approved rule snapshot', () => {
  let state = createInitialStudyDeskState();
  const l02Notes = `LECTURE 02 | CANDLESTICK ANATOMY AND RISK MANAGEMENT
18:59 — Retail sentiment
Retail traders chase breakouts into liquidity.
28:11 to 38:05 | A reusable risk rule
Risk 1–2% per trade and target at least 1:2 risk/reward.`;

  // First import
  state = applyImportedFolderToLecture(state, 2, {
    sourceLabel: 'L02 Import 1',
    video: { name: 'Lecture_02_mobile.mp4', url: 'blob:l02-1' },
    topicImages: [],
    detailedNotes: { name: 'Detailed study notes.txt', text: l02Notes },
  });

  // Operator writes personal note & approves the 28:11 risk rule
  state.progress.personalNotesByLecture[2] =
    'Confirmed at 28:11 slide: 1-2% risk, 1:2 R:R minimum.';
  const riskRuleBefore = state.rules.find(
    (r) => r.lectureNumber === 2 && r.timestamp === '28:11',
  );
  assert.ok(riskRuleBefore);
  state = updateRuleInState(state, riskRuleBefore.id, {
    approvedWording:
      'Approved L02 risk rule: risk 1-2% per trade with minimum 1:2 risk/reward.',
    approvedForCodebook: true,
    evidenceStatus: 'teacher-stated',
  });

  // Re-import twice
  for (const label of ['L02 Re-import 2', 'L02 Re-import 3']) {
    state = applyImportedFolderToLecture(state, 2, {
      sourceLabel: label,
      video: { name: 'Lecture_02_mobile.mp4', url: `blob:${label}` },
      topicImages: [],
      detailedNotes: { name: 'Detailed study notes.txt', text: l02Notes },
    });
  }

  // Simulate page reload via serialize + mergePersistedState
  const savedJson = serializeStudyState(state);
  const reloaded = mergePersistedState(createInitialStudyDeskState(), savedJson);

  const l02 = reloaded.lectures.find((l) => l.lectureNumber === 2);
  assert.ok(l02);
  assert.equal(l02.topicCards.length, 3);
  assert.deepEqual(
    l02.topicCards.map((c) => c.timestamp),
    ['18:59', '24:53', '28:11'],
  );
  const riskCards = l02.topicCards.filter((c) => c.timestamp === '28:11');
  assert.equal(riskCards.length, 1);
  assert.equal(riskCards[0].endTimestamp, '38:05');

  assert.equal(
    reloaded.progress.personalNotesByLecture[2],
    'Confirmed at 28:11 slide: 1-2% risk, 1:2 R:R minimum.',
  );

  const l02Rules = reloaded.rules.filter((r) => r.lectureNumber === 2);
  assert.equal(l02Rules.length, 3);
  const approvedRiskRule = l02Rules.find((r) => r.timestamp === '28:11');
  assert.equal(approvedRiskRule?.reviewState, 'approved');
  assert.equal(approvedRiskRule?.approvedForCodebook, true);
  assert.equal(
    approvedRiskRule?.approvedSnapshot?.approvedWording,
    'Approved L02 risk rule: risk 1-2% per trade with minimum 1:2 risk/reward.',
  );
});


test('a verified teaching moment keeps its label without renaming the enclosing topic', () => {
  const state = applyImportedFolderToLecture(createInitialStudyDeskState(), 2, {
    sourceLabel: 'Real-format L02 range',
    video: { name: 'Lecture 02 - mobile.mp4', url: 'blob:l02' },
    topicImages: [],
    detailedNotes: {
      name: 'Detailed study notes.txt',
      text: '13:20 to 19:56 | Context\nAt 18:59 the teacher discusses retail sentiment.',
    },
  });
  const lecture = state.lectures.find((item) => item.lectureNumber === 2);
  const topic = lecture?.topicCards.find((item) => item.timestamp === '13:20');
  assert.equal(topic?.title, 'Context');
  assert.equal(topic?.endTimestamp, '19:56');
  assert.equal(topic?.moments?.find((item) => item.timestamp === '18:59')?.label, 'Retail sentiment');
});

test('classifyImportedFiles recognizes index.json alongside nested Topic pictures, MP4, and TXT files', () => {
  const indexFile = new File(['{}'], 'index.json', { type: 'application/json' });
  Object.defineProperty(indexFile, 'webkitRelativePath', {
    value: 'Lecture 01/index.json',
  });
  const img = new File(['jpg'], '02_reading_exchange_rate.jpg', { type: 'image/jpeg' });
  Object.defineProperty(img, 'webkitRelativePath', {
    value: 'Lecture 01/Topic pictures/02_reading_exchange_rate.jpg',
  });

  const classified = classifyImportedFiles([
    indexFile,
    new File(['mp4'], 'Lecture 01 - Basics.mp4', { type: 'video/mp4' }),
    img,
    new File(['notes'], 'Detailed study notes.txt', { type: 'text/plain' }),
    new File(['trans'], 'Translation - working draft.txt', { type: 'text/plain' }),
  ]);

  assert.equal(classified.detectedLectureNumber, 1);
  assert.equal(classified.studyIndexFile?.name, 'index.json');
  assert.equal(classified.unrecognizedFiles.length, 0);
});

test('Lecture 01 index.json preserves 14 picture cards, matches Reading an exchange rate at 01:37 to its JPG, keeps one main Reading market sessions card at 16:05, keeps extra TXT timestamps as study moments, filters translation evidence, and preserves notes/approvals on re-import', () => {
  const seed = createInitialStudyDeskState();

  const l01Index = {
    lectureNumber: 1,
    title: 'Forex Basics, Exchange Rates & Market Sessions',
    topicCards: [
      {
        id: 'L01-CARD-01',
        title: 'Course overview and currency market scope',
        timestamp: '00:25',
        imagePath: 'Topic pictures/01_market_scope.jpg',
        shortExplanation: 'Overview of global FX volume and currency pairs.',
      },
      {
        id: 'L01-CARD-02',
        title: 'Reading an exchange rate',
        timestamp: '01:37',
        imagePath: 'Topic pictures/02_reading_exchange_rate.jpg',
        shortExplanation:
          'First currency is the base currency and second currency is the quote currency showing units needed per 1 base unit.',
        linkedRuleId: 'L01-RULE-02',
      },
      {
        id: 'L01-CARD-03',
        title: 'Major, minor, and cross pairs',
        timestamp: '03:10',
        imagePath: 'Topic pictures/03_major_minor_pairs.jpg',
        shortExplanation: 'Pairs with USD vs cross pairs without USD.',
      },
      {
        id: 'L01-CARD-04',
        title: 'Understanding pips and pipettes',
        timestamp: '04:45',
        imagePath: 'Topic pictures/04_pips_pipettes.jpg',
        shortExplanation: 'Fourth decimal place pip measurement on non-JPY pairs.',
      },
      {
        id: 'L01-CARD-05',
        title: 'Bid, ask, and spread cost',
        timestamp: '06:30',
        imagePath: 'Topic pictures/05_bid_ask_spread.jpg',
        shortExplanation: 'Difference between ask and bid price is the spread.',
      },
      {
        id: 'L01-CARD-06',
        title: 'Contract size and lot sizing',
        timestamp: '08:20',
        imagePath: 'Topic pictures/06_lot_sizing.jpg',
        shortExplanation: 'Standard, mini, and micro lot contract equivalents.',
      },
      {
        id: 'L01-CARD-07',
        title: 'Leverage and margin mechanics',
        timestamp: '10:40',
        imagePath: 'Topic pictures/07_leverage_margin.jpg',
        shortExplanation: 'How margin deposit enables leveraged exposure.',
      },
      {
        id: 'L01-CARD-08',
        title: 'Order types in execution',
        timestamp: '13:15',
        imagePath: 'Topic pictures/08_order_types.jpg',
        shortExplanation: 'Market execution versus buy/sell limit and stop orders.',
      },
      {
        id: 'L01-CARD-09',
        title: 'Reading market sessions',
        timestamp: '16:05',
        endTimestamp: '20:30',
        imagePath: 'Topic pictures/09_reading_market_sessions.jpg',
        shortExplanation:
          'Sydney, Tokyo, London, and New York sessions govern daily liquidity and overlap windows.',
        linkedRuleId: 'L01-RULE-09',
      },
      {
        id: 'L01-CARD-10',
        title: 'Session overlap volatility',
        timestamp: '21:10',
        imagePath: 'Topic pictures/10_session_overlap.jpg',
        shortExplanation: 'London-New York overlap produces peak institutional flow.',
      },
      {
        id: 'L01-CARD-11',
        title: 'Reading chart timeframes',
        timestamp: '24:00',
        imagePath: 'Topic pictures/11_timeframes.jpg',
        shortExplanation: 'Higher timeframe context versus lower timeframe execution.',
      },
      {
        id: 'L01-CARD-12',
        title: 'Broker selection criteria',
        timestamp: '26:35',
        imagePath: 'Topic pictures/12_brokers.jpg',
        shortExplanation: 'Regulation, execution speed, and spread transparency.',
      },
      {
        id: 'L01-CARD-13',
        title: 'Demo practice expectations',
        timestamp: '29:15',
        imagePath: 'Topic pictures/13_demo_practice.jpg',
        shortExplanation: 'Treating demo account sizing like live capital.',
      },
      {
        id: 'L01-CARD-14',
        title: 'Lecture 01 wrap-up checklist',
        timestamp: '31:50',
        imagePath: 'Topic pictures/14_wrap_up.jpg',
        shortExplanation: 'Review base/quote, pips, and active session clocks.',
      },
    ],
  };

  // Deliberately omit 01_market_scope.jpg and supply images in non-aligned order
  // so index-based matching would put the wrong JPG on L01-CARD-02.
  const suppliedImages = [
    {
      name: '09_reading_market_sessions.jpg',
      url: 'blob:img-09',
      path: 'Lecture 01/Topic pictures/09_reading_market_sessions.jpg',
    },
    {
      name: '02_reading_exchange_rate.jpg',
      url: 'blob:img-02',
      path: 'Lecture 01/Topic pictures/02_reading_exchange_rate.jpg',
    },
    {
      name: '14_wrap_up.jpg',
      url: 'blob:img-14',
      path: 'Lecture 01/Topic pictures/14_wrap_up.jpg',
    },
  ];

  // TXT notes include an extra heading/timestamps inside 16:05-20:30 that must NOT split/duplicate the main 16:05 card
  const l01Notes = `LECTURE 01 | FOREX BASICS, EXCHANGE RATES & MARKET SESSIONS
01:37 | Exchange rates breakdown
Base vs quote currency mechanics on EUR/USD.
04:12 | Quick decimal reminder
Count four decimal places on non-JPY quotes before checking pipettes.
16:05 to 20:30 | Reading market sessions and daily clocks
Session overview across Asia, London, and New York.
- 16:42 — London open transition check
At 18:15 notice how New York pre-market overlaps with London afternoon.
RULE NOTEBOOK
Teacher-stated | 19:10 | Avoid chasing dead rollover spread spikes between NY close and Sydney open.`;

  // 01:37 supports "Reading an exchange rate"; 16:05 is unrelated mic-check banter; 16:22 is extra draft timestamp
  const l01Draft = `01:35 Look at EUR/USD here: the first currency is the base currency.
01:40 The second currency is the quote currency showing how many quote units buy one base unit.
16:04 Hold on everyone, let me check my microphone battery and adjust the zoom on this monitor.
16:12 Make sure you drink water during the break before we look at the next diagram.
16:22 Remember to double-check your local clock offset against UTC.`;

  let state = applyImportedFolderToLecture(seed, 1, {
    sourceLabel: 'Lecture 01 Folder',
    video: { name: 'Lecture_01_mobile.mp4', url: 'blob:l01-video' },
    topicImages: suppliedImages,
    detailedNotes: { name: 'Detailed study notes.txt', text: l01Notes },
    translationDraft: { name: 'Translation - working draft.txt', text: l01Draft },
    studyIndex: { name: 'index.json', text: JSON.stringify(l01Index) },
  });

  const l01 = state.lectures.find((l) => l.lectureNumber === 1);
  assert.ok(l01);
  assert.equal(l01.status, 'imported');
  assert.equal(l01.title, 'Forex Basics, Exchange Rates & Market Sessions');
  assert.equal(l01.topicCards.length, 14);

  // Card 2: "Reading an exchange rate" at 01:37 preserves exact ID, title, timestamp, imagePath, and matching JPG
  const exchangeRateCard = l01.topicCards[1];
  assert.equal(exchangeRateCard.id, 'L01-CARD-02');
  assert.equal(exchangeRateCard.title, 'Reading an exchange rate');
  assert.equal(exchangeRateCard.timestamp, '01:37');
  assert.equal(exchangeRateCard.imagePath, 'Topic pictures/02_reading_exchange_rate.jpg');
  assert.equal(exchangeRateCard.customImageName, '02_reading_exchange_rate.jpg');
  assert.equal(exchangeRateCard.customImageUrl, 'blob:img-02');

  // Card 1 had imagePath 01_market_scope.jpg which was not in suppliedImages -> must not misbind img-09
  assert.equal(l01.topicCards[0].customImageUrl, undefined);

  // Exactly one main "Reading market sessions" card at 16:05
  const sessionMainCards = l01.topicCards.filter(
    (c) => c.timestamp === '16:05' || /reading market sessions/i.test(c.title),
  );
  assert.equal(sessionMainCards.length, 1);
  assert.equal(sessionMainCards[0].id, 'L01-CARD-09');
  assert.equal(sessionMainCards[0].title, 'Reading market sessions');
  assert.equal(sessionMainCards[0].customImageName, '09_reading_market_sessions.jpg');

  // Extra TXT timestamps remain clickable study moments
  const allMomentTimestamps = (l01.moments ?? []).map((m) => m.timestamp);
  assert.ok(allMomentTimestamps.includes('04:12'));
  assert.ok(allMomentTimestamps.includes('16:22'));
  assert.ok(allMomentTimestamps.includes('16:42'));
  assert.ok(allMomentTimestamps.includes('18:15'));
  assert.ok(allMomentTimestamps.includes('19:10'));
  assert.ok(
    sessionMainCards[0].moments?.some((m) => m.timestamp === '16:42'),
  );
  assert.ok(
    sessionMainCards[0].moments?.some((m) => m.timestamp === '18:15'),
  );

  // Translation shown as rule evidence ONLY when passage supports the rule
  const exchangeRule = state.rules.find((r) => r.id === 'L01-RULE-02');
  const sessionsRule = state.rules.find((r) => r.id === 'L01-RULE-09');
  assert.ok(exchangeRule);
  assert.ok(sessionsRule);
  assert.ok(exchangeRule.teacherStatement.includes('base currency'));
  assert.equal(exchangeRule.teacherStatementSource, 'translated-paraphrase');
  assert.equal(sessionsRule.teacherStatement, '');

  // Operator writes personal note and approves L01-RULE-02
  state.progress.personalNotesByLecture[1] = 'Base currency is always first in pair.';
  state = updateRuleInState(state, 'L01-RULE-02', {
    approvedWording:
      'Approved: First currency is base (1 unit); second currency is quote price.',
    approvedForCodebook: true,
    evidenceStatus: 'teacher-stated',
  });

  // Re-import Lecture 01 (full folder AND partial TXT-only re-import) and simulate reload
  state = applyImportedFolderToLecture(state, 1, {
    sourceLabel: 'Lecture 01 Re-import Full',
    video: { name: 'Lecture_01_mobile.mp4', url: 'blob:l01-video-2' },
    topicImages: suppliedImages,
    detailedNotes: { name: 'Detailed study notes.txt', text: l01Notes },
    translationDraft: { name: 'Translation - working draft.txt', text: l01Draft },
    studyIndex: { name: 'index.json', text: JSON.stringify(l01Index) },
  });
  state = applyImportedFolderToLecture(state, 1, {
    sourceLabel: 'Lecture 01 Re-import Partial Notes',
    topicImages: [],
    detailedNotes: { name: 'Detailed study notes.txt', text: l01Notes },
  });

  const reloaded = mergePersistedState(
    createInitialStudyDeskState(),
    serializeStudyState(state),
  );
  const l01After = reloaded.lectures.find((l) => l.lectureNumber === 1);
  assert.equal(l01After?.topicCards.length, 14);
  assert.equal(
    l01After?.topicCards[1].imagePath,
    'Topic pictures/02_reading_exchange_rate.jpg',
  );
  assert.equal(
    reloaded.progress.personalNotesByLecture[1],
    'Base currency is always first in pair.',
  );
  const approvedAfter = reloaded.rules.find((r) => r.id === 'L01-RULE-02');
  assert.equal(approvedAfter?.reviewState, 'approved');
  assert.equal(approvedAfter?.approvedForCodebook, true);
  assert.equal(
    approvedAfter?.approvedSnapshot?.approvedWording,
    'Approved: First currency is base (1 unit); second currency is quote price.',
  );

  // Verify IndexedDB image matcher handles reloaded images regardless of order
  const rehydratedMatch = matchTopicImageForCard(
    l01After!.topicCards[1],
    1,
    [
      { name: '14_wrap_up.jpg', url: 'blob:new-14', path: 'Lecture 01/Topic pictures/14_wrap_up.jpg' },
      { name: '02_reading_exchange_rate.jpg', url: 'blob:new-02', path: 'Lecture 01/Topic pictures/02_reading_exchange_rate.jpg' },
    ],
  );
  assert.equal(rehydratedMatch?.url, 'blob:new-02');
});

test('doesTranslationPassageSupportRule distinguishes supporting passages from unrelated or single-word tangents', () => {
  assert.equal(
    doesTranslationPassageSupportRule(
      'In EUR/USD, EUR is the base currency and USD is the quote currency showing the exchange rate.',
      {
        title: 'Reading an exchange rate',
        plainMeaning:
          'First currency is base and second is quote currency showing how much quote buys 1 base unit.',
      },
    ),
    true,
  );
  assert.equal(
    doesTranslationPassageSupportRule(
      'Next on the screen is market sessions, hold on while I check my microphone audio.',
      {
        title: 'Reading market sessions',
        plainMeaning:
          'London, New York, and Tokyo session hours govern liquidity and overlap windows.',
      },
    ),
    false,
  );
});

test('Lecture 01 index.json reads numeric topicCards[].seconds into topic list, Watch example, rule timestamp, and translation-evidence lookup, and upgrades prior 00:00 imports without losing notes or approvals', () => {
  const seed = createInitialStudyDeskState();

  const numericSecondsIndex = {
    lectureNumber: 1,
    title: 'Forex Basics, Exchange Rates & Market Sessions',
    topicCards: [
      { id: 'L01-CARD-01', title: 'Course overview and currency market scope', seconds: 25, imagePath: 'Topic pictures/01_market_scope.jpg' },
      { id: 'L01-CARD-02', title: 'Reading an exchange rate', seconds: 97, imagePath: 'Topic pictures/02_reading_exchange_rate.jpg', summary: 'Base currency and quote currency units in a pair.', linkedRuleId: 'L01-RULE-02' },
      { id: 'L01-CARD-03', title: 'Major, minor, and cross pairs', seconds: 190, imagePath: 'Topic pictures/03_major_minor_pairs.jpg' },
      { id: 'L01-CARD-04', title: 'Understanding pips and pipettes', seconds: 285, imagePath: 'Topic pictures/04_pips_pipettes.jpg' },
      { id: 'L01-CARD-05', title: 'Bid, ask, and spread cost', seconds: 390, imagePath: 'Topic pictures/05_bid_ask_spread.jpg' },
      { id: 'L01-CARD-06', title: 'Contract size and lot sizing', seconds: 500, imagePath: 'Topic pictures/06_lot_sizing.jpg' },
      { id: 'L01-CARD-07', title: 'Leverage and margin mechanics', seconds: 640, imagePath: 'Topic pictures/07_leverage_margin.jpg' },
      { id: 'L01-CARD-08', title: 'Order types in execution', seconds: 795, imagePath: 'Topic pictures/08_order_types.jpg' },
      { id: 'L01-CARD-09', title: 'Reading market sessions', seconds: 965, endSeconds: 1230, imagePath: 'Topic pictures/09_reading_market_sessions.jpg', summary: 'Sydney, Tokyo, London, and New York session hours.', linkedRuleId: 'L01-RULE-09' },
      { id: 'L01-CARD-10', title: 'Session overlap volatility', seconds: 1270, imagePath: 'Topic pictures/10_session_overlap.jpg' },
      { id: 'L01-CARD-11', title: 'Reading chart timeframes', seconds: 1440, imagePath: 'Topic pictures/11_timeframes.jpg' },
      { id: 'L01-CARD-12', title: 'Broker selection criteria', seconds: 1595, imagePath: 'Topic pictures/12_brokers.jpg' },
      { id: 'L01-CARD-13', title: 'Demo practice expectations', seconds: 1755, imagePath: 'Topic pictures/13_demo_practice.jpg' },
      { id: 'L01-CARD-14', title: 'Lecture 01 wrap-up checklist', seconds: 1910, imagePath: 'Topic pictures/14_wrap_up.jpg' },
    ],
  };

  const suppliedImages = [
    { name: '02_reading_exchange_rate.jpg', url: 'blob:num-02', path: 'Lecture 01/Topic pictures/02_reading_exchange_rate.jpg' },
    { name: '09_reading_market_sessions.jpg', url: 'blob:num-09', path: 'Lecture 01/Topic pictures/09_reading_market_sessions.jpg' },
  ];

  const l01Notes = `LECTURE 01 | FOREX BASICS, EXCHANGE RATES & MARKET SESSIONS
01:37 | Reading an exchange rate
Base currency and quote currency on EUR/USD.
16:05 to 20:30 | Reading market sessions
Daily institutional windows.
- 16:42 — London open transition check`;

  const l01Draft = `01:36 First currency is the base currency and second is the quote currency showing exchange rate units.
16:05 Let me adjust my desk microphone before the break.`;

  // Also test stale 00:00 legacy import upgrade path: simulate prior state where cards/rules had 00:00
  const staleZeroIndex = {
    ...numericSecondsIndex,
    topicCards: numericSecondsIndex.topicCards.map((c) => ({
      id: c.id,
      title: c.title,
      imagePath: c.imagePath,
      ...(c.summary ? { summary: c.summary } : {}),
      ...(c.linkedRuleId ? { linkedRuleId: c.linkedRuleId } : {}),
    })),
  };

  let state = applyImportedFolderToLecture(seed, 1, {
    sourceLabel: 'Legacy 00:00 Import',
    video: { name: 'Lecture_01_mobile.mp4', url: 'blob:l01-old' },
    topicImages: suppliedImages,
    detailedNotes: { name: 'Detailed study notes.txt', text: l01Notes },
    translationDraft: { name: 'Translation - working draft.txt', text: l01Draft },
    studyIndex: { name: 'index.json', text: JSON.stringify(staleZeroIndex) },
  });

  state.progress.personalNotesByLecture[1] = 'Keep my personal notes across upgrade.';
  state = updateRuleInState(state, 'L01-RULE-02', {
    approvedWording: 'Approved: Base currency comes first, quote currency comes second.',
    approvedForCodebook: true,
    evidenceStatus: 'teacher-stated',
  });

  // Now re-import with real numeric seconds index.json
  state = applyImportedFolderToLecture(state, 1, {
    sourceLabel: 'Numeric Seconds Re-import',
    video: { name: 'Lecture_01_mobile.mp4', url: 'blob:l01-new' },
    topicImages: suppliedImages,
    detailedNotes: { name: 'Detailed study notes.txt', text: l01Notes },
    translationDraft: { name: 'Translation - working draft.txt', text: l01Draft },
    studyIndex: { name: 'index.json', text: JSON.stringify(numericSecondsIndex) },
  });

  const l01 = state.lectures.find((l) => l.lectureNumber === 1)!;
  assert.equal(l01.topicCards.length, 14);
  assert.equal(l01.topicCards.every((c) => c.timestamp !== '00:00'), true);

  const card02 = l01.topicCards[1];
  assert.equal(card02.id, 'L01-CARD-02');
  assert.equal(card02.title, 'Reading an exchange rate');
  assert.equal(card02.timestamp, '01:37');
  assert.equal(card02.watchExampleTimestamp, '01:37');
  assert.equal(card02.diagram.subtitle, 'Lecture 01 · 01:37');
  assert.equal(card02.customImageName, '02_reading_exchange_rate.jpg');

  const card09 = l01.topicCards[8];
  assert.equal(card09.id, 'L01-CARD-09');
  assert.equal(card09.title, 'Reading market sessions');
  assert.equal(card09.timestamp, '16:05');
  assert.equal(card09.endTimestamp, '20:30');
  assert.equal(card09.watchExampleTimestamp, '16:05');
  assert.equal(card09.customImageName, '09_reading_market_sessions.jpg');
  assert.ok(card09.moments?.some((m) => m.timestamp === '16:42'));

  const rule02 = state.rules.find((r) => r.id === 'L01-RULE-02')!;
  const rule09 = state.rules.find((r) => r.id === 'L01-RULE-09')!;
  assert.equal(rule02.timestamp, '01:37');
  assert.ok(rule02.teacherStatement.includes('base currency'));
  assert.equal(rule02.approvedForCodebook, true);
  assert.equal(rule02.reviewState, 'approved');
  assert.equal(
    rule02.approvedSnapshot?.approvedWording,
    'Approved: Base currency comes first, quote currency comes second.',
  );

  assert.equal(rule09.timestamp, '16:05');
  assert.equal(rule09.teacherStatement, '');

  const reloaded = mergePersistedState(
    createInitialStudyDeskState(),
    serializeStudyState(state),
  );
  const reloadedL01 = reloaded.lectures.find((l) => l.lectureNumber === 1)!;
  assert.equal(reloadedL01.topicCards[1].timestamp, '01:37');
  assert.equal(reloadedL01.topicCards[8].timestamp, '16:05');
  assert.equal(
    reloaded.progress.personalNotesByLecture[1],
    'Keep my personal notes across upgrade.',
  );
});

test('preserves genuine 00:00, marks missing timestamps unverified, resolves unbacked 00:00 via Lecture 05 notes without bulk-replacing 00:00, and supports Lecture 18 multiple recordings', () => {
  const seed = createInitialStudyDeskState();

  const l05Index = {
    lectureNumber: 5,
    title: 'Internal Structure & Multi-Timeframe Pullbacks',
    topicCards: [
      { id: 'L05-CARD-01', title: 'Opening framing', seconds: 0 },
      { id: 'L05-CARD-02', title: 'Internal pullback boundary', timestamp: '00:00' },
      { id: 'L05-CARD-03', title: 'Unverified screenshot card' },
    ],
  };

  const l05Notes = `LECTURE 05 | INTERNAL STRUCTURE
00:00 | Opening framing
Introduces the lecture scope right at the start of the recording.
02:00 | Internal pullback boundary
Separates internal M1 pullbacks from the primary H1 swing.`;

  let state = applyImportedFolderToLecture(seed, 5, {
    sourceLabel: 'Lecture 05 Fixture',
    video: { name: 'Lecture_05.mp4', url: 'blob:l05' },
    topicImages: [],
    detailedNotes: { name: 'notes.txt', text: l05Notes },
    studyIndex: { name: 'index.json', text: JSON.stringify(l05Index) },
  });

  const l05 = state.lectures.find((l) => l.lectureNumber === 5)!;
  assert.equal(l05.topicCards[0].timestamp, '00:00');
  assert.equal(l05.topicCards[0].timestampVerified, true);
  assert.equal(l05.topicCards[0].watchExampleTimestamp, '00:00');

  // Unbacked "00:00" resolves to 02:00 via matching heading in notes, without touching CARD-01
  assert.equal(l05.topicCards[1].timestamp, '02:00');
  assert.equal(l05.topicCards[1].timestampVerified, true);

  // Missing timestamp stays unverified instead of defaulting to 00:00 or 02:00
  assert.equal(l05.topicCards[2].timestamp, '');
  assert.equal(l05.topicCards[2].timestampVerified, false);
  assert.equal(l05.topicCards[2].watchExampleTimestamp, undefined);

  const l05UnverifiedRule = state.rules.find((r) => r.relatedTopicCardId === 'L05-CARD-03');
  assert.ok(l05UnverifiedRule);
  assert.equal(l05UnverifiedRule.timestamp, '');
  assert.equal(l05UnverifiedRule.timestampVerified, false);

  // Lecture 18 with two MP4 recordings and recording attribution
  const l18Index = {
    lectureNumber: 18,
    title: 'Final Integration & Execution Checklist',
    topicCards: [
      { id: 'L18-CARD-01', title: 'Part 1 bias check', seconds: 75, recordingName: 'Lecture_18_Part1.mp4' },
      { id: 'L18-CARD-02', title: 'Part 2 execution trigger', seconds: 190, recordingName: 'Lecture_18_Part2.mp4' },
    ],
  };

  state = applyImportedFolderToLecture(state, 18, {
    sourceLabel: 'Lecture 18 Two-Recording Fixture',
    recordings: [
      { id: 'L18-REC-1', name: 'Lecture_18_Part1.mp4', url: 'blob:l18-1' },
      { id: 'L18-REC-2', name: 'Lecture_18_Part2.mp4', url: 'blob:l18-2' },
    ],
    topicImages: [],
    studyIndex: { name: 'index.json', text: JSON.stringify(l18Index) },
  });

  const l18 = state.lectures.find((l) => l.lectureNumber === 18)!;
  assert.equal(l18.assets.recordings?.length, 2);
  assert.equal(l18.assets.recordings?.[0].name, 'Lecture_18_Part1.mp4');
  assert.equal(l18.assets.recordings?.[1].name, 'Lecture_18_Part2.mp4');
  assert.equal(l18.topicCards[0].recordingName, 'Lecture_18_Part1.mp4');
  assert.equal(l18.topicCards[1].recordingName, 'Lecture_18_Part2.mp4');

  const reloaded = mergePersistedState(
    createInitialStudyDeskState(),
    serializeStudyState(state),
  );
  const reloadedL18 = reloaded.lectures.find((l) => l.lectureNumber === 18)!;
  assert.equal(reloadedL18.assets.recordings?.length, 2);
  assert.equal(Boolean(reloadedL18.assets.recordings?.[1].url), false);
  assert.equal(reloadedL18.assets.recordings?.[1].name, 'Lecture_18_Part2.mp4');
});

test('Lecture 03 refines L03-R03, L03-R05, and L03-R06 with side-by-side comparisons, drops Later Close, preserves OQ-01/OQ-02 and draft status, and upgrades legacy saved state safely', () => {
  const seed = createInitialStudyDeskState();
  const l03 = seed.lectures.find((l) => l.lectureNumber === 3)!;
  const c03 = l03.topicCards.find((c) => c.id === 'L03-C03')!;
  const c04 = l03.topicCards.find((c) => c.id === 'L03-C04')!;
  const c05 = l03.topicCards.find((c) => c.id === 'L03-C05')!;

  // No ambiguous "Later Close" anywhere on L03-C03
  assert.equal(
    c03.diagram.candles.some((c) => /later close/i.test(c.label ?? '')),
    false,
  );
  assert.equal(
    JSON.stringify(c03.comparisonExamples).includes('Later Close'),
    false,
  );

  // L03-C03 side-by-side structure & delayed close reveal
  const comp03 = c03.comparisonExamples!;
  assert.ok(comp03);
  assert.equal(comp03.ruleId, 'L03-R03');
  assert.equal(comp03.openQuestionId, 'OQ-02');
  assert.equal(comp03.panels[0].outcome, 'qualifies');
  assert.equal(comp03.panels[1].outcome, 'unconfirmed');
  assert.equal(comp03.steps.length, 3);
  assert.equal(comp03.steps[0].decisionCandleClosed, false);
  assert.equal(comp03.steps[1].decisionCandleClosed, false);
  assert.equal(comp03.steps[2].decisionCandleClosed, true);
  assert.ok(
    comp03.panels.every((p) =>
      p.stepSnapshots.every((s) =>
        s.levels.some((lvl) => lvl.label.includes('Bear 1 Low (112.0)')),
      ),
    ),
  );

  // L03-C04 inside-bar cancellation & OQ-01
  const comp04 = c04.comparisonExamples!;
  assert.ok(comp04);
  assert.equal(comp04.ruleId, 'L03-R05');
  assert.equal(comp04.openQuestionId, 'OQ-01');
  assert.equal(comp04.panels[0].outcome, 'qualifies');
  assert.equal(comp04.panels[1].outcome, 'cancelled');
  assert.equal(comp04.panels[1].timestamp, '22:28–22:58');

  // L03-C05 engulfing extreme wick vs larger body failure
  const comp05 = c05.comparisonExamples!;
  assert.ok(comp05);
  assert.equal(comp05.ruleId, 'L03-R06');
  assert.equal(comp05.panels[0].outcome, 'qualifies');
  assert.equal(comp05.panels[1].outcome, 'fails');
  assert.equal(comp05.panels[1].timestamp, '26:21–26:34');

  // All Lecture 03 rules remain draft for user review
  const l03Rules = seed.rules.filter((r) => r.lectureNumber === 3);
  assert.ok(l03Rules.every((r) => r.reviewState === 'draft'));
  assert.ok(l03Rules.every((r) => r.approvedForCodebook === false));

  // Legacy saved state containing stale Later Close candle upgrades cleanly while preserving notes & approvals
  const approvedState = approveRuleInState(seed, 'L03-R01');
  approvedState.progress.personalNotesByLecture[3] = 'Preserve my L03 note';
  const legacySaved = JSON.parse(serializeStudyState(approvedState));
  const savedL03 = legacySaved.lectures.find((l: { lectureNumber: number }) => l.lectureNumber === 3);
  const savedC03 = savedL03.topicCards.find((c: { id: string }) => c.id === 'L03-C03');
  savedC03.diagram.candles.push({
    id: 'c6',
    label: 'Later Close',
    open: 112.5,
    high: 112.8,
    low: 110.2,
    close: 110.8,
    isFutureInQuiz: true,
  });
  delete savedC03.comparisonExamples;

  const upgraded = mergePersistedState(seed, JSON.stringify(legacySaved));
  const upgradedC03 = upgraded.lectures
    .find((l) => l.lectureNumber === 3)!
    .topicCards.find((c) => c.id === 'L03-C03')!;

  assert.equal(
    upgradedC03.diagram.candles.some((c) => c.label === 'Later Close'),
    false,
  );
  assert.ok(upgradedC03.comparisonExamples);
  assert.equal(upgraded.progress.personalNotesByLecture[3], 'Preserve my L03 note');
  assert.equal(
    upgraded.rules.find((r) => r.id === 'L03-R01')?.reviewState,
    'approved',
  );
});

test('explicit multi-TXT transcript selector, combined L18 Whisper timestamps, and SRT/VTT rejection audit work cleanly', () => {
  const mkFile = (name: string) => new File(['sample'], name, { type: 'text/plain' });

  // 1. Combined L18 transcript + Whisper SRT + extra draft TXT
  const filesL18 = [
    mkFile('Lecture 18 - Combined English transcript.txt'),
    mkFile('Translation - working draft.txt'),
    mkFile('Detailed study notes.txt'),
    new File(['1\n00:00:01,000 --> 00:00:03,000\nHello'], 'Lecture 18 Part 1.srt', {
      type: 'application/x-subrip',
    }),
  ];
  const classified = classifyImportedFiles(filesL18);
  assert.equal(classified.detectedLectureNumber, 18);
  assert.equal(classified.translationDraftFile?.name, 'Lecture 18 - Combined English transcript.txt');
  assert.equal(classified.detailedNotesFile?.name, 'Detailed study notes.txt');
  assert.equal(classified.candidateTextFiles?.length, 3);
  assert.equal(classified.unsupportedSubtitleFiles?.length, 1);
  assert.ok(classified.unsupportedSubtitleFiles?.[0].reason.includes('.txt'));

  const extraSkip = classified.fileAudit.find((a) => a.fileName === 'Translation - working draft.txt');
  assert.equal(extraSkip?.disposition, 'skipped');

  const srtReject = classified.fileAudit.find((a) => a.fileName === 'Lecture 18 Part 1.srt');
  assert.equal(srtReject?.disposition, 'rejected');

  // Reclassify explicitly: promote Translation - working draft.txt to Primary Transcript
  const reclassified = reclassifyImportedTextFiles(classified, {
    'Translation - working draft.txt': 'transcript',
    'Lecture 18 - Combined English transcript.txt': 'skip',
    'Detailed study notes.txt': 'notes',
  });
  assert.equal(reclassified.translationDraftFile?.name, 'Translation - working draft.txt');
  assert.equal(reclassified.detailedNotesFile?.name, 'Detailed study notes.txt');

  // 2. Parse L18 combined transcript preserving [Part 1]/[Part 2]/[Part 3] + Whisper timestamps
  const combinedRaw = [
    '## [Part 1] Macro fundamentals (Part 1)',
    '[00:00:05.680 - 00:00:29.060] Welcome to fundamental macro analysis in Part 1.',
    '',
    '## [Part 2] Dollar correlation (Part 2)',
    '[00:01:12.000 - 00:01:30.500] In Part 2 we examine interest rates and dollar strength.',
    '',
    '## [Part 3] Final review',
    '[00:02:05.250 - 00:02:20.000] Part 3 wraps up risk discipline.',
  ].join('\n');

  const parsedLines = parseTranslationDraftLines(combinedRaw);
  assert.equal(parsedLines.length, 3);
  assert.equal(parsedLines[0].partLabel, 'Part 1');
  assert.equal(parsedLines[0].timestamp, '00:05');
  assert.equal(parsedLines[1].partLabel, 'Part 2');
  assert.equal(parsedLines[1].timestamp, '01:12');
  assert.equal(parsedLines[2].partLabel, 'Part 3');
  assert.equal(parsedLines[2].timestamp, '02:05');
});

test('Fib photo 01-08 route to Lecture 15, non-duplicate re-import preserves approvals/notes, and reload verification flags missing IDB blobs', () => {
  const fibFiles = Array.from({ length: 8 }, (_, i) => {
    const f = new File([`img-${i + 1}`], `Fib photo 0${i + 1}.jpg`, { type: 'image/jpeg' });
    return f;
  });
  const classifiedFib = classifyImportedFiles(fibFiles);
  assert.equal(classifiedFib.detectedLectureNumber, 15);
  assert.equal(classifiedFib.topicImageFiles.length, 8);
  assert.equal(classifiedFib.contactSheetFiles ?? undefined, undefined);

  let state = createInitialStudyDeskState();
  state = applyImportedFolderToLecture(state, 15, {
    sourceLabel: 'Fib & L15 Import',
    topicImages: fibFiles.slice(0, 7).map((f) => ({ name: f.name, url: `blob:l15-${f.name}` })),
    translationDraft: {
      name: 'Lecture 15 - mobile - English draft.txt',
      text: '[00:27:40.000 - 00:28:05.000] Three-click ABC trend-based extension explained.\n[00:33:01.000 - 00:34:38.000] Two-click projection beyond Point 3.',
    },
    fileAudit: classifiedFib.fileAudit,
  });

  state.progress.personalNotesByLecture[15] = 'Keep my L15 study note';
  const r15 = state.rules.find((r) => r.lectureNumber === 15);
  assert.ok(r15);
  state = approveRuleInState(state, r15.id);

  // Re-import overlapping Fib photos + new Fib photo 08 without duplicates or losing notes/approvals
  state = applyImportedFolderToLecture(state, 15, {
    sourceLabel: 'Fib Re-Import',
    topicImages: fibFiles.map((f) => ({ name: f.name, url: `blob:l15-new-${f.name}` })),
  });

  const l15 = state.lectures.find((l) => l.lectureNumber === 15)!;
  assert.equal(l15.assets.topicImages.length, 8);
  assert.equal(state.progress.personalNotesByLecture[15], 'Keep my L15 study note');
  assert.equal(state.rules.find((r) => r.id === r15.id)?.reviewState, 'approved');
  assert.ok(state.openQuestions.some((q) => q.id === 'L15-Q01'));

  // Cards distinguish Three-Click ABC Extension (27:40) vs Two-Click Beyond-Point-3 Projection (33:01)
  assert.ok(l15.topicCards.some((c) => /three-click/i.test(c.title) && c.timestamp === '27:40'));
  assert.ok(l15.topicCards.some((c) => /two-click/i.test(c.title) && c.timestamp === '33:01'));

  // Reload verification passes when IDB returns all 8 blobs, and flags missingFiles when blobs are absent
  const persisted = mergePersistedState(createInitialStudyDeskState(), serializeStudyState(state));
  const persistedL15 = persisted.lectures.find((l) => l.lectureNumber === 15)!;
  const failedReload = verifyLectureMediaAfterReload(persistedL15, undefined);
  assert.equal(failedReload.assets.reloadVerification?.allSavedFilesOpenable, false);
  assert.equal(failedReload.assets.reloadVerification?.missingFiles.length, 8);

  const passedReload = verifyLectureMediaAfterReload(persistedL15, {
    recordings: [],
    topicImages: fibFiles.map((f) => ({ name: f.name, url: `blob:rehydrated-${f.name}` })),
  });
  assert.equal(passedReload.assets.reloadVerification?.allSavedFilesOpenable, true);
  assert.equal(passedReload.assets.reloadVerification?.verifiedImageCount, 8);
});

test('Reference collections (Plan Z & Shared Course References) import cleanly separate from Lectures 01-18 and verify on reload', () => {
  const pzClassified = classifyImportedFiles([
    new File(['pz1'], 'Plan Z References/pz-01.png', { type: 'image/png' }),
  ]);
  assert.equal(pzClassified.targetCollection, 'plan-z');

  let state = createInitialStudyDeskState();
  state = applyImportedReferenceCollection(state, 'plan-z', {
    sourceLabel: 'Plan Z Folder',
    files: [
      {
        name: 'pz-01.png',
        relativePath: 'Plan Z References/pz-01.png',
        kind: 'image',
        url: 'blob:pz-01',
        reopenStatus: 'verified',
      },
      {
        name: 'Plan Z Notes.txt',
        relativePath: 'Plan Z References/Plan Z Notes.txt',
        kind: 'text',
        textContent: 'C to D short vs D to E bounce open questions.',
        reopenStatus: 'text-saved',
      },
    ],
    fileAudit: pzClassified.fileAudit,
  });

  // Lectures 01-18 imported count stays untouched (only L03 bundled)
  assert.equal(calculateStudyProgress(state).importedLectureCount, 1);

  const reloaded = mergePersistedState(createInitialStudyDeskState(), serializeStudyState(state));
  const verifiedCols = verifyReferenceCollectionsAfterReload(
    reloaded.referenceCollections,
    new Map([
      [
        'plan-z',
        [
          {
            name: 'pz-01.png',
            relativePath: 'Plan Z References/pz-01.png',
            kind: 'image',
            url: 'blob:rehydrated-pz-01',
          },
        ],
      ],
    ]),
  );
  const planZ = verifiedCols.find((c) => c.id === 'plan-z')!;
  assert.equal(planZ.files.find((f) => f.name === 'pz-01.png')?.reopenStatus, 'verified');
  assert.equal(planZ.files.find((f) => f.name === 'Plan Z Notes.txt')?.reopenStatus, 'text-saved');
});





