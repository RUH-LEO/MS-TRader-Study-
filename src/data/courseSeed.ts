import type {
  GlossaryTerm,
  LectureRecord,
  OpenQuestion,
  StudyDeskState,
  StudyRule,
  TopicCard,
  VerifiedLectureMetadata,
} from '../types/study';

export const VERIFIED_LECTURE_METADATA: Record<number, VerifiedLectureMetadata> = {
  2: {
    lectureNumber: 2,
    topics: [
      {
        timestamp: '18:59',
        title: 'Retail sentiment',
        summary:
          'How trapped retail sentiment forms around obvious highs and lows.',
        keywords: ['retail sentiment', 'retail', 'sentiment'],
      },
      {
        timestamp: '24:53',
        title: 'Bullish and bearish candle anatomy',
        summary:
          'Reading open, high, low, close, and upper/lower wick rejection on bullish and bearish candles.',
        keywords: ['candle anatomy', 'bullish and bearish', 'anatomy'],
      },
      {
        timestamp: '28:11',
        title: 'Risk management',
        summary:
          'Risk management slide: 1–2% account risk per trade and minimum 1:2 risk/reward.',
        keywords: ['risk management', 'risk rule', 'risk/reward', '1:2', '1-2%', '1–2%'],
      },
    ],
  },
  3: {
    lectureNumber: 3,
    title: 'Market Pattern and Retracement Criteria',
    topics: [],
    moments: [
      { timestamp: '08:21', label: 'ICI pattern' },
      { timestamp: '15:33', label: 'Wick rejected' },
      { timestamp: '19:43', label: 'Mother Candle' },
      { timestamp: '22:28', label: 'Opposite boundary cancellation' },
      { timestamp: '25:16', label: 'Engulfing' },
      { timestamp: '26:21', label: 'Engulfing replay pause' },
      { timestamp: '31:55', label: 'Quiz pause' },
      { timestamp: '32:08', label: 'Reveal' },
    ],
  },
};

export const LECTURE_03_VIDEO_URL =
  '/assets/aistudio/Lecture_03_-_mobile_4db03a5a.mp4';
export const LECTURE_03_PDF_URL =
  '/assets/aistudio/Lecture_03_-_Illustrated_quick_guide_f0b2cd22.pdf';
export const LECTURE_03_NOTES_URL =
  '/assets/aistudio/Detailed_study_notes_21ef96b9.txt';
export const LECTURE_03_TRANSLATION_URL =
  '/assets/aistudio/Translation_-_working_draft_b50a5891.txt';

export const LECTURE_03_NOTES_TEXT = `LECTURE 03 | MARKET PATTERN AND RETRACEMENT CRITERIA
All timestamps refer to the local recording.

05:25 | Impulse and correction
The teacher divides a directional move into a driving leg (impulse) and a pullback (correction or retracement). Trace the fast rise in the sketch, the slower path back, then the next rise. The correction can contain smaller swings of its own.
Cover the right half of the sketch. Which leg can you already label, and which outcome would still require future candles?

10:25 | Tracing the 1-2-3 sequence
The teacher calls this impulse-correction-impulse (ICI). In the rising example, 1 marks the first impulse high. A later close above 1 confirms the lowest intervening wick as 2. The next qualifying pullback identifies the new impulse high, 3. The falling example reverses the geometry.
Mark the numbered turning points on swings. Counting three consecutive candle bodies answers a different question.

15:25 | Two-candle retracement
After a rise, find two bearish candles. The second must close below the first bearish candle's low. At 15:33 the instructor rejects a wick-only break. Once the pullback qualifies, mark the swing high and wait. The falling example mirrors the test using bullish candles and the first candle's high.
Replay the second candle one step at a time. At what point can you distinguish a trade below the boundary from a close below it?

22:05 | Inside bars and the mother range
In the rising example the bearish mother candle supplies two references: its opening price and its low wick. Bars inside can accumulate. A bearish close below the low qualifies the pullback. A close through the opposite boundary first cancels this candidate. In the falling example inspect the bullish mother candle's open and high.
Follow the candidate from 19:43, then compare the cancellation at 22:28-22:58. Preserve both boundaries until one side resolves. Equality at a boundary needs a separate convention.

27:05 | The engulfing-bar principle
After a fall, the teacher shows one bullish counter-candle closing through the preceding bearish candle's high. He marks the lowest wick and accepts a retracement without waiting for a second green candle. The rising example shows the corresponding bearish move.
Pause at 26:21-26:34. Identify the previous candle's extreme and the counter-candle close. A larger body alone can leave the previous wick intact.

28:45 | When is a swing low known?
The teacher draws a pullback low, marks it with a question and then sketches a rise through the earlier high. The lowest price can be located retrospectively; confirmation arrives later.
Record two times: the candle that made the low and the first candle on which the swing could be confirmed. This prevents hindsight in a replay.

35:25 | Replay a bullish sequence
On the chart, trace the pullback inside the marked area and the subsequent recovery through the upper line. The corresponding high and low make it possible to check the earlier whiteboard sketch against actual candles.
Pause before the recovery. Mark the candidate swing and what would confirm it. Advance one candle and update only from visible prices.

48:45 | Read structure across several legs
The closing chart combines a rising sequence and several descending swings. Horizontal lines preserve local references, while the drawn paths show how smaller moves sit within a larger leg.
Start with one swing high and low. Work left to right. If a local bounce stays below its prior high, explain which level still matters and why.`;

