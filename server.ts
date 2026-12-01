import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || '';

const aiClient = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

interface AskCourseEvidenceInput {
  id: string;
  lectureNumber: number;
  lectureCode: string;
  lectureTitle: string;
  title: string;
  excerpt: string;
  sourceType: string;
  evidenceSourceKind?: string;
  sourceFileName?: string;
  partLabel?: string;
  ruleId?: string;
  ruleReviewState?: string;
  recordingName?: string;
  timestamp?: string;
  timestampVerified: boolean;
  figureName?: string;
  pdfName?: string;
}

interface AskCourseRequestBody {
  question: string;
  normalizedQuery?: {
    isWhyWaitQuestion?: boolean;
    isPoint2Question?: boolean;
    isChartQuestion?: boolean;
    wantsDeepWalkthrough?: boolean;
    mentionedTimeframes?: string[];
  };
  chartContext?: {
    activeLectureNumber?: number;
    activeLectureTitle?: string;
    activeCardId?: string;
    activeCardTitle?: string;
    activeRecordingName?: string;
    replayMasked?: boolean;
    visibleChartSummary?: string;
  };
  coverageSummary?: {
    importedCount?: number;
    lecturesSummary?: Array<{
      code: string;
      status: string;
      coverageLevel: string;
      hasVideo: boolean;
      hasNotes: boolean;
      hasTranslationDraft: boolean;
      hasStudyIndex: boolean;
      topicImageCount: number;
      hasPdfGuide: boolean;
      recordings?: Array<{ name: string }>;
    }>;
    coverageGaps?: string[];
    sourceAudit?: {
      suppliedTextSources?: Array<{
        lectureCode: string;
        fileName: string;
        kind: string;
        detail: string;
      }>;
      browserOnlyMedia?: Array<{
        lectureCode: string;
        fileName: string;
        kind: string;
        howToInspect: string;
      }>;
      missingSources?: Array<{
        lectureCode: string;
        label: string;
        whereToAttach: string;
      }>;
    };
  };
  evidenceItems: AskCourseEvidenceInput[];
}

const TUTOR_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    plainAnswer: {
      type: Type.STRING,
      description:
        'Plain-English teaching answer directly addressing the user question first, grounded strictly in the provided course excerpts and never claiming uninspected audio/video.',
    },
    chartBreakdown: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        mainIdeaTimeframe: { type: Type.STRING, nullable: true },
        entryTimeframe: { type: Type.STRING, nullable: true },
        firstPointToMark: { type: Type.STRING, nullable: true },
        visibleAtSelectedCandle: { type: Type.STRING, nullable: true },
        confirmationAndInvalidation: { type: Type.STRING, nullable: true },
        stopAndNextObjective: { type: Type.STRING, nullable: true },
        verificationSource: { type: Type.STRING, nullable: true },
      },
    },
    glossaryNotes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
        required: ['term', 'explanation'],
      },
    },
    epistemicNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    citedEvidenceIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['plainAnswer', 'glossaryNotes', 'epistemicNotes', 'citedEvidenceIds'],
};

