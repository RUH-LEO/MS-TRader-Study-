import type {
  GlossaryTerm,
  LectureRecord,
  OpenQuestion,
  ReferenceCollectionRecord,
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
  15: {
    lectureNumber: 15,
    title: 'Fibonacci retracements, corrections and extensions',
    topics: [
      {
        timestamp: '13:49',
        title: 'Deep Retracement on MSS (0.50–0.618)',
        summary:
          'When retracing a Market Structure Shift (MSS), watch the deeper 0.50–0.618 Fibonacci zone using the impulse leg anchor.',
        keywords: ['mss', 'deep retracement', '0.5', '0.618'],
      },
      {
        timestamp: '17:33',
        title: 'Shallow Continuation Retracement on BOS (0.236–0.382)',
        summary:
          'For trend continuation Break of Structure (BOS), corrections typically remain shallower at 0.236–0.382.',
        keywords: ['bos', 'shallow', 'continuation', '0.236', '0.382'],
      },
      {
        timestamp: '27:40',
        endTimestamp: '28:05',
        title: 'Three-Click ABC Trend-Based Extension',
        summary:
          'Three-click Trend-Based Fib Extension across A → B → C (27:30–28:05) showing 1, 1.41, 1.618, and 2 ratio levels. Keep distinct from the Two-Click Beyond-Point-3 Projection.',
        keywords: ['three-click', 'trend-based', 'abc', 'extension', '27:40', '1.41', '1.618'],
      },
      {
        timestamp: '33:01',
        endTimestamp: '34:38',
        title: 'Two-Click Beyond-Point-3 Projection',
        summary:
          'Two-click Fib retracement projection measured beyond Point 3 (33:01–34:38) referencing 1.38 / 1.418 and 1.618 levels. Keep distinct from the Three-Click ABC Extension; exact TP1/TP2 assignment remains open in L15-Q01.',
        keywords: ['two-click', 'projection', 'point 3', '33:01', '34:38', '1.38', '1.418', 'fib photo 07'],
      },
    ],
    moments: [
      { timestamp: '13:18', label: 'MSS Deep Retracement' },
      { timestamp: '17:33', label: 'BOS Shallow Retracement' },
      { timestamp: '27:40', label: 'Three-Click ABC Extension' },
      { timestamp: '33:01', label: 'Two-Click Beyond-Point-3 Projection' },
    ],
  },
  18: {
    lectureNumber: 18,
    title: 'Fundamental Analysis, Macro Economics & Final Review',
    topics: [],
  },
};

export const SBT_CROSS_CHECK_AUDIT_TEXT = `SBT A-Z & INFOGRAPHIC SHEETS — CROSS-CHECK AUDIT (STUDY RECORD)
Verified in this workspace against:
- Audio clips: L03 (19:30–22:59), L10 (02:28–03:16, 07:31–08:28, 22:10–22:43), L13 (35:40–37:19)
- Seeded Study Notes: L03 & L15 metadata (src/data/courseSeed.ts)
- Unverified by workspace audio (audio/transcripts absent here): L01–L02, L03 (25:16–27:05), L04–L09, L11–L12, L14–L18

1. SBT A-Z / PART 04–15 (ZEELA DESK COURSE STUDY GUIDE — CLEANEST SET)
- Part 04 (Chart markings): 1–2–3 matches L03 (10:25, 17:07, 28:45). A–B–C–D–E schematic uses "reclaims the prior high" for A (Part 09 phrases this more accurately as "sweeps a prior high and closes back below").
- Part 05 (Fibonacci map): Shallow 0.236–0.382 (BOS) and Deep 0.500–0.618 (MSS) match L15 metadata (13:49, 17:33). Projection 1.414 / 1.618 / 2.000 omits L15 33:01–34:38's 1.38/1.418 two-click projection and L15-Q01 distinction; L15 audio not in workspace.
- Part 06 (Timeframe map): H4 -> M5 CHoCH, M5 close insufficient for H4 shift, 1 H4 close skip, and 2 H4 closes MSS/buying-zone examples match verified L10 audio (02:28–03:16, 07:31–08:28, 22:10–22:43). Daily area -> H1 CHoCH is from external notes (not in the 3 L10 audio clips here).
- Part 07 (Three retracement confirmations): Accurate. Correctly flags Engulfing audio pending (25:16–27:05), wick-only rejection (15:33), equality pending (OQ-02), and ZeeLa Open vs. lecture High-wick cancellation conflict (OQ-01, 19:43–22:58).
- Part 08 (Structure in replay): Clean; matches L03-R04 & L03-R08 (P1/P3 extreme vs. RT done confirmation candle).
- Part 09 (A–B–C–D–E replay): Clean schematics for Bearish sweep, Bullish mirror, and Failed shift (general notes outside M8/L10 remain unverified by workspace audio).
- Part 10 (Areas and chart overlays): Course-note reference (oversized-candle exception, FVG outer wicks, breaker/QML, five-wave C->1 / D->2); audio absent in workspace.
- Part 11 (Entry models M1–M3): Honestly flags M1 touch vs. confirmed entry open; M1–M3 audio absent in workspace.
- Part 12 (Entry models M4–M5 and M6 watch): Honestly flags exact fill/stop/order timing open; M4–M6 audio absent in workspace.
- Part 13 (Entry models M7 and M8): M8 Clean Level 1 (no FVG/OB/supply-demand/breaker, 1-candle wick sweep or 2-candle close-out + close-in, next open, SL just beyond sweep, TP1 = external-range liquidity with exact ERL open) matches verified L13 audio (35:40–37:19). M7 Level 2 audio absent in workspace.
- Part 14 (Risk, exits and no-trade cases): Accurately keeps M8 SL/ERL separate and flags other model stops & P3 half-close / break-even as pending workspace audio verification.
- Part 15 (Full trade walkthroughs): Clean Long M2 & Short M8 paths; M8 matches L13 audio, M2 pending workspace audio.

2. ISSUES FOUND IN THE 5 GRAPHIC CARDS (FIX BEFORE TREATING AS FINAL)
- Full SBT trading model (download_b3bbdba4.png):
  1) AREA 1 / Broken P1 blue band sits below P1's actual swing high wick, so the first green break candle closes below P1's high wick.
  2) "BOS close above P1" text overlaps the green candle before P3.
  3) AREA 2 / P2 origin green band starts under RT done (two candles before P2 forms).
  4) P1's RT done red candle closes nearly flush with P1's lower wick instead of clearly below it.
- SBT PART 2 | THE DECISION MAP (exec-0613f200):
  1) Box "3 WAIT FOR THE RETURN" body is completely blank, and the downward arrow branches from Box 2 instead of Box 3.
  2) P3 half-close + break-even is stated without a pending-audio caveat.
- SBT PART 3 | RULES & CONFIRMATIONS (exec-32b15561):
  1) Chart axes show nonsense percentage ticks (10%–90% on X-axis, 27% above 36% on Y-axis).
  2) P1's "RT done" red candle closes above P1's lower wick (only the 2nd red candle breaks below), and P3 has no qualifying retracement or "RT done" label despite the caption rule.
  3) Bottom 3 summary boxes (Retracement Checks, M8 Level 1 Sweep, Evidence Status) are accurate and honest.
- SBT PART 4 | CHART MARKINGS (exec-81a2a7cf):
  1) Left chart: Area 1 band floats above the P1 horizontal line; "RT done" after P3 points to the 4th red candle instead of the first confirming candle (candle 2).
  2) Right chart: "D • Bearish shift" points to the swing bottom 2–3 candles AFTER the big red candle that actually closed below B.
- SBT PART 5 | FIBONACCI MAP (exec-72163e23):
  1) Panels 1 & 2 invert the Fib labels on bullish pullbacks (0.382 plotted above 0.236; 0.618 plotted above 0.500 — the shallower ratio 0.236 / 0.500 must be higher).
  2) Panel 3 draws the 1.414 extension line below P1 (mathematically impossible for >1.000 of P1->P2 from P2) and omits the L15-Q01 3-click vs. 2-click distinction.`;