const LECTURE_03_TOPIC_CARDS: TopicCard[] = [
  {
    id: 'L03-C01',
    lectureNumber: 3,
    indexNumber: 1,
    totalInLecture: 8,
    title: 'Impulse and correction',
    timestamp: '05:25',
    watchExampleTimestamp: '05:25',
    shortExplanation:
      'A directional market alternates between a fast, unidirectional impulse leg (institutional position-taking) and a slower, two-sided correction or retracement (gradual profit-taking).',
    replayCheckPrompt:
      'Cover the right half of the chart. Which leg can you already label, and which outcome still requires future candles?',
    visibleNow:
      'A sharp unidirectional rise followed by slower two-sided candles drifting back.',
    waitingFor:
      'Objective retracement criteria (Rule 1, 2, or 3) before declaring the impulse finished.',
    invalidation:
      'Continuation of the sharp directional push without a qualifying pullback rule.',
    linkedRuleId: 'L03-R01',
    diagram: {
      id: 'diag-l03-c01',
      title: 'Impulse vs. Correction',
      subtitle: 'Fast directional leg vs. slower two-sided profit-taking',
      timeframeLabel: 'Structure Sketch · 05:25',
      candles: [
        { id: 'c1', label: 'A', open: 100, high: 105, low: 99, close: 104.5 },
        { id: 'c2', open: 104.5, high: 111, low: 104, close: 110.5 },
        { id: 'c3', label: 'Imp', open: 110.5, high: 117.5, low: 110, close: 116.5 },
        { id: 'c4', open: 116.5, high: 117, low: 113.5, close: 114 },
        { id: 'c5', open: 114, high: 115, low: 111.5, close: 112.3 },
        { id: 'c6', open: 112.3, high: 113.4, low: 110.2, close: 111.2 },
        { id: 'c7', label: 'Corr', open: 111.2, high: 112.2, low: 109.2, close: 110.6 },
        { id: 'c8', open: 110.6, high: 116, low: 110, close: 115.5, isFutureInQuiz: true },
        { id: 'c9', label: 'Imp 2', open: 115.5, high: 121.5, low: 115, close: 120.8, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'lvl1', price: 117.5, label: 'Impulse High', style: 'dashed', tone: 'teal' },
      ],
      annotations: [
        { candleId: 'c3', text: 'Fast impulse leg', position: 'above' },
        { candleId: 'c7', text: 'Slower correction', position: 'below' },
      ],
    },
  },
  {
    id: 'L03-C02',
    lectureNumber: 3,
    indexNumber: 2,
    totalInLecture: 8,
    title: 'Tracing the 1-2-3 sequence',
    timestamp: '10:25',
    watchExampleTimestamp: '08:21',
    shortExplanation:
      'In a rising ICI (Impulse-Correction-Impulse) sequence, 1 is the first impulse high; a later body close above 1 confirms the lowest intervening wick as 2, and the next qualifying pullback confirms 3.',
    replayCheckPrompt:
      'Mark the numbered turning points on swings. Counting three consecutive candle bodies answers a different question.',
    visibleNow:
      'First confirmed impulse high (1) and a completed pullback holding above the prior origin.',
    waitingFor:
      'A candle body close above level 1 to confirm the lowest intervening wick as point 2.',
    invalidation:
      'Breaking below the starting origin before closing above 1 shifts the sequence out of bullish ICI.',
    linkedRuleId: 'L03-R04',
    diagram: {
      id: 'diag-l03-c02',
      title: '1-2-3 Sequence (ICI)',
      subtitle: 'Body close above 1 locks intervening lowest wick as 2',
      timeframeLabel: 'ICI Pattern · 10:25',
      candles: [
        { id: 'c1', open: 100, high: 106, low: 99.5, close: 105.2 },
        { id: 'c2', label: '1', open: 105.2, high: 112.5, low: 104.8, close: 111.3, isReference: true },
        { id: 'c3', open: 111.3, high: 111.8, low: 108, close: 108.5 },
        { id: 'c4', open: 108.5, high: 109.2, low: 105.8, close: 106.4 },
        { id: 'c5', label: '2', open: 106.4, high: 108, low: 104.2, close: 107.6 },
        { id: 'c6', open: 107.6, high: 111.8, low: 107.2, close: 111.1 },
        { id: 'c7', label: 'Close>1', open: 111.1, high: 115.2, low: 110.8, close: 114.6 },
        { id: 'c8', label: '3', open: 114.6, high: 118.4, low: 114, close: 117.5, isFutureInQuiz: true },
        { id: 'c9', open: 117.5, high: 117.8, low: 114.5, close: 115, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'l1', price: 112.5, label: 'Point 1 High', style: 'dashed', tone: 'teal' },
        { id: 'l2', price: 104.2, label: 'Point 2 Lowest Wick', style: 'solid', tone: 'neutral', hideInQuiz: true },
      ],
      annotations: [
        { candleId: 'c2', text: '1', position: 'above' },
        { candleId: 'c5', text: '2 (confirmed on close > 1)', position: 'below', hideInQuiz: true },
        { candleId: 'c7', text: 'Body close > 1', position: 'above' },
      ],
    },
  },
  {
    id: 'L03-C03',
    lectureNumber: 3,
    indexNumber: 3,
    totalInLecture: 8,
    title: 'Two-candle retracement',
    timestamp: '15:25',
    watchExampleTimestamp: '15:33',
    shortExplanation:
      'In a rising market, the second bearish candle must close its body below the first bearish candle’s low for the two-candle retracement rule. A wick-only break leaves the two-candle test unconfirmed; evaluate the inside-bar rule independently.',
    replayCheckPrompt:
      'Replay the second candle one step at a time. At what point can you distinguish a trade below the boundary from a close below it?',
    visibleNow:
      'Rising impulse followed by a first bearish candle and a second bearish candle probing downward.',
    waitingFor:
      'The second bearish candle to CLOSE its body strictly below the first bearish candle’s low wick.',
    invalidation:
      'A wick-only break leaves the two-candle retracement test unconfirmed; evaluate the inside-bar rule independently against the mother-candle range.',
    linkedRuleId: 'L03-R03',
    diagram: {
      id: 'diag-l03-c03',
      title: 'Two-Candle Retracement vs. Wick-Only Break',
      subtitle: '15:33 rule check & 31:55 chart replay test (illustrative schematic)',
      timeframeLabel: 'Illustrative Schematic · 15:33 / 31:55',
      candles: [
        { id: 'c1', open: 104, high: 110.5, low: 103.5, close: 109.8 },
        { id: 'c2', open: 109.8, high: 116, low: 109.2, close: 115.2 },
        { id: 'c3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
        { id: 'c4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
        { id: 'c5', label: 'Bear 2 (Wick)', open: 113.2, high: 114.2, low: 110.6, close: 112.5 },
        { id: 'c6', label: 'Later Close', open: 112.5, high: 113.0, low: 109.8, close: 110.4, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'ref-low', price: 112.0, label: 'Bear 1 Low Wick', style: 'dashed', tone: 'amber' },
        { id: 'mc-open', price: 118.4, label: 'MC Open', style: 'solid', tone: 'neutral', hideInQuiz: true },
      ],
      annotations: [
        { candleId: 'c4', text: '1st Bearish', position: 'above' },
        { candleId: 'c5', text: 'Wick < Low, close > Low', position: 'below', hideInQuiz: true },
        { candleId: 'c6', text: 'Confirmed close < Low', position: 'above', hideInQuiz: true },
      ],
      quizPromptQuestion: 'Has the two-candle retracement started at Candle 5?',
    },
    quiz: {
      id: 'L03-Q01',
      ruleId: 'L03-R03',
      cardId: 'L03-C03',
      pauseTimestamp: '31:55',
      revealTimestamp: '32:08',
      revealEndTimestamp: '32:22',
      promptQuestion:
        'At 31:55, the second bearish candle pushed a wick below the first bearish candle’s low, then closed back above it. Has the retracement started?',
      visibleNowSummary:
        'Bearish Candle 1 established a reference low. Candle 2 swept below that low with its wick, but its closing body remained above the first candle’s low.',
      options: [
        {
          id: 'opt-wait',
          label: 'Wait—the wick crossed, but the candle hasn’t closed below the reference low.',
          isCorrect: true,
          feedback:
            'Correct. At 32:08 the teacher answers “No”: a wick-only break leaves the two-candle test unconfirmed, and the inside-bar rule is evaluated independently against the Mother Candle range.',
        },
        {
          id: 'opt-started',
          label: 'Yes—two red candles printed and price traded below the first low.',
          isCorrect: false,
          feedback:
            'Not yet. Trading below the boundary via a wick is rejected at 15:33 and 32:08. You must wait for a body close below the reference low.',
        },
        {
          id: 'opt-invalid',
          label: 'Invalidated—the whole upward trend has already reversed.',
          isCorrect: false,
          feedback:
            'Incorrect. Nothing is invalidated yet; the two-candle test remains unconfirmed while the inside-bar rule is tracked independently on the Mother Candle boundaries.',
        },
      ],
      teacherExplanation:
        'At 32:08, the teacher explains (translated paraphrase): “The answer is no—the second candle did not close below the first candle’s low, it only left a wick. Evaluate it under the Inside Bar rule and mark the Mother Candle boundaries.”',
      afterRevealLesson:
        'Because Candle 2 did not close below Candle 1’s low, the two-candle test remains unconfirmed. Evaluate the Inside Bar rule independently against the Mother Candle’s boundaries until a body close resolves it.',
    },
  },
  {
    id: 'L03-C04',
    lectureNumber: 3,
    indexNumber: 4,
    totalInLecture: 8,
    title: 'Inside bars and the mother range',
    timestamp: '22:05',
    watchExampleTimestamp: '19:43',
    shortExplanation:
      'Evaluate the inside-bar rule independently against the first counter-candle (Mother Candle) range: closing beyond the directional wick qualifies retracement, while closing through the disputed opposite boundary (open vs. high wick) cancels it.',
    replayCheckPrompt:
      'Follow the candidate from 19:43, then compare the cancellation at 22:28–22:58. Preserve both boundaries until one side resolves.',
    visibleNow:
      'Bearish Mother Candle with its opening price and low wick, containing multiple inner candles.',
    waitingFor:
      'Either a bearish close below the Mother Candle low wick (confirms retracement) or a bullish close above the opposite boundary (cancels candidate).',
    invalidation:
      'A body close above the Mother Candle’s opposite boundary (22:28–22:58) cancels the candidate; note the open question between Open vs. High wick when a prominent upper wick exists.',
    linkedRuleId: 'L03-R05',
    diagram: {
      id: 'diag-l03-c04',
      title: 'Mother Candle Boundaries & Cancellation',
      subtitle: '19:43–20:43 qualification vs. 22:28–22:58 opposite close cancellation (illustrative schematic)',
      timeframeLabel: 'Mother Range · 22:05',
      candles: [
        { id: 'c1', open: 111, high: 118.5, low: 110.5, close: 118.0 },
        { id: 'c2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
        { id: 'c3', label: 'IB 1', open: 113.5, high: 116.5, low: 112.4, close: 115.2 },
        { id: 'c4', label: 'IB 2', open: 115.2, high: 117.4, low: 113.0, close: 116.8 },
        { id: 'c5', label: 'Cancel >Open', open: 116.8, high: 120.0, low: 116.4, close: 119.6, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'm-open', price: 118.0, label: 'MC Open', style: 'dashed', tone: 'amber' },
        { id: 'm-high', price: 119.2, label: 'MC High Wick (Open Q)', style: 'dashed', tone: 'neutral' },
        { id: 'm-low', price: 112.0, label: 'MC Low Wick', style: 'solid', tone: 'teal' },
      ],
      annotations: [
        { candleId: 'c2', text: 'Mother Candle', position: 'above' },
        { candleId: 'c5', text: 'Opposite break cancels', position: 'above', hideInQuiz: true },
      ],
    },
  },
  {
    id: 'L03-C05',
    lectureNumber: 3,
    indexNumber: 5,
    totalInLecture: 8,
    title: 'The engulfing-bar principle',
    timestamp: '27:05',
    watchExampleTimestamp: '25:16',
    shortExplanation:
      'A single counter-candle whose body closes beyond the preceding impulse candle’s opposite extreme wick qualifies the retracement immediately without needing a second counter-candle.',
    replayCheckPrompt:
      'Pause at 26:21–26:34. Identify the previous candle’s extreme and the counter-candle close. A larger body alone can leave the previous wick intact.',
    visibleNow:
      'Strong impulse candle followed by a single large counter-candle testing the prior candle’s extreme wick.',
    waitingFor:
      'The counter-candle body to close strictly past the preceding candle’s opposite extreme wick.',
    invalidation:
      'Having a big body that fails to close past the preceding candle’s extreme wick leaves the engulfing condition unmet.',
    linkedRuleId: 'L03-R06',
    diagram: {
      id: 'diag-l03-c05',
      title: 'Single-Candle Engulfing Qualification',
      subtitle: '25:16–26:34 · Body must close beyond prior extreme wick',
      timeframeLabel: 'Engulfing Rule · 27:05',
      candles: [
        { id: 'c1', open: 118, high: 119, low: 113, close: 114 },
        { id: 'c2', label: 'Bear Imp', open: 114, high: 115.0, low: 108.5, close: 109.5, isReference: true },
        { id: 'c3', label: 'Bull Engulf', open: 109.2, high: 116.4, low: 108.8, close: 115.8 },
        { id: 'c4', open: 115.8, high: 117.5, low: 114.2, close: 116.9, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'prev-high', price: 115.0, label: 'Prior Candle High Wick (115.0)', style: 'dashed', tone: 'teal' },
        { id: 'imp-low', price: 108.5, label: 'Marked Swing Low (108.5)', style: 'solid', tone: 'neutral', hideInQuiz: true },
      ],
      annotations: [
        { candleId: 'c2', text: 'Lowest wick marked', position: 'below', hideInQuiz: true },
        { candleId: 'c3', text: 'Closes > 115.0 wick', position: 'above' },
      ],
    },
  },
  {
    id: 'L03-C06',
    lectureNumber: 3,
    indexNumber: 6,
    totalInLecture: 8,
    title: 'When is a swing low known?',
    timestamp: '28:45',
    watchExampleTimestamp: '17:07',
    shortExplanation:
      'A swing low is located retrospectively at the lowest intervening wick, but it only becomes knowable later when price closes above the prior swing high.',
    replayCheckPrompt:
      'Record two times: the candle that made the low and the first candle on which the swing could be confirmed. This prevents hindsight in a replay.',
    visibleNow:
      'Marked impulse high (1) and a pullback dipping to a candidate low wick.',
    waitingFor:
      'A candle body close above level 1; only at that confirmation candle is the intervening lowest wick officially labeled 2.',
    invalidation:
      'Before closing above 1, any deeper dip creates a new candidate low; closing below the prior structural low breaks the bullish sequence.',
    linkedRuleId: 'L03-R08',
    diagram: {
      id: 'diag-l03-c06',
      title: 'Extreme Timestamp vs. Confirmation Timestamp',
      subtitle: 'Separate extreme_candle_time from confirmation_candle_time',
      timeframeLabel: 'Anti-Hindsight · 28:45',
      candles: [
        { id: 'c1', label: '1', open: 106, high: 114.0, low: 105.5, close: 113.2, isReference: true },
        { id: 'c2', open: 113.2, high: 113.5, low: 109.5, close: 110.2 },
        { id: 'c3', label: 'Extreme t0', open: 110.2, high: 110.8, low: 106.0, close: 108.5 },
        { id: 'c4', open: 108.5, high: 112.4, low: 108.0, close: 111.8 },
        { id: 'c5', label: 'Confirm t1', open: 111.8, high: 115.6, low: 111.5, close: 114.9, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'high1', price: 114.0, label: 'Prior High 1 (114.0)', style: 'dashed', tone: 'teal' },
        { id: 'low2', price: 106.0, label: 'Low ? (Known at t1)', style: 'solid', tone: 'amber' },
      ],
      annotations: [
        { candleId: 'c3', text: 'Low made here (t0)', position: 'below' },
        { candleId: 'c5', text: 'Knowable here (t1)', position: 'above', hideInQuiz: true },
      ],
    },
  },
  {
    id: 'L03-C07',
    lectureNumber: 3,
    indexNumber: 7,
    totalInLecture: 8,
    title: 'Replay a bullish sequence',
    timestamp: '35:25',
    watchExampleTimestamp: '35:25',
    shortExplanation:
      'Walking through the live Gold Spot 4h chart verifies the whiteboard 1-2-3 rules: wait for two-candle / inside-bar / engulfing qualification before locking highs, and wait for body close above prior high before locking lows.',
    replayCheckPrompt:
      'Pause before the recovery. Mark the candidate swing and what would confirm it. Advance one candle and update only from visible prices.',
    visibleNow:
      'Bullish leg completing pullback qualification into a marked consolidation zone.',
    waitingFor:
      'Breakout body close above the upper marked high line to transition into the next impulse leg.',
    invalidation:
      'Body close below the prior confirmed higher low invalidates the bullish sequence.',
    linkedRuleId: 'L03-R04',
    diagram: {
      id: 'diag-l03-c07',
      title: 'Gold Spot 4h Bullish Sequence Replay',
      subtitle: 'Checking whiteboard rules against real candles (35:25)',
      timeframeLabel: 'XAUUSD 4h · 35:25',
      candles: [
        { id: 'c1', open: 102, high: 109, low: 101.5, close: 108.5 },
        { id: 'c2', label: '1', open: 108.5, high: 113.8, low: 108.0, close: 112.4, isReference: true },
        { id: 'c3', open: 112.4, high: 112.8, low: 109.6, close: 110.2 },
        { id: 'c4', label: '2', open: 110.2, high: 111.5, low: 107.8, close: 111.0 },
        { id: 'c5', open: 111.0, high: 113.2, low: 110.5, close: 112.9 },
        { id: 'c6', label: 'BOS', open: 112.9, high: 116.8, low: 112.6, close: 115.9, isFutureInQuiz: true },
        { id: 'c7', label: '3', open: 115.9, high: 119.2, low: 115.4, close: 118.4, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'upper', price: 113.8, label: 'Upper High Reference (1)', style: 'dashed', tone: 'teal' },
      ],
      annotations: [
        { candleId: 'c2', text: '1', position: 'above' },
        { candleId: 'c4', text: '2', position: 'below', hideInQuiz: true },
        { candleId: 'c6', text: 'Recovery close', position: 'above', hideInQuiz: true },
      ],
    },
  },
  {
    id: 'L03-C08',
    lectureNumber: 3,
    indexNumber: 8,
    totalInLecture: 8,
    title: 'Read structure across several legs',
    timestamp: '48:45',
    watchExampleTimestamp: '41:44',
    shortExplanation:
      'Multi-leg mapping transitions from bullish HH/HL to bearish LL/LH once price closes past the structural higher low, keeping smaller internal swings anchored inside the primary leg.',
    replayCheckPrompt:
      'Start with one swing high and low. Work left to right. If a local bounce stays below its prior high, explain which level still matters and why.',
    visibleNow:
      'Sequence shifting from higher lows into lower lows and lower highs on the closing chart.',
    waitingFor:
      'A qualifying bullish retracement rule before labeling each new lower low (LL) and waiting for lower-low continuation.',
    invalidation:
      'A body close above the protected lower high (LH) signals a structural shift back upward.',
    linkedRuleId: 'L03-R02',
    diagram: {
      id: 'diag-l03-c08',
      title: 'Multi-Leg Structure Mapping (HH/HL to LL/LH)',
      subtitle: '41:44–48:45 · Left-to-right swing chaining',
      timeframeLabel: 'Multi-Leg · 48:45',
      candles: [
        { id: 'c1', label: 'HH', open: 114, high: 120, low: 113.5, close: 118.5 },
        { id: 'c2', label: 'HL', open: 118.5, high: 118.8, low: 112.0, close: 113.5, isReference: true },
        { id: 'c3', open: 113.5, high: 115.5, low: 109.5, close: 110.2 },
        { id: 'c4', label: 'LL', open: 110.2, high: 111.0, low: 105.0, close: 106.2 },
        { id: 'c5', label: 'LH', open: 106.2, high: 112.5, low: 105.8, close: 111.6 },
        { id: 'c6', open: 111.6, high: 112.0, low: 104.2, close: 104.8, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'hl-ref', price: 112.0, label: 'Prior Protected HL (112.0)', style: 'dashed', tone: 'amber' },
        { id: 'll-ref', price: 105.0, label: 'Swing Low LL (105.0)', style: 'solid', tone: 'teal' },
      ],
      annotations: [
        { candleId: 'c1', text: 'HH', position: 'above' },
        { candleId: 'c2', text: 'HL broken', position: 'below' },
        { candleId: 'c5', text: 'LH holds', position: 'above' },
      ],
    },
  },
];

// All seeded/demo rules start in DRAFT status (`approvedForCodebook: false`, `reviewState: 'draft'`).
// Machine-translated speech statements are marked `translated-paraphrase` until explicitly verified.
const LECTURE_03_RULES: StudyRule[] = [
  {
    id: 'L03-R01',
    lectureNumber: 3,
    timestamp: '08:21-08:36',
    title: 'ICI Impulse-Correction-Impulse Sequence',
    plainMeaning:
      'Market structure alternates between Impulse, Correction (retracement), and Impulse (ICI) in either bullish or bearish direction.',
    observableCondition:
      'Fast directional leg (position-taking) followed by slower two-sided pullback (profit-taking), then a subsequent directional leg closing beyond the first impulse extreme.',
    invalidation:
      'Failing to close beyond point 1 and instead closing through the correction origin voids the directional ICI continuation.',
    evidenceStatus: 'teacher-stated',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'We have an impulse, correction and impulse, and this is called ICI pattern — observe the sequence in either direction. (08:21–08:36)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Define ICI structurally by swing sequence (points 1, 2, 3), not by counting three consecutive candles.',
    approvedWording:
      'Market structure follows Impulse -> Correction -> Impulse (1-2-3) in either direction; never substitute a 3-candle body count for swing structure.',
    approvedForCodebook: false,
    relatedTopicCardId: 'L03-C01',
  },
  {
    id: 'L03-R02',
    lectureNumber: 3,
    timestamp: '13:15-13:28 & 25:16-26:34',
    title: 'Three Alternative Retracement Triggers (OR Logic)',
    plainMeaning:
      'The three retracement rules (Two-Candle, Inside Bar, Engulfing Bar) are alternative ways to recognize the start of a retracement; any single qualifying criterion is sufficient.',
    observableCondition:
      'Trigger retracement start as soon as (Rule 1: Two-Candle Break) OR (Rule 2: Mother Candle Boundary Break after Inside Bar) OR (Rule 3: Single Engulfing Close) evaluates true.',
    invalidation:
      'Requiring all three rules simultaneously is invalid and would miss valid retracements.',
    evidenceStatus: 'teacher-stated',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'Three different rules exist to recognize retracement start; any one of those three confirms the impulse extreme and starts the retracement phase. (13:15–13:28, 27:09–27:18)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Model retracement recognition as a logical OR across the three candle patterns rather than a sequential AND pipeline.',
    approvedWording:
      'A retracement starts when ANY ONE of the three criteria triggers: Two-Candle Retracement, Inside Bar Mother Break, or Engulfing Bar.',
    approvedForCodebook: false,
    relatedTopicCardId: 'L03-C08',
  },
  {
    id: 'L03-R03',
    lectureNumber: 3,
    timestamp: '15:05-15:33',
    title: 'Two-Candle Retracement (Close vs. Wick Rule)',
    plainMeaning:
      'In a rising leg, two consecutive bearish candles qualify the two-candle retracement only if the second bearish candle closes its body below the first bearish candle’s low. A wick-only break leaves the two-candle test unconfirmed; evaluate the inside-bar rule independently.',
    observableCondition:
      'Rising market: Candle[i] is bearish and Candle[i+1] is bearish with Close[i+1] < Low[i]. Falling market: Candle[i] is bullish and Candle[i+1] is bullish with Close[i+1] > High[i]. Exact equality remains an open question (OQ-02).',
    invalidation:
      'If Candle[i+1] wicks past Low[i] (or High[i] in a downtrend) without closing past it, the two-candle test stays unconfirmed; evaluate the inside-bar rule independently against the mother-candle range.',
    evidenceStatus: 'teacher-stated',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'If the next candle does not close its body below the first candle’s low and only leaves a wick, it will not count as a completed two-candle retracement. (15:33; reinforced at 31:55–32:22)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Strict inequality on candle close vs. prior directional wick extreme; wick-only penetration leaves the two-candle test unconfirmed while inside-bar is evaluated separately.',
    approvedWording:
      'In a rising market, the second bearish candle must close below the first bearish candle’s low for the two-candle retracement rule; a wick-only break leaves the two-candle test unconfirmed (evaluate the inside-bar rule independently).',
    approvedForCodebook: false,
    extremeCandleRef: 'Highest wick of preceding impulse before Candle[i+1]',
    confirmationCandleRef: 'Close of Candle[i+1] < Low[i]',
    relatedTopicCardId: 'L03-C03',
  },
  {
    id: 'L03-R04',
    lectureNumber: 3,
    timestamp: '17:07-17:38',
    title: 'Body Close Confirmation for 1-2-3 Swing Points',
    plainMeaning:
      'After marking swing high 1 on a qualifying retracement, wait for a candle body close above 1 before labeling the lowest intervening wick as point 2.',
    observableCondition:
      'In rising ICI, once Close[k] > High[swing_1], set Swing_2 = min(Low[swing_1..k]). Next qualifying retracement locks Swing_3 = max(High[...]).',
    invalidation:
      'A wick-only spike above Swing_1 without a body close does not lock Swing_2.',
    evidenceStatus: 'teacher-stated',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'Wait for a body close above the marked high point; only then mark the lowest intervening wick as corrective point 2. (17:07–17:38)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Swing_2 is only knowable in live/replay state at the confirmation close candle k, even though its price lies on an earlier candle.',
    approvedWording:
      'Wait for a candle body close above Swing 1 before confirming the lowest intervening wick as Swing 2; only a subsequent qualifying retracement confirms Swing 3.',
    approvedForCodebook: false,
    relatedTopicCardId: 'L03-C02',
  },
  {
    id: 'L03-R05',
    lectureNumber: 3,
    timestamp: '19:43-20:43 & 22:28-22:58',
    title: 'Inside Bar Mother Candle Boundaries & Cancellation',
    plainMeaning:
      'Evaluated independently of the two-candle rule: mark the first counter-candle as the Mother Candle with its directional wick and opposite boundary; closing through the directional wick qualifies retracement, while closing through the opposite boundary first cancels the candidate.',
    observableCondition:
      'Rising leg Mother Candle: Low = Mother.low, Opposite boundary = Mother.open vs. Mother.high (disputed — see OQ-01). Bearish close < Mother.low qualifies; close > Opposite boundary first cancels.',
    invalidation:
      'Closing beyond the disputed opposite boundary first cancels the Mother Candle candidate; require a fresh retracement trigger.',
    evidenceStatus: 'unresolved',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'Mark the first candle opening price and lower wick as Mother Candle boundaries; closing through the opposite boundary invalidates the candidate. (19:43–20:43, 22:28–22:58)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Open ambiguity (OQ-01): narrated references to Mother Candle “opening price” vs. “high wick” coincided on a flat-top example; requires user adjudication.',
    approvedWording: '',
    approvedForCodebook: false,
    relatedTopicCardId: 'L03-C04',
  },
  {
    id: 'L03-R06',
    lectureNumber: 3,
    timestamp: '25:16-26:34',
    title: 'Engulfing-Bar Single-Candle Retracement',
    plainMeaning:
      'A single counter-candle that closes its body beyond the preceding candle’s opposite extreme wick qualifies retracement immediately.',
    observableCondition:
      'Falling leg: bullish candle Close[i] > High[i-1]. Rising leg: bearish candle Close[i] < Low[i-1]. Mark extreme wick of completed impulse.',
    invalidation:
      'A large candle body that fails to close past the previous candle’s extreme wick does not trigger the engulfing rule.',
    evidenceStatus: 'teacher-stated',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'One counter-candle closing past the previous candle’s opposite extreme confirms retracement immediately without waiting for a second candle. (26:21–26:34)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Engulfing here specifically requires closing beyond the prior candle’s extreme (wick high/low), not merely engulfing the prior body.',
    approvedWording:
      'A single counter-candle closing past the preceding candle’s opposite extreme wick immediately confirms retracement start without waiting for a second candle.',
    approvedForCodebook: false,
    relatedTopicCardId: 'L03-C05',
  },
  {
    id: 'L03-R07',
    lectureNumber: 3,
    timestamp: '31:55-32:22',
    title: 'Worked Negative Example: Wick Excursion Leaves Two-Candle Unconfirmed',
    plainMeaning:
      'On the 31:55 chart replay, a bearish second candle wicked below the first candle’s low without closing below it; the two-candle retracement test is unconfirmed—evaluate the Inside Bar rule independently on the Mother Candle boundaries.',
    observableCondition:
      'Low[i+1] < Low[i] AND Close[i+1] >= Low[i] -> Two-candle retracement = UNCONFIRMED; evaluate Inside Bar independently on Mother Candle boundaries.',
    invalidation:
      'A subsequent candle body closing below Mother.low qualifies retracement; closing beyond the opposite Mother Candle boundary cancels.',
    evidenceStatus: 'teacher-stated',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'The answer is no—the second candle did not close below the low, it only left a wick; evaluate it under the Inside Bar Mother Candle boundaries. (32:08–32:22)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Canonical anti-hindsight test fixture proving wick penetration leaves the two-candle test unconfirmed.',
    approvedWording:
      'When Candle 2 wicks below Candle 1’s low without closing below it, the two-candle test is unconfirmed; evaluate Inside Bar independently on Mother Candle boundaries.',
    approvedForCodebook: false,
    relatedTopicCardId: 'L03-C03',
  },
  {
    id: 'L03-R08',
    lectureNumber: 3,
    timestamp: '28:45',
    title: 'Two-Timestamp Anti-Hindsight Rule (Extreme vs. Confirmation)',
    plainMeaning:
      'Separate the candle where a swing extreme price occurred from the later candle where that swing became objectively knowable; backtests and replays must only act at confirmation time.',
    observableCondition:
      'Store { extreme_candle_time, extreme_price, confirmation_candle_time } on every swing object; forbid visibility of swing label prior to confirmation_candle_time.',
    invalidation:
      'Exposing a swing 2 label at extreme_candle_time leaks future information.',
    evidenceStatus: 'our-interpretation',
    reviewState: 'draft',
    version: 1,
    teacherStatement:
      'The lowest price is located retrospectively; confirmation arrives later when price closes above the prior high. (28:45 / 17:07)',
    teacherStatementSource: 'translated-paraphrase',
    quotationVerified: false,
    aiInterpretation:
      'Implementation requirement derived from the 28:45 whiteboard explanation so automated replay never peeks ahead.',
    approvedWording:
      'Store extreme_candle_time and confirmation_candle_time separately; replay and automated logic may only reference a swing after confirmation_candle_time.',
    approvedForCodebook: false,
    extremeCandleRef: 'Candle holding the lowest/highest wick',
    confirmationCandleRef: 'First candle closing beyond Point 1 / qualifying retracement',
    relatedTopicCardId: 'L03-C06',
  },
];

const LECTURE_03_OPEN_QUESTIONS: OpenQuestion[] = [
  {
    id: 'OQ-01',
    lectureNumber: 3,
    timestamp: '19:43-22:58',
    title: 'Disputed Mother-Candle Cancellation Boundary: Open Price vs. High Wick',
    question:
      'When a bearish Mother Candle has a prominent upper wick above its opening price, does a bullish close above the Open cancel the Inside Bar candidate, or must it close above the High wick?',
    whyItMatters:
      'At 19:43 and 22:28 the translated speech references the Mother Candle’s opening price (“where the body started”) and upper wick interchangeably on a small-wick example. Automation needs an exact price field.',
    status: 'unresolved',
    resolutionWording: '',
    linkedRuleId: 'L03-R05',
    comparison: {
      left: {
        lectureNumber: 3,
        lectureTitle: 'Lecture 03 · 19:43 & 22:32',
        timestamp: '19:43 / 22:32',
        ruleOrNoteLabel: 'Whiteboard Mother Candle drawing (translated paraphrase)',
        excerpt:
          'Mark the opening price where the body started and the lower wick; if a bullish candle closes above that boundary, it invalidates.',
        interpretation:
          'Uses Mother.open in rising leg (Bearish Mother Candle) and Mother.open in falling leg (Bullish Mother Candle).',
      },
      right: {
        lectureNumber: 3,
        lectureTitle: 'Lecture 03 · 22:49',
        timestamp: '22:49',
        ruleOrNoteLabel: 'Spoken wrap-up phrase (translated paraphrase)',
        excerpt:
          'If the body closes above the high of this Mother Candle before closing below, the candidate is broken.',
        interpretation:
          'Uses Mother.high (full extreme wick) as the cancellation boundary.',
      },
    },
  },
  {
    id: 'OQ-02',
    lectureNumber: 3,
    timestamp: '36:19',
    title: 'Exact Equality at Boundary & Identical Highs/Lows',
    question:
      'If Close[i+1] equals Low[i] to the exact tick, or two swings share an identical wick extreme, does it count as broken/qualified or still unconfirmed/inside?',
    whyItMatters:
      'At 36:19 the working draft mentions “if any of them are equal” during chart marking, but strict `<` vs `<=` boundary inequality and identical-extreme tie-breaking are not settled.',
    status: 'unresolved',
    resolutionWording: '',
  },
  {
    id: 'OQ-03',
    lectureNumber: 3,
    timestamp: '48:45',
    title: 'Gaps, Competing Swing Scales & Lecture 02 Risk Separation',
    question:
      'How should price gaps across sessions and nested sub-swings be separated from Lecture 02’s candle anatomy and risk framework?',
    whyItMatters:
      'Lecture 03 defines structural High/Low mapping only; trade entry, stop loss, and risk/reward rules (Lecture 02) must remain separate until later lectures specify how they combine.',
    status: 'unresolved',
    resolutionWording: '',
    comparison: {
      left: {
        lectureNumber: 2,
        lectureTitle: 'Lecture 02 · Referenced in L03 Notes',
        timestamp: '28:11 (L02)',
        ruleOrNoteLabel: 'Course Connection · L02 Reference',
        excerpt:
          'Lecture 02 covers candle bodies/wicks and risk parameters (1–2% account risk per trade, 1:2 risk/reward).',
        interpretation:
          'Keep trade entry, initial stop, and sizing rules separate; do not infer trade entries directly from L03 swing markers.',
      },
      right: {
        lectureNumber: 3,
        lectureTitle: 'Lecture 03 · Market Pattern and Retracement Criteria',
        timestamp: '28:45 & 48:45',
        ruleOrNoteLabel: 'L03 Structure Mapping',
        excerpt:
          'This chapter defines structure labels only; trade entry, initial stop, and exits still require their own evidence in later lectures.',
        interpretation:
          'Treat L03 strictly as structural state labeling (HH/HL/LH/LL) until later lectures specify entry/stop integration.',
      },
    },
  },
];

const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    id: 'G-01',
    term: 'Impulse vs. Correction',
    shortTag: 'Phase',
    lectureNumber: 3,
    timestamp: '05:25',
    definition:
      'Impulse is a fast, sharp, unidirectional move driven by aggressive institutional position-taking. Correction (retracement) is a slower, two-sided move driven by gradual profit-taking.',
    distinctionNote:
      'Do not label a pullback as a finished correction until one of the three objective retracement rules triggers.',
  },
  {
    id: 'G-02',
    term: 'ICI (1-2-3 Sequence)',
    shortTag: 'Structure',
    lectureNumber: 3,
    timestamp: '08:21 / 10:25',
    definition:
      'Impulse–Correction–Impulse pattern. Point 1 is the first impulse extreme; a body close past 1 confirms the lowest/highest intervening wick as 2; the next qualifying retracement marks 3.',
    distinctionNote:
      'Refers to confirmed structural swings, NOT three consecutive single candlesticks.',
  },
  {
    id: 'G-03',
    term: 'Two-Candle Retracement',
    shortTag: 'Rule 1',
    lectureNumber: 3,
    timestamp: '15:25 / 15:33',
    definition:
      'In a rising leg, two consecutive bearish candles where the second bearish candle closes its body strictly below the first bearish candle’s low wick (reversed for falling legs).',
    distinctionNote:
      'A wick crossing below the first low without a body close leaves the two-candle test unconfirmed; evaluate Inside Bar independently.',
  },
  {
    id: 'G-04',
    term: 'Mother Candle & Inside Bar',
    shortTag: 'Rule 2',
    lectureNumber: 3,
    timestamp: '19:43 / 22:05',
    definition:
      'Evaluated independently: when subsequent candles remain inside the first counter-candle, that first counter-candle is the Mother Candle supplying the range boundaries.',
    distinctionNote:
      'Hold both Mother Candle boundaries until a body close resolves either the retracement side or the disputed opposite cancellation boundary.',
  },
  {
    id: 'G-05',
    term: 'Engulfing-Bar Principle',
    shortTag: 'Rule 3',
    lectureNumber: 3,
    timestamp: '25:16 / 27:05',
    definition:
      'A single counter-candle closing its body beyond the preceding impulse candle’s opposite extreme wick qualifies retracement immediately without needing a second counter-candle.',
    distinctionNote:
      'A large body alone is insufficient if the preceding candle’s wick extreme remains unclosed.',
  },
  {
    id: 'G-06',
    term: 'Extreme Time vs. Confirmation Time',
    shortTag: 'Anti-Hindsight',
    lectureNumber: 3,
    timestamp: '28:45',
    definition:
      'The candle on which the highest or lowest wick printed (extreme_candle_time) versus the later candle whose body close made that swing objectively knowable (confirmation_candle_time).',
    distinctionNote:
      'Essential for candle-by-candle replay and automation to eliminate look-ahead bias.',
  },
];

const LECTURE_03_DRAFT_SEED = [
  { timestamp: '00:29', text: 'It all starts from market structure.' },
  { timestamp: '01:30', text: 'Either the market is in the impulse phase or market correction / retracement.' },
  { timestamp: '04:56', text: 'One phase is the impulse phase… very fast, unidirectional move.' },
  { timestamp: '05:27', text: 'Correction is not unidirectional, it moves in both directions and takes double or more time.' },
  { timestamp: '08:21', text: 'We have an impulse, correction and impulse, and this is called ICI pattern.' },
  { timestamp: '10:25', text: 'As soon as the close above 1 happens, this previous 1-2-3 finishes and new 1, 2, 3 starts.' },
  { timestamp: '13:15', text: 'Now we have 3 different rules that we will use to identify the start of retracement.' },
  { timestamp: '15:25', text: 'We mark the highest wick before the two bearish candles as confirmed high.' },
  { timestamp: '15:33', text: 'If the next candle does not close its body below the first candle, it is just a wick — it will not be considered two proper candles.' },
  { timestamp: '17:07', text: 'Put a line on the high point and wait for a body close above this high before marking the lowest intervening wick as 2.' },
  { timestamp: '19:43', text: 'Mark the first candle opening price and lower wick — we call these boundaries of the Mother Candle.' },
  { timestamp: '22:28', text: 'If inside bar rotates and a buy candle closes above the upper boundary, this candidate invalidates.' },
  { timestamp: '25:16', text: 'Engulfing bar principle: one counter-candle closes through the previous candle extreme.' },
  { timestamp: '28:45', text: 'How will we know the next impulse is starting? Wait for the chart confirmation close.' },
  { timestamp: '31:55', text: 'Can you tell me if the retracement has started or not? Forget the previous one, look step by step.' },
  { timestamp: '32:08', text: 'The answer is no, why? The second candle is not closed below the first low — it is a wick, making it an Inside Bar.' },
  { timestamp: '35:25', text: 'On the chart replay: 2-candle retracement closed, mark the high and wait for closing.' },
  { timestamp: '48:45', text: 'Multi-leg assignment: mark structure HH/HL and LL/LH across timeframes left to right.' },
];

export function createInitialStudyDeskState(): StudyDeskState {
  const lectures: LectureRecord[] = Array.from({ length: 18 }, (_, i) => {
    const num = i + 1;
    const code = `L${String(num).padStart(2, '0')}`;

    if (num === 3) {
      return {
        lectureNumber: 3,
        code,
        title: 'Market Pattern and Retracement Criteria',
        titleVerified: true,
        subtitle: 'Detailed notes, MP4, PDF guide & working translation draft',
        status: 'imported',
        assets: {
          videoName: 'Lecture 03 - mobile.mp4',
          videoUrl: LECTURE_03_VIDEO_URL,
          pdfName: 'Lecture 03 - Illustrated quick guide.pdf',
          pdfUrl: LECTURE_03_PDF_URL,
          topicImages: [],
          detailedNotesName: 'Detailed study notes.txt',
          translationDraftName: 'Translation - working draft.txt',
          importedAt: '2026-11-27T06:00:00.000Z',
          sourceLabel: 'Bundled Lecture 03 Folder',
          recognition: {
            video: 'present',
            detailedNotes: 'present',
            translationDraft: 'present',
            topicImages: 'missing-optional',
            pdfGuide: 'present',
          },
        },
        detailedNotesRaw: LECTURE_03_NOTES_TEXT,
        translationDraftTitle:
          'Translated Paraphrase — Working Draft (Machine-translated Urdu / English)',
        translationLines: LECTURE_03_DRAFT_SEED,
        topicCards: LECTURE_03_TOPIC_CARDS,
        moments: (VERIFIED_LECTURE_METADATA[3]?.moments ?? []).map((m, idx) => ({
          id: `L03-M${String(idx + 1).padStart(2, '0')}`,
          timestamp: m.timestamp,
          label: m.label,
          summary: m.summary,
        })),
      };
    }

    // For unknown/unimported titles, show ONLY the lecture number and "Pending."
    return {
      lectureNumber: num,
      code,
      title: `Lecture ${String(num).padStart(2, '0')}`,
      titleVerified: false,
      subtitle: 'Pending',
      status: 'pending',
      assets: {
        topicImages: [],
        importedAt: '',
        sourceLabel: 'Not yet imported',
      },
      detailedNotesRaw: '',
      translationDraftTitle: 'Translated Paraphrase — Working Draft',
      translationLines: [],
      topicCards: [],
    };
  });

  return {
    lectures,
    rules: LECTURE_03_RULES,
    openQuestions: LECTURE_03_OPEN_QUESTIONS,
    glossary: GLOSSARY_TERMS,
    progress: {
      lastView: 'home',
      lastStudyMode: 'deep-study',
      lastLectureNumber: 3,
      lastCardId: 'L03-C03',
      lastRuleId: 'L03-R03',
      lastVideoSeconds: 933, // 15:33
      completedCardIds: ['L03-C01', 'L03-C02'],
      completedQuizIds: [],
      personalNotesByLecture: {
        3: 'Verify whether Candle 2 closing exactly on Bear 1 low counts as Inside Bar or break. Check 31:55 replay quiz before approving MC upper boundary.',
      },
    },
  };
}