const SYSTEM_INSTRUCTION = `You are a patient trading teacher inside the MS Trader Study Desk.
Follow these strict rules:
1. Answer the user's actual question in plain English FIRST. Understand trading shorthand and spelling errors (e.g., "breaker blok" -> breaker block, "sweeb" -> sweep, "1 2 3" -> ICI 1-2-3 sequence, "5 moves" -> five-wave structure, "fib" -> Fibonacci). Briefly explain any new teacher term.
2. Match answer depth to the question: short, focused answers for short questions; detailed candle-by-candle walkthroughs only when the user asks for step-by-step detail.
3. STRICT HONESTY ABOUT INSPECTED MATERIALS: Base your answer ONLY on the provided evidenceItems, coverageSummary (including sourceAudit), and visibleChartSummary. NEVER invent timestamps, rule IDs, quotes, or lecture contents for unimported lectures, and NEVER claim you read image pixels, PDF pages, or watched video/audio. When citing evidence, name the exact lectureCode, partLabel (when present), sourceFileName, and timestamp.
4. OMIT UNGROUNDED FIXTURE PRICES: NEVER quote synthetic or illustrative diagram placeholder numbers (such as 112.0 or 118.0) as real chart levels unless that exact price is supported by an active real lecture note, transcript line, or imported chart image.
5. SOURCE TYPE, GAPS & AUTHORITY: Clearly distinguish course seed notes ('course-seed'), imported transcript evidence ('imported-transcript' / unverified translation draft), detailed study notes ('imported-notes'), browser-only visual frames ('visual-frame'), reference collections ('reference-collection'), our interpretation, and backtest/research rule. Give EACH material claim its own separate citation ID in citedEvidenceIds rather than collapsing distinct lectures or claims. Whenever images or PDFs sit in coverageSummary.sourceAudit.browserOnlyMedia, tell the operator how/where to inspect them visually without claiming you read their pixels. Whenever the sources do not specify an exact parameter, explicitly identify that missing detail as a gap. Rules stay Draft/Unresolved unless the operator explicitly approves them—never treat a profitable backtest as operator approval.
6. HINDSIGHT SAFETY: When chartContext.replayMasked is true, discuss ONLY candles and structure visible up to the paused candle; never reveal masked future candles.
7. SPECIFIC PEDAGOGICAL CHECKS:
   - If the user asks "Why wait?", open directly with the exact missing event.
   - If the user asks "Where does point 2 start?", distinguish the extreme candle (lowest intervening wick) from the later confirming close candle.
   - Keep two-candle retracement, two-close market structure shift, and sweep + reclaim strictly distinct.
   - Tie worked examples to their timeframe and direction; if inferring an opposite-direction case, label it explicitly as inferred.
   - Populate chartBreakdown fields ONLY when relevant and grounded in the supplied context (omit/null irrelevant fields and omit stopAndNextObjective unless grounded in a supplied source).
8. CLEAN FINAL PROSE ONLY: Output only clean, polished final text in every JSON field—NEVER include internal chain-of-thought, draft revisions, or self-correction monologues. Keep each glossaryNotes[].term concise (2-5 words) and return only IDs present in evidenceItems in citedEvidenceIds.`;

