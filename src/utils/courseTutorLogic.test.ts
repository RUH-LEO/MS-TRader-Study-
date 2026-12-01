import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialStudyDeskState } from '../data/courseSeed';
import {
  buildAskCourseSourceAudit,
  buildFallbackTutorAnswer,
  formatCitationTimestampLabel,
  inspectCourseCoverage,
  normalizeCourseQuery,
  resolveTargetCardForCitation,
  retrieveCourseEvidence,
  saveTutorOpenQuestionToState,
} from './courseTutorLogic';
import {
  applyImportedFolderToLecture,
  applyImportedReferenceCollection,
} from './studyLogic';

test('normalizeCourseQuery understands shorthand, typos, timeframes, and lecture references', () => {
  const q1 = normalizeCourseQuery('M1 sweeb inside H1 toward H4 supply breaker blok');
  assert.ok(q1.expandedTerms.includes('sweep'));
  assert.ok(q1.expandedTerms.includes('breaker'));
  assert.ok(q1.expandedTerms.includes('block'));
  assert.deepEqual(q1.mentionedTimeframes, ['M1', 'H1', 'H4']);

  const q2 = normalizeCourseQuery('Why wait on this chart? Where does point 2 start in 1 2 3 fib 5 moves?');
  assert.equal(q2.isWhyWaitQuestion, true);
  assert.equal(q2.isPoint2Question, true);
  assert.equal(q2.refersToCurrentChart, true);
  assert.equal(q2.asksAboutFibonacci, true);
  assert.equal(q2.asksAboutFiveMoves, true);

  const q3 = normalizeCourseQuery('Compare L05, Lecture 10, and Lec 11');
  assert.deepEqual(q3.mentionedLectures, [5, 10, 11]);
});

test('inspectCourseCoverage accurately reports full, partial, pending, and multi-recording lectures', () => {
  let state = createInitialStudyDeskState();
  state = applyImportedFolderToLecture(state, 18, {
    sourceLabel: 'Lecture 18 Two-Part Fixture',
    recordings: [
      { id: 'L18-REC-1', name: 'L18_Part1.mp4', url: 'blob:1' },
      { id: 'L18-REC-2', name: 'L18_Part2.mp4', url: 'blob:2' },
    ],
    topicImages: [],
    detailedNotes: { name: 'notes.txt', text: '01:15 | Part 1 checklist\n03:40 | Part 2 recap' },
  });

  const cov = inspectCourseCoverage(state);
  assert.equal(cov.lectures.length, 18);

  const l03 = cov.lectures.find((l) => l.lectureNumber === 3)!;
  assert.equal(l03.coverageLevel, 'full');
  assert.equal(l03.hasTranslationDraft, true);

  const l18 = cov.lectures.find((l) => l.lectureNumber === 18)!;
  assert.equal(l18.recordings.length, 2);
  assert.equal(l18.coverageLevel, 'partial');

  const l12 = cov.lectures.find((l) => l.lectureNumber === 12)!;
  assert.equal(l12.coverageLevel, 'none');
  assert.equal(l12.status, 'pending');
});

test('retrieveCourseEvidence respects replay spoiler masking and flags missing lectures honestly', () => {
  const state = createInitialStudyDeskState();
  const maskedRetrieval = retrieveCourseEvidence(
    state,
    'Why wait on this chart instead of entering right away? Check L13 model 7.',
    {
      activeLectureNumber: 3,
      activeCardId: 'L03-C04',
      replayMasked: true,
    },
  );

  assert.ok(maskedRetrieval.visibleChartSummary?.includes('Masked replay view'));
  // Post-reveal moments must never leak when replayMasked is true
  assert.equal(
    maskedRetrieval.citations.some((c) => /reveal/i.test(c.title)),
    false,
  );
  // L13 is not imported, so coverage gap must be surfaced honestly
  assert.ok(
    maskedRetrieval.coverageGaps.some((g) => g.includes('Lecture 13') || g.includes('Model 7')),
  );
});