export const DEFAULT_REFERENCE_COLLECTIONS: ReferenceCollectionRecord[] = [
  {
    id: 'plan-z',
    title: 'Plan Z References',
    description:
      'Reference screenshots and visual question cards (e.g. 49 screenshots & 4 question cards), stored separately from Lectures 01–18.',
    importedAt: '',
    sourceLabel: 'Not yet imported',
    files: [],
    fileAudit: [],
  },
  {
    id: 'shared-course',
    title: 'Shared Course References',
    description:
      'Shared teacher-frame sheets, SBT handouts, and cross-lecture question sheets stored separately from Lectures 01–18.',
    importedAt: '2026-12-06T11:25:00.000Z',
    sourceLabel: 'Saved SBT A-Z Sheets & Cross-Check Audit',
    files: [
      {
        name: 'SBT A-Z Cross-Check Audit.txt',
        relativePath: 'Shared Course References/SBT A-Z Cross-Check Audit.txt',
        kind: 'text',
        textContent: SBT_CROSS_CHECK_AUDIT_TEXT,
        reopenStatus: 'text-saved',
      },
      {
        name: 'SBT Full Trading Model (download_b3bbdba4).png',
        relativePath: 'Shared Course References/SBT Full Trading Model (download_b3bbdba4).png',
        kind: 'image',
        url: '/assets/aistudio/download_b3bbdba4.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT Part 02 - The Decision Map (exec).png',
        relativePath: 'Shared Course References/SBT Part 02 - The Decision Map (exec).png',
        kind: 'image',
        url: '/assets/aistudio/exec-0613f200-694c-485c-9c2e-f6e4e5958af8_46570729.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT Part 03 - Rules & Confirmations (exec).png',
        relativePath: 'Shared Course References/SBT Part 03 - Rules & Confirmations (exec).png',
        kind: 'image',
        url: '/assets/aistudio/exec-32b15561-548d-456d-ba34-a6a387880423_308102c5.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT Part 04 - Chart Markings (exec).png',
        relativePath: 'Shared Course References/SBT Part 04 - Chart Markings (exec).png',
        kind: 'image',
        url: '/assets/aistudio/exec-81a2a7cf-5e66-4370-a32f-c3067b237505_acd0816d.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT Part 05 - Fibonacci Map (exec).png',
        relativePath: 'Shared Course References/SBT Part 05 - Fibonacci Map (exec).png',
        kind: 'image',
        url: '/assets/aistudio/exec-72163e23-1387-45ed-b375-21511a242c23_15b0ef60.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 04 - Chart Markings.png',
        relativePath: 'Shared Course References/SBT A-Z Part 04 - Chart Markings.png',
        kind: 'image',
        url: '/assets/aistudio/Part_04_61505614.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 05 - Fibonacci Map.png',
        relativePath: 'Shared Course References/SBT A-Z Part 05 - Fibonacci Map.png',
        kind: 'image',
        url: '/assets/aistudio/Part_05_e9ed90fb.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 06 - Timeframe Map.png',
        relativePath: 'Shared Course References/SBT A-Z Part 06 - Timeframe Map.png',
        kind: 'image',
        url: '/assets/aistudio/Part_06_aee87143.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 07 - Three Retracement Confirmations.png',
        relativePath: 'Shared Course References/SBT A-Z Part 07 - Three Retracement Confirmations.png',
        kind: 'image',
        url: '/assets/aistudio/Part_07_3a799bd4.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 08 - Structure in Replay.png',
        relativePath: 'Shared Course References/SBT A-Z Part 08 - Structure in Replay.png',
        kind: 'image',
        url: '/assets/aistudio/Part_08_3f3aa3c1.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 09 - A-B-C-D-E Replay.png',
        relativePath: 'Shared Course References/SBT A-Z Part 09 - A-B-C-D-E Replay.png',
        kind: 'image',
        url: '/assets/aistudio/Part_09_b310fe9c.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 10 - Areas and Chart Overlays.png',
        relativePath: 'Shared Course References/SBT A-Z Part 10 - Areas and Chart Overlays.png',
        kind: 'image',
        url: '/assets/aistudio/Part_10_d5a58385.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 11 - Entry Models M1-M3.png',
        relativePath: 'Shared Course References/SBT A-Z Part 11 - Entry Models M1-M3.png',
        kind: 'image',
        url: '/assets/aistudio/Part_11_a12767b4.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 12 - Entry Models M4-M5 and M6 Watch.png',
        relativePath: 'Shared Course References/SBT A-Z Part 12 - Entry Models M4-M5 and M6 Watch.png',
        kind: 'image',
        url: '/assets/aistudio/Part_12_9dc7d212.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 13 - Entry Models M7 and M8.png',
        relativePath: 'Shared Course References/SBT A-Z Part 13 - Entry Models M7 and M8.png',
        kind: 'image',
        url: '/assets/aistudio/Part_13_8686bfb7.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 14 - Risk, Exits and No-Trade Cases.png',
        relativePath: 'Shared Course References/SBT A-Z Part 14 - Risk, Exits and No-Trade Cases.png',
        kind: 'image',
        url: '/assets/aistudio/Part_14_2459b2c1.png',
        reopenStatus: 'verified',
      },
      {
        name: 'SBT A-Z Part 15 - Full Trade Walkthroughs.png',
        relativePath: 'Shared Course References/SBT A-Z Part 15 - Full Trade Walkthroughs.png',
        kind: 'image',
        url: '/assets/aistudio/Part_15_d10dd2f2.png',
        reopenStatus: 'verified',
      },
    ],
    fileAudit: [],
  },
];