function sanitizeString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(aiClient),
    });
  });

  app.post('/api/ask-course', async (req, res) => {
    const body = req.body as Partial<AskCourseRequestBody> | undefined;
    const question = sanitizeString(body?.question, 2000);
    if (!question) {
      res.status(400).json({
        ok: false,
        mode: 'unavailable',
        reason: 'Question text is required.',
      });
      return;
    }

    if (!aiClient) {
      res.json({
        ok: false,
        mode: 'unavailable',
        reason:
          'Server Gemini synthesis is not configured (GEMINI_API_KEY missing). Showing retrieved local course evidence directly.',
      });
      return;
    }

    const rawEvidence = Array.isArray(body?.evidenceItems)
      ? body.evidenceItems.slice(0, 12)
      : [];
    const safeEvidence = rawEvidence
      .filter((item): item is AskCourseEvidenceInput => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: sanitizeString(item.id, 120),
        lectureNumber: Number(item.lectureNumber) || 0,
        lectureCode: sanitizeString(item.lectureCode, 16),
        lectureTitle: sanitizeString(item.lectureTitle, 140),
        title: sanitizeString(item.title, 180),
        excerpt: sanitizeString(item.excerpt, 600),
        sourceType: sanitizeString(item.sourceType, 48),
        evidenceSourceKind: sanitizeString(item.evidenceSourceKind, 48) || undefined,
        sourceFileName: sanitizeString(item.sourceFileName, 160) || undefined,
        partLabel: sanitizeString(item.partLabel, 48) || undefined,
        ruleId: sanitizeString(item.ruleId, 48) || undefined,
        ruleReviewState: sanitizeString(item.ruleReviewState, 32) || undefined,
        recordingName: sanitizeString(item.recordingName, 160) || undefined,
        timestamp: item.timestampVerified ? sanitizeString(item.timestamp, 32) : '',
        timestampVerified: Boolean(item.timestampVerified),
        figureName: sanitizeString(item.figureName, 160) || undefined,
        pdfName: sanitizeString(item.pdfName, 160) || undefined,
      }))
      .filter((e) => e.id && e.excerpt);

    const promptPayload = {
      question,
      intent: body?.normalizedQuery ?? {},
      chartContext: {
        activeLectureNumber: body?.chartContext?.activeLectureNumber,
        activeLectureTitle: sanitizeString(body?.chartContext?.activeLectureTitle, 140),
        activeCardId: sanitizeString(body?.chartContext?.activeCardId, 64),
        activeCardTitle: sanitizeString(body?.chartContext?.activeCardTitle, 160),
        activeRecordingName: sanitizeString(body?.chartContext?.activeRecordingName, 160),
        replayMasked: Boolean(body?.chartContext?.replayMasked),
        visibleChartSummary: sanitizeString(body?.chartContext?.visibleChartSummary, 800),
      },
      coverageSummary: body?.coverageSummary ?? {},
      evidenceItems: safeEvidence,
    };

    try {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const response = await Promise.race([
        aiClient.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: JSON.stringify(promptPayload),
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: TUTOR_RESPONSE_SCHEMA,
          },
        }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('Gemini tutor request timed out after 10s')),
            10000,
          );
        }),
      ]).finally(() => {
        if (timeoutId) clearTimeout(timeoutId);
      });

      const rawText = response.text?.trim() ?? '';
      if (!rawText) {
        res.json({
          ok: false,
          mode: 'unavailable',
          reason:
            'Gemini returned an empty response. Showing retrieved local course evidence directly.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        plainAnswer?: string;
        chartBreakdown?: Record<string, string | null> | null;
        glossaryNotes?: Array<{ term: string; explanation: string }>;
        epistemicNotes?: string[];
        citedEvidenceIds?: string[];
      };

      const validIds = new Set(safeEvidence.map((e) => e.id));
      const citedEvidenceIds = Array.isArray(parsed.citedEvidenceIds)
        ? parsed.citedEvidenceIds.filter((id) => validIds.has(id))
        : [];

      const cleanedBreakdown: Record<string, string> = {};
      if (parsed.chartBreakdown && typeof parsed.chartBreakdown === 'object') {
        for (const [k, v] of Object.entries(parsed.chartBreakdown)) {
          if (typeof v === 'string' && v.trim()) {
            cleanedBreakdown[k] = v.trim();
          }
        }
      }

      res.json({
        ok: true,
        mode: 'gemini',
        answer: {
          plainAnswer: sanitizeString(parsed.plainAnswer, 4000),
          chartBreakdown:
            Object.keys(cleanedBreakdown).length > 0 ? cleanedBreakdown : undefined,
          glossaryNotes: Array.isArray(parsed.glossaryNotes)
            ? parsed.glossaryNotes
                .filter((g) => g && typeof g.term === 'string' && typeof g.explanation === 'string')
                .slice(0, 6)
            : [],
          epistemicNotes: Array.isArray(parsed.epistemicNotes)
            ? parsed.epistemicNotes.filter((n) => typeof n === 'string' && n.trim()).slice(0, 6)
            : [],
          citedEvidenceIds,
        },
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Upstream synthesis error';
      let friendlyMsg = rawMsg;
      try {
        const parsedErr = JSON.parse(rawMsg) as { error?: { message?: string; code?: number } };
        if (parsedErr?.error?.message) {
          friendlyMsg = parsedErr.error.message;
        }
      } catch {
        // Keep rawMsg if not JSON
      }
      res.json({
        ok: false,
        mode: 'unavailable',
        reason: `Gemini tutor synthesis temporarily unavailable (${friendlyMsg}). Showing retrieved local course evidence directly.`,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MS Trader Study Desk server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Study Desk server:', err);
  process.exit(1);
});