test('retrieveCourseEvidence separates teacher examples, translated paraphrases, research notes, and unresolved rules without auto-approving', () => {
  let state = createInitialStudyDeskState();
  state = applyImportedFolderToLecture(state, 14, {
    sourceLabel: 'Lecture 14 Fixture',
    video: { name: 'Lecture_14.mp4', url: 'blob:14' },
    topicImages: [],
    detailedNotes: {
      name: 'notes.txt',
      text: '12:10 | Trade management half profit and breakeven\nTake half profit at 1:1 and move stop to breakeven when structure confirms.',
    },
  });
  state.progress.personalNotesByLecture[14] =
    'Backtest research rule: moving to breakeven at M5 BOS was profitable across 40 samples.';

  const retrieval = retrieveCourseEvidence(
    state,
    'What did Lecture 14 teach about half profit, breakeven, and our profitable backtest M5 exit?',
    { activeLectureNumber: 14 },
  );

  assert.ok(retrieval.citations.some((c) => c.lectureNumber === 14));
  assert.ok(retrieval.citations.some((c) => c.sourceType === 'research-rule'));
  assert.ok(
    retrieval.epistemicNotes.some((n) => n.includes('never auto-approved')),
  );
  // Existing unapproved rules remain unapproved
  assert.equal(
    state.rules.every((r) => !r.approvedForCodebook),
    true,
  );
});

test('cross-lecture M1/H1/H4 and opposing breaker block queries preserve multi-recording provenance and allow saving Open Questions safely', () => {
  let state = createInitialStudyDeskState();
  state = applyImportedFolderToLecture(state, 5, {
    sourceLabel: 'L05 Fixture',
    video: { name: 'L05.mp4', url: 'blob:5' },
    topicImages: [],
    detailedNotes: {
      name: 'notes.txt',
      text: '02:00 | Internal M1 structure inside H1 pullbacks\nAn M1 sweep does not override H1 bullish trend without higher-timeframe confirmation.',
    },
  });
  state = applyImportedFolderToLecture(state, 18, {
    sourceLabel: 'L18 Fixture',
    recordings: [
      { id: 'L18-REC-1', name: 'L18_Part1.mp4', url: 'blob:18a' },
      { id: 'L18-REC-2', name: 'L18_Part2.mp4', url: 'blob:18b' },
    ],
    topicImages: [],
    studyIndex: {
      name: 'index.json',
      text: JSON.stringify({
        lectureNumber: 18,
        title: 'Execution Wrap-up',
        topicCards: [
          {
            id: 'L18-CARD-02',
            title: 'Conflicting breaker block review',
            seconds: 315,
            recordingName: 'L18_Part2.mp4',
          },
          {
            id: 'L18-CARD-03',
            title: 'Unverified follow-up slide',
          },
        ],
      }),
    },
  });

  const m1Retrieval = retrieveCourseEvidence(
    state,
    'M1 sweeb inside rising H1 toward H4 bearish supply',
    { activeLectureNumber: 5 },
  );
  assert.ok(m1Retrieval.citations.some((c) => c.lectureNumber === 5));
  const fallbackM1 = buildFallbackTutorAnswer(
    state,
    'M1 sweeb inside rising H1 toward H4 bearish supply',
    m1Retrieval,
    { activeLectureNumber: 5 },
  );
  assert.ok(fallbackM1.plainAnswer.includes('M1'));
  assert.ok(fallbackM1.chartBreakdown?.mainIdeaTimeframe);

  const breakerRetrieval = retrieveCourseEvidence(
    state,
    'Price is between a bullish breaker blok below and a bearish breaker blok above in L18',
    { activeLectureNumber: 18, activeRecordingName: 'L18_Part2.mp4' },
  );
  const part2Cit = breakerRetrieval.citations.find(
    (c) => c.lectureNumber === 18 && c.timestampVerified,
  );
  assert.ok(part2Cit);
  assert.equal(part2Cit.recordingName, 'L18_Part2.mp4');
  assert.equal(
    formatCitationTimestampLabel(part2Cit),
    'L18_Part2.mp4 · 05:15',
  );
  assert.equal(
    formatCitationTimestampLabel({
      timestamp: '',
      timestampVerified: false,
      recordingName: 'L18_Part2.mp4',
    }),
    'L18_Part2.mp4 · Timestamp unverified',
  );

  assert.ok(breakerRetrieval.suggestedOpenQuestion);
  const beforeApprovedCount = state.rules.filter((r) => r.approvedForCodebook).length;
  const { nextState, createdQuestion } = saveTutorOpenQuestionToState(
    state,
    breakerRetrieval.suggestedOpenQuestion,
  );
  assert.equal(nextState.openQuestions[0].id, createdQuestion.id);
  assert.equal(
    nextState.rules.filter((r) => r.approvedForCodebook).length,
    beforeApprovedCount,
  );
});