export const LECTURE_15_FIB_OPEN_QUESTION: OpenQuestion = {
  id: 'L15-Q01',
  lectureNumber: 15,
  timestamp: '27:40 / 33:01–34:38',
  title: 'L15 Fib Tool Anchors, Ratios & Plan Z C→D / D→E Answer Still Needed',
  question:
    'For Fib Photo 07 and Plan Z, which specific ratios (1.38 / 1.418 vs 1.618) and exact anchor clicks govern the Three-Click ABC Extension (27:40) vs Two-Click Beyond-Point-3 Projection (33:01–34:38), and what does the teacher require for the Plan Z C→D short and D→E bounce?',
  whyItMatters:
    'L15 27:40 demonstrates the Three-Click ABC Trend-Based Extension while 33:01–34:38 demonstrates the Two-Click Beyond-Point-3 Projection, but explicit TP1/TP2 priority and Plan Z C→D short / D→E bounce rules still need the teacher’s answer.',
  status: 'unresolved',
  resolutionWording: '',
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
      'In a rising market, the second bearish candle must close its body strictly below the first bearish candle’s low for the two-candle retracement rule. A wick-only break that closes back above leaves the two-candle test unconfirmed; exact equality stays open in OQ-02.',
    replayCheckPrompt:
      'Step Candle 2 one stage at a time: while Candle 2 is still forming below Bear 1’s low, the result stays hidden. Only when Candle 2 closes can you tell a qualifying close from a wick-only rejection.',
    visibleNow:
      'Rising impulse followed by Bear 1 establishing the comparison line at Bear 1’s low, with Candle 2 testing below it.',
    waitingFor:
      'Candle 2 to CLOSE strictly below Bear 1’s low; exact equality (Close === Bear 1 Low) stays unresolved in OQ-02.',
    invalidation:
      'If Candle 2 wicks below Bear 1’s low and closes back above it, the two-candle test is unconfirmed; evaluate the inside-bar rule independently on the Mother Candle boundaries.',
    linkedRuleId: 'L03-R03',
    diagram: {
      id: 'diag-l03-c03',
      title: 'Wick-Only Break vs. Bear 1 Low (31:55 Decision Pause)',
      subtitle: '15:33 rule check & 31:55 chart replay test (illustrative study schematic)',
      timeframeLabel: 'Illustrative Study Schematic · 15:33 / 31:55',
      candles: [
        { id: 'c1', open: 104, high: 110.5, low: 103.5, close: 109.8 },
        { id: 'c2', open: 109.8, high: 116, low: 109.2, close: 115.2 },
        { id: 'c3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
        { id: 'c4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
        { id: 'c5', label: 'Bear 2 (Wick)', open: 113.2, high: 114.2, low: 110.6, close: 112.5 },
      ],
      levels: [
        { id: 'ref-low', price: 112.0, label: 'Comparison Line: Bear 1 Low (112.0)', style: 'dashed', tone: 'amber' },
        { id: 'mc-open', price: 118.4, label: 'MC Open (118.4)', style: 'solid', tone: 'neutral', hideInQuiz: true },
      ],
      annotations: [
        { candleId: 'c4', text: 'Bear 1 sets Low 112.0', position: 'above' },
        { candleId: 'c5', text: 'Wick 110.6 < 112.0, Close 112.5 > 112.0', position: 'below', hideInQuiz: true },
      ],
      quizPromptQuestion: 'Has the two-candle retracement started at Bear 2?',
    },
    comparisonExamples: {
      title: 'L03-R03 Side-by-Side Comparison · Qualifying Close vs. Wick-Only Rejection',
      ruleId: 'L03-R03',
      openQuestionId: 'OQ-02',
      openQuestionNote:
        'OQ-02 (36:19): Exact equality where Close[2] === Bear 1 Low (112.0) to the tick remains unresolved — only a strict close below (< 112.0) qualifies here.',
      steps: [
        {
          stepNumber: 1,
          label: 'Step 1: Bear 1 Closes',
          summary:
            'Bear 1 closes (O 118.4 · L 112.0 · C 113.2) and draws the exact comparison line at Bear 1 Low = 112.0. Candle 2 has not printed yet — outcome hidden.',
          decisionCandleClosed: false,
        },
        {
          stepNumber: 2,
          label: 'Step 2: Candle 2 Forming (Below 112.0)',
          summary:
            'While Candle 2 is still forming, price trades below 112.0 (Low 110.6). Both setups look identical intrabar — keep the result hidden until Candle 2 closes.',
          decisionCandleClosed: false,
        },
        {
          stepNumber: 3,
          label: 'Step 3: Candle 2 Closes — Reveal Result',
          summary:
            'Candle 2 closes: Left closes strictly below 112.0 (110.4 < 112.0, qualifies); Right wicks to 110.6 and closes back above at 112.5 (two-candle test unconfirmed).',
          decisionCandleClosed: true,
        },
      ],
      panels: [
        {
          id: 'l03-r03-qualifying',
          label: 'Example A · Qualifying Second Bearish Close',
          timestamp: '15:25',
          outcome: 'qualifies',
          outcomeLabel: 'Qualifies · Two-Candle Retracement Confirmed',
          outcomeDetail:
            'Bear 2 closed its body strictly below Bear 1 Low (110.4 < 112.0). Mark the impulse High (119.5) and wait for structure confirmation.',
          comparisonLevelLabel: 'Bear 1 Low = 112.0',
          sourceBasis:
            'Detailed Study Notes & Translation Draft (15:25): Two bearish candles after a rise where the second closes strictly below the first bearish candle’s low.',
          stepSnapshots: [
            {
              stepNumber: 1,
              pendingHint: 'Bear 1 closed with Low = 112.0. Waiting for Candle 2.',
              candles: [
                { id: 'a1', open: 104.0, high: 110.5, low: 103.5, close: 109.8 },
                { id: 'a2', open: 109.8, high: 116.0, low: 109.2, close: 115.2 },
                { id: 'a3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
                { id: 'a4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
              ],
              levels: [
                { id: 'a-lvl-1', price: 112.0, label: 'Bear 1 Low (112.0)', style: 'dashed', tone: 'amber' },
              ],
              annotations: [
                { candleId: 'a4', text: 'Bear 1 Low = 112.0', position: 'above' },
              ],
            },
            {
              stepNumber: 2,
              pendingHint: 'Candle 2 forming below 112.0 — result hidden until close.',
              candles: [
                { id: 'a1', open: 104.0, high: 110.5, low: 103.5, close: 109.8 },
                { id: 'a2', open: 109.8, high: 116.0, low: 109.2, close: 115.2 },
                { id: 'a3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
                { id: 'a4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
                { id: 'a5', label: 'Bear 2 (Forming)', open: 113.2, high: 113.8, low: 110.6, close: 111.5, isForming: true },
              ],
              levels: [
                { id: 'a-lvl-1', price: 112.0, label: 'Bear 1 Low (112.0)', style: 'dashed', tone: 'amber' },
              ],
              annotations: [
                { candleId: 'a5', text: 'Forming < 112.0', position: 'below' },
              ],
            },
            {
              stepNumber: 3,
              pendingHint: 'Candle 2 closed at 110.4 (< 112.0).',
              candles: [
                { id: 'a1', open: 104.0, high: 110.5, low: 103.5, close: 109.8 },
                { id: 'a2', open: 109.8, high: 116.0, low: 109.2, close: 115.2 },
                { id: 'a3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
                { id: 'a4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
                { id: 'a5', label: 'Bear 2 (Close)', open: 113.2, high: 113.8, low: 109.8, close: 110.4 },
              ],
              levels: [
                { id: 'a-lvl-1', price: 112.0, label: 'Bear 1 Low (112.0)', style: 'dashed', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'a5', text: 'Close 110.4 < 112.0', position: 'below' },
              ],
            },
          ],
        },
        {
          id: 'l03-r03-wick-only',
          label: 'Example B · Wick-Only Break Closing Back Above',
          timestamp: '15:33 / 31:55',
          outcome: 'unconfirmed',
          outcomeLabel: 'Unconfirmed · Wick-Only Break (Closes Back Above)',
          outcomeDetail:
            'Bear 2 wicked to 110.6 (< 112.0) but closed back above Bear 1 Low at 112.5 (> 112.0). Two-candle test stays unconfirmed; track Inside Bar on Mother Candle boundaries instead.',
          comparisonLevelLabel: 'Bear 1 Low = 112.0',
          sourceBasis:
            'Translation Draft & Quiz (15:33 & 31:55–32:22): Wick-only penetration rejected; Candle 2 closing above Bear 1 Low does not confirm the two-candle test.',
          stepSnapshots: [
            {
              stepNumber: 1,
              pendingHint: 'Bear 1 closed with Low = 112.0. Waiting for Candle 2.',
              candles: [
                { id: 'b1', open: 104.0, high: 110.5, low: 103.5, close: 109.8 },
                { id: 'b2', open: 109.8, high: 116.0, low: 109.2, close: 115.2 },
                { id: 'b3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
                { id: 'b4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
              ],
              levels: [
                { id: 'b-lvl-1', price: 112.0, label: 'Bear 1 Low (112.0)', style: 'dashed', tone: 'amber' },
              ],
              annotations: [
                { candleId: 'b4', text: 'Bear 1 Low = 112.0', position: 'above' },
              ],
            },
            {
              stepNumber: 2,
              pendingHint: 'Candle 2 forming below 112.0 — result hidden until close.',
              candles: [
                { id: 'b1', open: 104.0, high: 110.5, low: 103.5, close: 109.8 },
                { id: 'b2', open: 109.8, high: 116.0, low: 109.2, close: 115.2 },
                { id: 'b3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
                { id: 'b4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
                { id: 'b5', label: 'Bear 2 (Forming)', open: 113.2, high: 114.2, low: 110.6, close: 111.5, isForming: true },
              ],
              levels: [
                { id: 'b-lvl-1', price: 112.0, label: 'Bear 1 Low (112.0)', style: 'dashed', tone: 'amber' },
              ],
              annotations: [
                { candleId: 'b5', text: 'Forming < 112.0', position: 'below' },
              ],
            },
            {
              stepNumber: 3,
              pendingHint: 'Candle 2 closed at 112.5 (> 112.0).',
              candles: [
                { id: 'b1', open: 104.0, high: 110.5, low: 103.5, close: 109.8 },
                { id: 'b2', open: 109.8, high: 116.0, low: 109.2, close: 115.2 },
                { id: 'b3', label: 'High', open: 115.2, high: 119.5, low: 114.6, close: 118.4, isReference: true },
                { id: 'b4', label: 'Bear 1', open: 118.4, high: 118.8, low: 112.0, close: 113.2, isReference: true },
                { id: 'b5', label: 'Bear 2 (Wick)', open: 113.2, high: 114.2, low: 110.6, close: 112.5 },
              ],
              levels: [
                { id: 'b-lvl-1', price: 112.0, label: 'Bear 1 Low (112.0)', style: 'dashed', tone: 'amber' },
              ],
              annotations: [
                { candleId: 'b5', text: 'Wick 110.6, Close 112.5 > 112.0', position: 'below' },
              ],
            },
          ],
        },
      ],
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
      'Follow the candidate from 19:43, then compare the cancellation at 22:28–22:58. Preserve both boundaries until a candle closes beyond one side.',
    visibleNow:
      'Bearish Mother Candle with its directional low wick and opposite upper boundary (open vs. high wick), containing inner candles.',
    waitingFor:
      'Either a bearish close below the Mother Candle low wick to confirm retracement or a bullish close above the opposite boundary to cancel.',
    invalidation:
      'A body close above the Mother Candle’s opposite boundary (22:28–22:58) cancels the candidate; note the open question between Open vs. High wick (OQ-01).',
    linkedRuleId: 'L03-R05',
    diagram: {
      id: 'diag-l03-c04',
      title: 'Mother Candle Boundaries & Cancellation',
      subtitle: '19:43–20:43 qualification vs. 22:28–22:58 opposite close cancellation (illustrative study schematic)',
      timeframeLabel: 'Mother Range · 19:43 / 22:28',
      candles: [
        { id: 'c1', open: 111, high: 118.5, low: 110.5, close: 118.0 },
        { id: 'c2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
        { id: 'c3', label: 'IB 1', open: 113.5, high: 116.5, low: 112.4, close: 115.2 },
        { id: 'c4', label: 'IB 2', open: 115.2, high: 117.4, low: 113.0, close: 116.8 },
        { id: 'c5', label: 'Cancel >Opp', open: 116.8, high: 120.2, low: 116.4, close: 119.6, isFutureInQuiz: true },
      ],
      levels: [
        { id: 'm-open', price: 118.0, label: 'MC Open (118.0 · OQ-01)', style: 'dashed', tone: 'amber' },
        { id: 'm-high', price: 119.2, label: 'MC High Wick (119.2 · OQ-01)', style: 'dashed', tone: 'neutral' },
        { id: 'm-low', price: 112.0, label: 'MC Low Wick (112.0)', style: 'solid', tone: 'teal' },
      ],
      annotations: [
        { candleId: 'c2', text: 'Mother Candle', position: 'above' },
        { candleId: 'c5', text: 'Opposite close cancels', position: 'above', hideInQuiz: true },
      ],
    },
    comparisonExamples: {
      title: 'L03-R05 Inside-Bar Mother Range · Mother-Low Qualification vs. Opposite Cancellation',
      ruleId: 'L03-R05',
      openQuestionId: 'OQ-01',
      openQuestionNote:
        'OQ-01 (19:43 / 22:28): Disputed opposite cancellation boundary (MC Open 118.0 vs. MC High Wick 119.2 when a prominent upper wick exists) remains unresolved; Example B closes above both (119.6).',
      steps: [
        {
          stepNumber: 1,
          label: 'Step 1: Mother Candle Closed (19:43)',
          summary:
            'Bearish Mother Candle closes (O 118.0 · H 119.2 · L 112.0 · C 113.5), locking MC Low Wick (112.0) below and opposite boundary (Open 118.0 / High 119.2) above.',
          decisionCandleClosed: false,
        },
        {
          stepNumber: 2,
          label: 'Step 2: Inside Bars & Probing Candle Forming',
          summary:
            'Inner candles stay inside the Mother Candle range; a resolving candle is currently forming at a boundary — outcome stays hidden until it closes.',
          decisionCandleClosed: false,
        },
        {
          stepNumber: 3,
          label: 'Step 3: Resolution Candle Closes — Reveal Result',
          summary:
            'Left closes below MC Low Wick (111.0 < 112.0, qualifies retracement); Right closes above the opposite boundary (119.6 > 119.2, cancels the Mother candidate).',
          decisionCandleClosed: true,
        },
      ],
      panels: [
        {
          id: 'l03-r05-qualifies',
          label: 'Example A · Bearish Close Below Mother Low',
          timestamp: '19:43–20:43',
          outcome: 'qualifies',
          outcomeLabel: 'Qualifies · Inside-Bar Retracement Confirmed',
          outcomeDetail:
            'After inside bars held inside the Mother range, a bearish candle closed strictly below MC Low Wick (111.0 < 112.0), qualifying retracement.',
          comparisonLevelLabel: 'MC Low Wick = 112.0',
          sourceBasis:
            'Detailed Study Notes & Translation Draft (19:43–20:43 / 22:05): Inside bars accumulate inside the Mother Candle range; a bearish close below Mother Low qualifies retracement.',
          stepSnapshots: [
            {
              stepNumber: 1,
              pendingHint: 'Mother Candle boundaries set (Low 112.0, Open 118.0, High 119.2).',
              candles: [
                { id: 'ma1', open: 111.0, high: 118.5, low: 110.5, close: 118.0 },
                { id: 'ma2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
              ],
              levels: [
                { id: 'ma-open', price: 118.0, label: 'MC Open (118.0)', style: 'dashed', tone: 'amber' },
                { id: 'ma-low', price: 112.0, label: 'MC Low Wick (112.0)', style: 'solid', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'ma2', text: 'Mother sets 112.0–118.0', position: 'above' },
              ],
            },
            {
              stepNumber: 2,
              pendingHint: 'Inside bars holding; resolving candle forming near 112.0.',
              candles: [
                { id: 'ma1', open: 111.0, high: 118.5, low: 110.5, close: 118.0 },
                { id: 'ma2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
                { id: 'ma3', label: 'IB 1', open: 113.5, high: 116.5, low: 112.4, close: 115.2 },
                { id: 'ma4', label: 'IB 2', open: 115.2, high: 116.8, low: 112.6, close: 113.4 },
                { id: 'ma5', label: 'Forming', open: 113.4, high: 114.0, low: 110.8, close: 111.6, isForming: true },
              ],
              levels: [
                { id: 'ma-open', price: 118.0, label: 'MC Open (118.0)', style: 'dashed', tone: 'amber' },
                { id: 'ma-low', price: 112.0, label: 'MC Low Wick (112.0)', style: 'solid', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'ma5', text: 'Forming < 112.0', position: 'below' },
              ],
            },
            {
              stepNumber: 3,
              pendingHint: 'Bearish candle closed at 111.0 (< 112.0).',
              candles: [
                { id: 'ma1', open: 111.0, high: 118.5, low: 110.5, close: 118.0 },
                { id: 'ma2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
                { id: 'ma3', label: 'IB 1', open: 113.5, high: 116.5, low: 112.4, close: 115.2 },
                { id: 'ma4', label: 'IB 2', open: 115.2, high: 116.8, low: 112.6, close: 113.4 },
                { id: 'ma5', label: 'Break < MC Low', open: 113.4, high: 114.0, low: 110.4, close: 111.0 },
              ],
              levels: [
                { id: 'ma-open', price: 118.0, label: 'MC Open (118.0)', style: 'dashed', tone: 'neutral' },
                { id: 'ma-low', price: 112.0, label: 'MC Low Wick (112.0)', style: 'solid', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'ma5', text: 'Close 111.0 < 112.0', position: 'below' },
              ],
            },
          ],
        },
        {
          id: 'l03-r05-cancelled',
          label: 'Example B · Opposite Boundary Cancellation',
          timestamp: '22:28–22:58',
          outcome: 'cancelled',
          outcomeLabel: 'Cancelled · Opposite Close Invalidates Candidate',
          outcomeDetail:
            'Before breaking MC Low (112.0), a bullish candle closed above the opposite Mother boundary (119.6 > 118.0 Open / 119.2 High). This inside-bar candidate is cancelled.',
          comparisonLevelLabel: 'Opposite Boundary: 118.0 Open / 119.2 High',
          sourceBasis:
            'Detailed Study Notes & Translation Draft (22:28–22:58): If inside-bar action rotates upward and closes through the opposite boundary first, the candidate cancels.',
          stepSnapshots: [
            {
              stepNumber: 1,
              pendingHint: 'Mother Candle boundaries set (Low 112.0, Open 118.0, High 119.2).',
              candles: [
                { id: 'mb1', open: 111.0, high: 118.5, low: 110.5, close: 118.0 },
                { id: 'mb2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
              ],
              levels: [
                { id: 'mb-high', price: 119.2, label: 'MC High Wick (119.2)', style: 'dashed', tone: 'neutral' },
                { id: 'mb-open', price: 118.0, label: 'MC Open (118.0)', style: 'dashed', tone: 'amber' },
                { id: 'mb-low', price: 112.0, label: 'MC Low Wick (112.0)', style: 'solid', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'mb2', text: 'Mother sets range', position: 'above' },
              ],
            },
            {
              stepNumber: 2,
              pendingHint: 'Inside bars rotated up; bullish candle forming near opposite boundary.',
              candles: [
                { id: 'mb1', open: 111.0, high: 118.5, low: 110.5, close: 118.0 },
                { id: 'mb2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
                { id: 'mb3', label: 'IB 1', open: 113.5, high: 116.5, low: 112.4, close: 115.2 },
                { id: 'mb4', label: 'IB 2', open: 115.2, high: 117.4, low: 113.0, close: 116.8 },
                { id: 'mb5', label: 'Forming', open: 116.8, high: 120.2, low: 116.4, close: 119.4, isForming: true },
              ],
              levels: [
                { id: 'mb-high', price: 119.2, label: 'MC High Wick (119.2)', style: 'dashed', tone: 'neutral' },
                { id: 'mb-open', price: 118.0, label: 'MC Open (118.0)', style: 'dashed', tone: 'amber' },
                { id: 'mb-low', price: 112.0, label: 'MC Low Wick (112.0)', style: 'solid', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'mb5', text: 'Forming > Opp', position: 'above' },
              ],
            },
            {
              stepNumber: 3,
              pendingHint: 'Bullish candle closed at 119.6 (> MC Open & High).',
              candles: [
                { id: 'mb1', open: 111.0, high: 118.5, low: 110.5, close: 118.0 },
                { id: 'mb2', label: 'Mother', open: 118.0, high: 119.2, low: 112.0, close: 113.5, isReference: true },
                { id: 'mb3', label: 'IB 1', open: 113.5, high: 116.5, low: 112.4, close: 115.2 },
                { id: 'mb4', label: 'IB 2', open: 115.2, high: 117.4, low: 113.0, close: 116.8 },
                { id: 'mb5', label: 'Cancel > Opp', open: 116.8, high: 120.2, low: 116.4, close: 119.6 },
              ],
              levels: [
                { id: 'mb-high', price: 119.2, label: 'MC High Wick (119.2)', style: 'dashed', tone: 'amber' },
                { id: 'mb-open', price: 118.0, label: 'MC Open (118.0)', style: 'dashed', tone: 'amber' },
                { id: 'mb-low', price: 112.0, label: 'MC Low Wick (112.0)', style: 'solid', tone: 'neutral' },
              ],
              annotations: [
                { candleId: 'mb5', text: 'Close 119.6 > Opp', position: 'above' },
              ],
            },
          ],
        },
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
      'A single counter-candle whose body closes beyond the preceding impulse candle’s opposite extreme wick qualifies retracement immediately without waiting for a second counter-candle; engulfing the body while leaving the prior extreme wick unclosed fails.',
    replayCheckPrompt:
      'Pause at 26:21–26:34. Compare the counter-candle close against the prior candle’s extreme wick. A larger body alone can leave the previous wick intact.',
    visibleNow:
      'Strong bearish impulse candle whose upper extreme wick marks the threshold line.',
    waitingFor:
      'The single bullish counter-candle body to CLOSE strictly past the prior candle’s upper extreme wick.',
    invalidation:
      'Having a larger body that engulfs the prior body yet closes below the preceding candle’s extreme wick (26:21–26:34) fails the engulfing condition.',
    linkedRuleId: 'L03-R06',
    diagram: {
      id: 'diag-l03-c05',
      title: 'Single-Candle Engulfing Qualification',
      subtitle: '25:16–26:34 · Body must close beyond prior extreme wick (illustrative study schematic)',
      timeframeLabel: 'Engulfing Rule · 25:16 / 26:21',
      candles: [
        { id: 'c1', open: 118, high: 119, low: 113, close: 114 },
        { id: 'c2', label: 'Bear Imp', open: 114, high: 115.0, low: 108.5, close: 109.5, isReference: true },
        { id: 'c3', label: 'Bull Engulf', open: 109.2, high: 116.4, low: 108.8, close: 115.8 },
      ],
      levels: [
        { id: 'prev-high', price: 115.0, label: 'Comparison Line: Prior High Wick (115.0)', style: 'dashed', tone: 'teal' },
        { id: 'imp-low', price: 108.5, label: 'Marked Swing Low (108.5)', style: 'solid', tone: 'neutral', hideInQuiz: true },
      ],
      annotations: [
        { candleId: 'c2', text: 'Lowest wick 108.5', position: 'below', hideInQuiz: true },
        { candleId: 'c3', text: 'Closes > 115.0 wick', position: 'above' },
      ],
    },
    comparisonExamples: {
      title: 'L03-R06 Engulfing-Bar Principle · Extreme-Wick Close vs. Larger-Body Failure',
      ruleId: 'L03-R06',
      openQuestionNote:
        'Detailed Notes (26:21–26:34): Always test the counter-candle close against the preceding candle’s extreme wick (High[i-1] or Low[i-1]), not just its body.',
      steps: [
        {
          stepNumber: 1,
          label: 'Step 1: Prior Impulse Candle Closed',
          summary:
            'Bear Imp closes (O 114.0 · C 109.5 · L 108.5), setting the exact comparison line at its upper extreme wick (115.0 on Left; prominent 116.5 wick on Right).',
          decisionCandleClosed: false,
        },
        {
          stepNumber: 2,
          label: 'Step 2: Bullish Counter-Candle Forming',
          summary:
            'A strong bullish counter-candle pushes higher, but it has not closed yet — keep the engulfing result hidden until close.',
          decisionCandleClosed: false,
        },
        {
          stepNumber: 3,
          label: 'Step 3: Counter-Candle Closes — Reveal Result',
          summary:
            'Left closes above Prior High Wick (115.8 > 115.0, qualifies immediately); Right has a bigger body (109.2→115.0) yet leaves the 116.5 wick intact (fails).',
          decisionCandleClosed: true,
        },
      ],
      panels: [
        {
          id: 'l03-r06-qualifies',
          label: 'Example A · Close Past Prior Extreme Wick',
          timestamp: '25:16 / 27:05',
          outcome: 'qualifies',
          outcomeLabel: 'Qualifies · Single-Candle Engulfing Confirmed',
          outcomeDetail:
            'Bull Engulf closed at 115.8 strictly above Prior High Wick (115.0). Mark lowest wick (108.5) and accept retracement without waiting for a second green candle.',
          comparisonLevelLabel: 'Prior High Wick = 115.0',
          sourceBasis:
            'Detailed Study Notes & Translation Draft (25:16 / 27:05): One bullish counter-candle closes through the preceding bearish candle’s high wick.',
          stepSnapshots: [
            {
              stepNumber: 1,
              pendingHint: 'Bear Imp closed with upper extreme wick = 115.0.',
              candles: [
                { id: 'ea1', open: 118.0, high: 119.0, low: 113.0, close: 114.0 },
                { id: 'ea2', label: 'Bear Imp', open: 114.0, high: 115.0, low: 108.5, close: 109.5, isReference: true },
              ],
              levels: [
                { id: 'ea-lvl', price: 115.0, label: 'Prior High Wick (115.0)', style: 'dashed', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'ea2', text: 'High wick = 115.0', position: 'above' },
              ],
            },
            {
              stepNumber: 2,
              pendingHint: 'Bullish counter-candle forming — awaiting close vs. 115.0.',
              candles: [
                { id: 'ea1', open: 118.0, high: 119.0, low: 113.0, close: 114.0 },
                { id: 'ea2', label: 'Bear Imp', open: 114.0, high: 115.0, low: 108.5, close: 109.5, isReference: true },
                { id: 'ea3', label: 'Forming', open: 109.2, high: 116.0, low: 108.8, close: 114.6, isForming: true },
              ],
              levels: [
                { id: 'ea-lvl', price: 115.0, label: 'Prior High Wick (115.0)', style: 'dashed', tone: 'teal' },
              ],
              annotations: [
                { candleId: 'ea3', text: 'Forming', position: 'above' },
              ],
            },
            {
              stepNumber: 3,
              pendingHint: 'Bull Engulf closed at 115.8 (> 115.0).',
              candles: [
                { id: 'ea1', open: 118.0, high: 119.0, low: 113.0, close: 114.0 },
                { id: 'ea2', label: 'Bear Imp', open: 114.0, high: 115.0, low: 108.5, close: 109.5, isReference: true },
                { id: 'ea3', label: 'Bull Engulf', open: 109.2, high: 116.4, low: 108.8, close: 115.8 },
              ],
              levels: [
                { id: 'ea-lvl', price: 115.0, label: 'Prior High Wick (115.0)', style: 'dashed', tone: 'teal' },
                { id: 'ea-low', price: 108.5, label: 'Swing Low (108.5)', style: 'solid', tone: 'neutral' },
              ],
              annotations: [
                { candleId: 'ea3', text: 'Close 115.8 > 115.0', position: 'above' },
              ],
            },
          ],
        },
        {
          id: 'l03-r06-fails',
          label: 'Example B · Larger Body Fails to Close Past Prior Wick',
          timestamp: '26:21–26:34',
          outcome: 'fails',
          outcomeLabel: 'Fails · Larger Body Leaves Prior Wick Unclosed',
          outcomeDetail:
            'Large Bull has a bigger body (109.2→115.0) than Bear Imp (114.0→109.5), but its close (115.0) stops below Bear Imp’s upper extreme wick (116.5). Not a qualifying engulfing retracement.',
          comparisonLevelLabel: 'Prior High Wick = 116.5',
          sourceBasis:
            'Detailed Study Notes (26:21–26:34): Pause and compare the counter-candle close against the prior extreme wick; a larger body alone leaves the previous wick intact.',
          stepSnapshots: [
            {
              stepNumber: 1,
              pendingHint: 'Bear Imp closed with prominent upper extreme wick = 116.5.',
              candles: [
                { id: 'eb1', open: 118.0, high: 119.0, low: 113.0, close: 114.0 },
                { id: 'eb2', label: 'Bear Imp', open: 114.0, high: 116.5, low: 108.5, close: 109.5, isReference: true },
              ],
              levels: [
                { id: 'eb-lvl', price: 116.5, label: 'Prior High Wick (116.5)', style: 'dashed', tone: 'amber' },
              ],
              annotations: [
                { candleId: 'eb2', text: 'Upper wick = 116.5', position: 'above' },
              ],
            },
            {
              stepNumber: 2,
              pendingHint: 'Large bullish candle forming — awaiting close vs. 116.5.',
              candles: [
                { id: 'eb1', open: 118.0, high: 119.0, low: 113.0, close: 114.0 },
                { id: 'eb2', label: 'Bear Imp', open: 114.0, high: 116.5, low: 108.5, close: 109.5, isReference: true },
                { id: 'eb3', label: 'Forming', open: 109.2, high: 116.0, low: 108.9, close: 114.6, isForming: true },
              ],
              levels: [
                { id: 'eb-lvl', price: 116.5, label: 'Prior High Wick (116.5)', style: 'dashed', tone: 'amber' },
              ],
              annotations: [
                { candleId: 'eb3', text: 'Forming', position: 'above' },
              ],
            },
            {
              stepNumber: 3,
              pendingHint: 'Large Bull closed at 115.0 (< 116.5 upper wick).',
              candles: [
                { id: 'eb1', open: 118.0, high: 119.0, low: 113.0, close: 114.0 },
                { id: 'eb2', label: 'Bear Imp', open: 114.0, high: 116.5, low: 108.5, close: 109.5, isReference: true },
                { id: 'eb3', label: 'Large Bull', open: 109.2, high: 116.0, low: 108.9, close: 115.0 },
              ],
              levels: [
                { id: 'eb-lvl', price: 116.5, label: 'Prior High Wick (116.5)', style: 'dashed', tone: 'amber' },
                { id: 'eb-body', price: 114.0, label: 'Prior Body Top (114.0)', style: 'solid', tone: 'neutral' },
              ],
              annotations: [
                { candleId: 'eb3', text: 'Close 115.0 < 116.5 wick', position: 'above' },
              ],
            },
          ],
        },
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
    referenceCollections: DEFAULT_REFERENCE_COLLECTIONS.map((col) => ({
      ...col,
      files: col.files.map((f) => ({ ...f })),
      fileAudit: [...col.fileAudit],
    })),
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