test('Lecture 05 cross-lecture H4/H1/M1/M5/objective/holding question flags all missing lectures honestly and retrieves all 5 lectures when imported', () => {
  const question =
    'H4 is bearish, H1 is rising into H4 supply, and M1 sweeps a high. What can I mark now? What exactly am I waiting for on M5? If price turns down, which objective can I identify before entry, and what evidence would justify holding farther?';

  // 1. With only bundled L03 imported, L05/L09/L10/L11/L14 gaps must all be flagged cleanly
  const unimportedState = createInitialStudyDeskState();
  const unimportedRet = retrieveCourseEvidence(unimportedState, question, {
    activeLectureNumber: 5,
  });
  for (const num of ['05', '09', '10', '11', '14']) {
    assert.ok(
      unimportedRet.coverageGaps.some((g) => g.includes(num)),
      `Expected coverage gap mentioning Lecture ${num}`,
    );
  }
  assert.equal(unimportedRet.suggestedOpenQuestion?.lectureNumber, 5);
  assert.equal(unimportedRet.suggestedOpenQuestion?.timestamp, '');

  // 2. When L05, L09, L10, L11, L14 are imported, all 5 lectures receive individual citations
  let fullState = createInitialStudyDeskState();
  fullState = applyImportedFolderToLecture(fullState, 5, {
    sourceLabel: 'L05 Fixture',
    video: { name: 'L05.mp4', url: 'blob:5' },
    topicImages: [],
    detailedNotes: {
      name: 'notes.txt',
      text: '04:15 | Internal structure vs main swing\nWhen H1 is rising inside bearish H4, mark the internal M1 high sweep and H1 higher low as reference points without assuming reversal yet.',
    },
  });
  fullState = applyImportedFolderToLecture(fullState, 9, {
    sourceLabel: 'L09 Fixture',
    video: { name: 'L09.mp4', url: 'blob:9' },
    topicImages: [],
    detailedNotes: {
      name: 'notes.txt',
      text: '06:20 | H4 supply and H1 counter-trend pullback\nWait inside H4 supply while H1 rises into the zone before trusting lower-timeframe bearish shifts.',
    },
  });
  fullState = applyImportedFolderToLecture(fullState, 10, {
    sourceLabel: 'L10 Fixture',
    video: { name: 'L10.mp4', url: 'blob:10' },
    topicImages: [],
    detailedNotes: {
      name: 'notes.txt',
      text: '02:10 | M5 confirmation after M1 sweep\nAfter an M1 sweep inside H4 supply, wait for an M5 body close breaking the confirming M5 low before selling.',
    },
  });
  fullState = applyImportedFolderToLecture(fullState, 11, {
    sourceLabel: 'L11 Fixture',
    video: { name: 'L11.mp4', url: 'blob:11' },
    topicImages: [],
    detailedNotes: {
      name: 'notes.txt',
      text: '09:30 | Remaining room to pre-entry objective\nBefore entry, identify the opposing H1 higher low or clean demand objective to measure remaining room.',
    },
  });
  fullState = applyImportedFolderToLecture(fullState, 14, {
    sourceLabel: 'L14 Fixture',
    video: { name: 'L14.mp4', url: 'blob:14' },
    topicImages: [],
    detailedNotes: {
      name: 'notes.txt',
      text: '14:05 | Exit alternatives and holding farther\nTake half profit at the first objective or hold farther only if H1 closes bearish through the opposing demand.',
    },
  });

  const importedRet = retrieveCourseEvidence(fullState, question, {
    activeLectureNumber: 5,
  });
  for (const lecNum of [5, 9, 10, 11, 14]) {
    assert.ok(
      importedRet.citations.some((c) => c.lectureNumber === lecNum),
      `Expected citation from Lecture ${lecNum}`,
    );
  }
  const fallback = buildFallbackTutorAnswer(fullState, question, importedRet, {
    activeLectureNumber: 5,
  });
  assert.ok(fallback.plainAnswer.includes('Unspecified parameter gap'));
});

test('Lecture 03 wick-only check omits synthetic 112.0 fixture prices and resolves exact cards for citations', () => {
  const state = createInitialStudyDeskState();
  const retrieval = retrieveCourseEvidence(
    state,
    'Why wait here on a wick-only break, and where does point 2 start in a 1 2 3 sequence?',
    {
      activeLectureNumber: 3,
      activeCardId: 'L03-C03',
      replayMasked: false,
    },
  );

  assert.equal(retrieval.visibleChartSummary?.includes('112.0'), false);
  for (const cit of retrieval.citations) {
    assert.equal(
      cit.excerpt.includes('112.0'),
      false,
      `Citation ${cit.id} leaked synthetic 112.0`,
    );
  }
  const fallback = buildFallbackTutorAnswer(
    state,
    'Why wait here on a wick-only break, and where does point 2 start in a 1 2 3 sequence?',
    retrieval,
    { activeLectureNumber: 3, activeCardId: 'L03-C03' },
  );
  assert.equal(fallback.plainAnswer.includes('112.0'), false);

  const l03 = state.lectures.find((l) => l.lectureNumber === 3)!;
  // Moment / quiz / rule citations resolve to the exact matching L03 card, not blindly C01
  assert.equal(
    resolveTargetCardForCitation(l03, {
      timestamp: '15:33',
      timestampVerified: true,
    })?.id,
    'L03-C03',
  );
  assert.equal(
    resolveTargetCardForCitation(l03, {
      timestamp: '32:08',
      timestampVerified: true,
    })?.id,
    'L03-C03',
  );
  assert.equal(
    resolveTargetCardForCitation(l03, {
      timestamp: '17:07-17:38',
      timestampVerified: true,
      ruleId: 'L03-R04',
    })?.id,
    'L03-C02',
  );
});

test('buildAskCourseSourceAudit separates supplied transcripts/notes from browser-only images and missing lectures, and citations retain file/part provenance', () => {
  let state = createInitialStudyDeskState();
  state = applyImportedFolderToLecture(state, 15, {
    sourceLabel: 'L15 Fib Fixture',
    topicImages: [{ name: 'Fib photo 07.jpg', url: 'blob:fib7' }],
    translationDraft: {
      name: 'Lecture 15 - mobile - English draft.txt',
      text: '[00:33:01.000 - 00:34:38.000] Two-click Fibonacci projection beyond Point 3.',
    },
  });
  state = applyImportedFolderToLecture(state, 18, {
    sourceLabel: 'L18 Combined Fixture',
    topicImages: [],
    translationDraft: {
      name: 'Lecture 18 - Combined English transcript.txt',
      text: '## [Part 2]\n[00:04:10.000 - 00:04:30.000] Dollar strength and macro catalyst alignment.',
    },
  });
  state = applyImportedReferenceCollection(state, 'plan-z', {
    sourceLabel: 'Plan Z Fixture',
    files: [
      {
        name: 'plan-z-shot-01.png',
        relativePath: 'Plan Z/plan-z-shot-01.png',
        kind: 'image',
        url: 'blob:pz1',
        reopenStatus: 'verified',
      },
    ],
    fileAudit: [],
  });

  const ret = retrieveCourseEvidence(
    state,
    'Compare L15 Fib two-click projection and L18 Part 2 macro catalyst, and check L12 plus Plan Z.',
    { activeLectureNumber: 15 },
  );
  const audit = buildAskCourseSourceAudit(state, ret, { activeLectureNumber: 15 });

  assert.ok(
    audit.suppliedTextSources.some(
      (s) => s.lectureCode === 'L15' && s.fileName === 'Lecture 15 - mobile - English draft.txt',
    ),
  );
  assert.ok(
    audit.suppliedTextSources.some(
      (s) => s.lectureCode === 'L18' && s.fileName === 'Lecture 18 - Combined English transcript.txt',
    ),
  );
  assert.ok(
    audit.browserOnlyMedia.some(
      (m) => m.lectureCode === 'L15' && m.fileName === 'Fib photo 07.jpg' && m.kind === 'image',
    ),
  );
  assert.ok(
    audit.browserOnlyMedia.some(
      (m) => m.lectureCode === 'PLAN-Z' && m.fileName === 'plan-z-shot-01.png',
    ),
  );
  assert.ok(audit.missingSources.some((m) => m.lectureCode === 'L12'));

  const l18TranscriptCit = ret.citations.find(
    (c) => c.lectureNumber === 18 && c.evidenceSourceKind === 'imported-transcript',
  );
  assert.ok(l18TranscriptCit);
  assert.equal(l18TranscriptCit.sourceFileName, 'Lecture 18 - Combined English transcript.txt');
  assert.equal(l18TranscriptCit.partLabel, 'Part 2');
  assert.ok(formatCitationTimestampLabel(l18TranscriptCit).includes('Part 2'));
});

