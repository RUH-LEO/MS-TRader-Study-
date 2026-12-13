import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  EyeOff,
  FileText,
  FolderCheck,
  Image as ImageIcon,
  Layers,
  MessageSquarePlus,
  Play,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  CourseCoverageReport,
  LectureRecord,
  StudyDeskState,
  TopicCard,
  TutorCitation,
  TutorQuestionSuggestion,
  TutorTurn,
} from '../types/study';
import {
  buildAskCourseSourceAudit,
  evidenceLayerLabel,
  formatCitationTimestampLabel,
  inspectCourseCoverage,
  retrieveCourseEvidence,
  sourceTypeLabel,
} from '../utils/courseTutorLogic';

interface AskCourseViewProps {
  state: StudyDeskState;
  activeLecture: LectureRecord;
  activeCard: TopicCard | undefined;
  activeRecordingName?: string;
  replayMasked: boolean;
  isSubmitting: boolean;
  focusedTurnId?: string | null;
  onAskQuestion: (question: string) => Promise<void>;
  onOpenVideoCitation: (citation: TutorCitation, turnId?: string) => void;
  onOpenFigureCitation: (citation: TutorCitation, turnId?: string) => void;
  onSaveOpenQuestion: (turnId: string, suggestion: TutorQuestionSuggestion) => void;
  onBackToChart: () => void;
  onOpenImport: () => void;
}

const STARTER_PROMPTS = [
  'Why wait here instead of entering right away?',
  'Where does point 2 start in a 1 2 3 sequence?',
  'Explain the difference between two-candle retracement, two-close MSS, and sweep + reclaim.',
  'M1 sweeb inside rising H1 toward H4 bearish supply — what does it actually prove?',
  'Price is between a bullish breaker blok below and a bearish breaker blok above. Which wins?',
  'How do fib 0 and 1 anchors work for continuation BOS vs shift, and what about 5 moves scale?',
];

export function AskCourseView({
  state,
  activeLecture,
  activeCard,
  activeRecordingName,
  replayMasked,
  isSubmitting,
  focusedTurnId,
  onAskQuestion,
  onOpenVideoCitation,
  onOpenFigureCitation,
  onSaveOpenQuestion,
  onBackToChart,
  onOpenImport,
}: AskCourseViewProps) {
  const [questionInput, setQuestionInput] = useState('');
  const [coverageExpanded, setCoverageExpanded] = useState(false);
  const [sourceAuditExpanded, setSourceAuditExpanded] = useState(true);

  useEffect(() => {
    if (!focusedTurnId) return;
    const el = document.getElementById(`tutor-turn-${focusedTurnId}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusedTurnId]);

  const coverage: CourseCoverageReport = inspectCourseCoverage(state);
  const turns: TutorTurn[] = state.tutorHistory ?? [];

  const liveSourceAudit = useMemo(() => {
    const ctx = {
      activeLectureNumber: activeLecture.lectureNumber,
      activeCardId: activeCard?.id,
      activeRecordingName,
      replayMasked,
    };
    const previewRetrieval = questionInput.trim().length > 0
      ? retrieveCourseEvidence(state, questionInput, ctx)
      : undefined;
    return buildAskCourseSourceAudit(state, previewRetrieval, ctx);
  }, [
    state,
    questionInput,
    activeLecture.lectureNumber,
    activeCard?.id,
    activeRecordingName,
    replayMasked,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = questionInput.trim();
    if (!trimmed || isSubmitting) return;
    setQuestionInput('');
    await onAskQuestion(trimmed);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header & Active Chart Context */}
      <section className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-semibold text-teal tabular-nums">
                Ask the Course
              </span>
              <span aria-hidden="true">·</span>
              <span>Grounded in imported local course files (L01–L18)</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {coverage.importedCount} / 18 lectures loaded
              </span>
            </div>

            <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-ink">
              Patient Course Tutor &amp; Cross-Lecture Lookup
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
              Ask trading questions in your own words (including shorthand like <span className="font-mono text-xs text-ink">breaker blok</span>, <span className="font-mono text-xs text-ink">sweeb</span>, <span className="font-mono text-xs text-ink">1 2 3</span>, <span className="font-mono text-xs text-ink">5 moves</span>, or <span className="font-mono text-xs text-ink">fib</span>). Every answer separates teacher examples, translated paraphrases, interpretations, and backtest research—and never auto-approves codebook rules.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBackToChart}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-ivory px-3 py-2 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-teal" />
              <span>Back to {activeLecture.code}</span>
            </button>
          </div>
        </div>

        {/* Active Context Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded border border-ivory-line bg-ivory px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-ink">
            <span className="font-semibold text-ink-muted">Current context:</span>
            <span className="font-mono font-semibold text-teal tabular-nums">
              {activeLecture.code}
            </span>
            <span className="font-medium">
              {activeCard ? activeCard.title : activeLecture.title}
            </span>
            {activeRecordingName && (
              <>
                <span aria-hidden="true" className="text-ink-muted">·</span>
                <span className="font-mono text-[11px] text-ink-muted">
                  {activeRecordingName}
                </span>
              </>
            )}
            {replayMasked && (
              <>
                <span aria-hidden="true" className="text-ink-muted">·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-amber">
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Replay spoiler-mask active (pre-reveal candles only)</span>
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setCoverageExpanded((v) => !v)}
            aria-expanded={coverageExpanded}
            className="inline-flex items-center gap-1.5 text-left font-semibold text-teal hover:underline sm:whitespace-nowrap"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>
              Course coverage ({coverage.importedCount}/18 lectures ·{' '}
              {coverage.lecturesWithTranscripts} transcripts ·{' '}
              {coverage.lecturesWithNotes} notes)
            </span>
            {coverageExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Expandable 18-Lecture Coverage Ledger */}
        {coverageExpanded && (
          <div className="mt-4 rounded-lg border border-ivory-line bg-ivory/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line pb-2.5">
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-ink">
                  Readable Materials Across Lectures 01–18
                </h2>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Video: {coverage.lecturesWithVideo}/18 · Notes: {coverage.lecturesWithNotes}/18 · Transcripts: {coverage.lecturesWithTranscripts}/18 · index.json: {coverage.lecturesWithIndex}/18 · JPGs: {coverage.lecturesWithImages}/18 · PDFs: {coverage.lecturesWithPdf}/18
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenImport}
                className="rounded border border-ivory-line bg-surface px-2.5 py-1 text-xs font-semibold text-teal hover:bg-ivory-muted"
              >
                Import missing lecture folder
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {coverage.lectures.map((item) => (
                <div
                  key={item.lectureNumber}
                  className="rounded border border-ivory-line bg-surface px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {item.code}
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        item.coverageLevel === 'full'
                          ? 'text-teal'
                          : item.coverageLevel === 'partial'
                            ? 'text-amber'
                            : 'text-ink-muted'
                      }`}
                    >
                      {item.coverageLevel === 'full'
                        ? 'Full evidence'
                        : item.coverageLevel === 'partial'
                          ? 'Partial evidence'
                          : 'Not imported'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-medium text-ink">
                    {item.title}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-muted tabular-nums">
                    {item.recordings.length > 0
                      ? `${item.recordings.length} MP4${item.recordings.length > 1 ? 's' : ''} (${item.recordings.map((r) => r.name).join(', ')})`
                      : 'No MP4'}{' '}
                    · {item.topicCardCount} cards · {item.topicImageCount} JPGs
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                    {item.hasNotes ? 'Notes ✓' : 'Notes —'} ·{' '}
                    {item.hasTranslationDraft
                      ? `Transcript (${item.translationLineCount} lines)`
                      : 'Transcript —'}{' '}
                    · {item.hasStudyIndex ? 'index.json ✓' : 'index.json —'} ·{' '}
                    {item.hasPdfGuide ? 'PDF ✓' : 'PDF —'}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pre-Answer Source Access Check */}
        <div
          aria-label="Source Access Check Before Answering"
          className="mt-4 rounded-lg border border-teal/35 bg-teal-soft/20 p-3.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-teal">
              <FolderCheck className="h-4 w-4" />
              <span>Source Access Check (Before Answering)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {liveSourceAudit.suppliedTextSources.length} text source(s) supplied ·{' '}
                {liveSourceAudit.browserOnlyMedia.length} browser-only media ·{' '}
                {liveSourceAudit.missingSources.length} missing
              </span>
              <button
                type="button"
                onClick={() => setSourceAuditExpanded((v) => !v)}
                className="font-semibold text-teal hover:underline"
              >
                {sourceAuditExpanded ? 'Hide details' : 'Show details'}
              </button>
            </div>
          </div>

          {sourceAuditExpanded && (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded border border-ivory-line bg-surface p-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-teal">
                  Supplied to Answer ({liveSourceAudit.suppliedTextSources.length})
                </p>
                {liveSourceAudit.suppliedTextSources.length > 0 ? (
                  <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-[11px]">
                    {liveSourceAudit.suppliedTextSources.map((s, idx) => (
                      <li key={`${s.lectureCode}-${s.fileName}-${idx}`} className="text-ink">
                        <span className="font-mono font-semibold text-teal">
                          {s.lectureCode}
                        </span>{' '}
                        · <span className="font-mono">{s.fileName}</span>{' '}
                        <span className="text-ink-muted">({s.detail})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-ink-muted">
                    No transcript or notes text loaded yet.
                  </p>
                )}
              </div>

              <div className="rounded border border-ivory-line bg-surface p-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-ink">
                  Browser-Only Media ({liveSourceAudit.browserOnlyMedia.length})
                </p>
                {liveSourceAudit.browserOnlyMedia.length > 0 ? (
                  <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-[11px]">
                    {liveSourceAudit.browserOnlyMedia.map((m, idx) => (
                      <li key={`${m.lectureCode}-${m.fileName}-${idx}`} className="text-ink">
                        <span className="font-mono font-semibold">{m.lectureCode}</span> ·{' '}
                        <span className="font-mono">{m.fileName}</span>{' '}
                        <span className="text-ink-muted">— {m.howToInspect}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-ink-muted">
                    No images, PDFs, or videos stored locally yet.
                  </p>
                )}
              </div>

              <div className="rounded border border-ivory-line bg-surface p-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-amber">
                  Missing / Attach Hint ({liveSourceAudit.missingSources.length})
                </p>
                {liveSourceAudit.missingSources.length > 0 ? (
                  <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-[11px]">
                    {liveSourceAudit.missingSources.map((m, idx) => (
                      <li key={`${m.lectureCode}-${m.label}-${idx}`} className="text-ink">
                        <span className="font-mono font-semibold text-amber">
                          {m.lectureCode}
                        </span>{' '}
                        · {m.label}{' '}
                        <span className="text-ink-muted">({m.whereToAttach})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-ink-muted">
                    All requested lecture text slots are present. Mention another lecture (e.g. L15 or Plan Z) to check its files.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Question Form */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <label
            htmlFor="ask-course-input"
            className="block text-xs font-semibold text-ink"
          >
            Ask your question about this chart or any concept across Lectures 01–18
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <textarea
              id="ask-course-input"
              rows={2}
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder="Ask in your own words (e.g., 'Why wait here?', 'Where does point 2 start?', 'M1 sweeb inside H1 toward H4 supply...')"
              className="min-w-0 flex-1 rounded border border-ivory-line bg-ivory px-3 py-2 text-sm text-ink placeholder:text-ink-muted/75 focus:border-teal focus:bg-surface focus:outline-none"
            />
            <button
              type="submit"
              disabled={!questionInput.trim() || isSubmitting}
              className="inline-flex items-center justify-center gap-2 rounded bg-teal px-5 py-2.5 text-sm font-semibold text-accent-fg whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 disabled:opacity-45 sm:self-end"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{isSubmitting ? 'Searching course...' : 'Ask the Course'}</span>
            </button>
          </div>
        </form>

        {/* Quick Starter Questions */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
            Try asking:
          </span>
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => setQuestionInput(prompt)}
              className="rounded border border-ivory-line bg-ivory px-2.5 py-1 text-left text-[11px] font-medium text-ink transition-colors hover:border-teal hover:bg-teal-soft/35"
            >
              {prompt}
            </button>
          ))}
        </div>
      </section>

      {/* Conversation History (Newest First for instant visibility without burying below scroll) */}
      {turns.length === 0 ? (
        <section className="rounded-lg border border-ivory-line bg-surface p-8 text-center">
          <Sparkles className="mx-auto h-6 w-6 text-teal" aria-hidden="true" />
          <h2 className="mt-2 font-display text-lg font-semibold text-ink">
            No questions asked yet
          </h2>
          <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-ink-muted">
            Ask about the active chart in {activeLecture.code} or query rules across your imported lectures. Click any timestamped video or figure citation in the answer to inspect the exact frame, then return right back here.
          </p>
        </section>
      ) : (
        <div className="space-y-4">
          {[...turns].reverse().map((turn) => (
            <article
              key={turn.id}
              id={`tutor-turn-${turn.id}`}
              aria-label={`Answer to ${turn.question}`}
              className={`rounded-lg border bg-surface p-5 sm:p-6 ${
                focusedTurnId === turn.id ? 'border-teal ring-1 ring-teal/30' : 'border-ivory-line'
              }`}
            >
              {/* Turn Question Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line pb-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span className="font-mono font-semibold text-teal tabular-nums">
                    L{String(turn.contextLectureNumber).padStart(2, '0')} context
                  </span>
                  {turn.contextRecordingName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px]">
                        {turn.contextRecordingName}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>
                    {turn.mode === 'gemini'
                      ? 'Course Tutor Synthesis (Verified Citations)'
                      : 'Direct Course Evidence Lookup'}
                  </span>
                  {turn.replayMasked && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-amber">
                        Spoiler-masked replay
                      </span>
                    </>
                  )}
                </div>
                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {new Date(turn.askedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>

              <h2 className="mt-3 font-display text-lg font-semibold text-ink">
                {turn.question}
              </h2>

              {turn.serviceNote && (
                <div className="mt-2.5 flex items-start gap-2 rounded border border-amber/35 bg-amber-soft/50 px-3 py-2 text-xs text-ink">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" />
                  <span>{turn.serviceNote}</span>
                </div>
              )}

              {turn.sourceAudit && (
                <div className="mt-2.5 rounded border border-ivory-line bg-ivory/75 px-3 py-2 text-[11px] text-ink-muted">
                  <span className="font-semibold text-ink">Sources checked: </span>
                  <span className="font-mono text-teal">
                    {turn.sourceAudit.suppliedTextSources.length} supplied text
                  </span>
                  {' · '}
                  <span>
                    {turn.sourceAudit.browserOnlyMedia.length} browser-only media (not pixel-read)
                  </span>
                  {turn.sourceAudit.missingSources.length > 0 && (
                    <>
                      {' · '}
                      <span className="font-semibold text-amber">
                        {turn.sourceAudit.missingSources.length} missing (
                        {turn.sourceAudit.missingSources
                          .map((m) => `${m.lectureCode} ${m.label}`)
                          .join(', ')}
                        )
                      </span>
                    </>
                  )}
                </div>
              )}

              {/* Plain-English Direct Answer */}
              <div className="mt-3 text-sm leading-relaxed text-ink">
                {turn.plainAnswer}
              </div>

              {/* Relevant Chart Breakdown Fields (only populated when relevant) */}
              {turn.chartBreakdown && (
                <dl className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-ivory-line bg-ivory p-4 text-xs md:grid-cols-2">
                  {turn.chartBreakdown.mainIdeaTimeframe && (
                    <div>
                      <dt className="font-semibold text-ink-muted">
                        Main-idea timeframe
                      </dt>
                      <dd className="mt-0.5 font-medium text-ink">
                        {turn.chartBreakdown.mainIdeaTimeframe}
                      </dd>
                    </div>
                  )}
                  {turn.chartBreakdown.entryTimeframe && (
                    <div>
                      <dt className="font-semibold text-ink-muted">
                        Entry timeframe
                      </dt>
                      <dd className="mt-0.5 font-medium text-ink">
                        {turn.chartBreakdown.entryTimeframe}
                      </dd>
                    </div>
                  )}
                  {turn.chartBreakdown.firstPointToMark && (
                    <div className="md:col-span-2">
                      <dt className="font-semibold text-ink-muted">
                        First swing, zone, or candle to mark &amp; why
                      </dt>
                      <dd className="mt-0.5 leading-relaxed text-ink">
                        {turn.chartBreakdown.firstPointToMark}
                      </dd>
                    </div>
                  )}
                  {turn.chartBreakdown.visibleAtSelectedCandle && (
                    <div className="md:col-span-2">
                      <dt className="font-semibold text-ink-muted">
                        What was visible at the selected candle
                      </dt>
                      <dd className="mt-0.5 leading-relaxed text-ink">
                        {turn.chartBreakdown.visibleAtSelectedCandle}
                      </dd>
                    </div>
                  )}
                  {turn.chartBreakdown.confirmationAndInvalidation && (
                    <div className="md:col-span-2">
                      <dt className="font-semibold text-teal">
                        Confirming close &amp; invalidation
                      </dt>
                      <dd className="mt-0.5 leading-relaxed text-ink">
                        {turn.chartBreakdown.confirmationAndInvalidation}
                      </dd>
                    </div>
                  )}
                  {turn.chartBreakdown.stopAndNextObjective && (
                    <div className="md:col-span-2">
                      <dt className="font-semibold text-ink-muted">
                        Stop &amp; next structural objective (source-grounded)
                      </dt>
                      <dd className="mt-0.5 leading-relaxed text-ink">
                        {turn.chartBreakdown.stopAndNextObjective}
                      </dd>
                    </div>
                  )}
                  {turn.chartBreakdown.verificationSource && (
                    <div className="md:col-span-2">
                      <dt className="font-semibold text-ink-muted">
                        Where verified
                      </dt>
                      <dd className="mt-0.5 font-mono text-[11px] text-teal tabular-nums">
                        {turn.chartBreakdown.verificationSource}
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              {/* Glossary Terms Explained Simply */}
              {turn.glossaryNotes.length > 0 && (
                <div className="mt-4 rounded border border-ivory-line bg-ivory/70 p-3.5 text-xs">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    Course Terms Used
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {turn.glossaryNotes.map((g, idx) => (
                      <li key={idx} className="leading-relaxed text-ink">
                        <strong className="text-ink">{g.term}:</strong>{' '}
                        <span className="text-ink-muted">{g.explanation}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Coverage Gaps & Epistemic Source Notices */}
              {(turn.coverageGaps.length > 0 || turn.epistemicNotes.length > 0) && (
                <div className="mt-4 space-y-1.5 rounded border border-amber/35 bg-amber-soft/35 p-3.5 text-xs text-ink">
                  {turn.coverageGaps.map((gap, i) => (
                    <p key={`gap-${i}`} className="flex items-start gap-1.5">
                      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" />
                      <span>{gap}</span>
                    </p>
                  ))}
                  {turn.epistemicNotes.map((note, i) => (
                    <p key={`ep-${i}`} className="flex items-start gap-1.5 text-ink-muted">
                      <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                      <span>{note}</span>
                    </p>
                  ))}
                </div>
              )}

              {/* Grounded Citations */}
              <div className="mt-4 border-t border-ivory-line pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    Supporting Course Sources ({turn.citations.length})
                  </p>
                  <span className="text-[11px] text-ink-muted">
                    Click any video or figure source to inspect it, then return here
                  </span>
                </div>

                {turn.citations.length > 0 ? (
                  <ul className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {turn.citations.map((cit) => (
                      <li
                        key={cit.id}
                        className="flex flex-col justify-between rounded border border-ivory-line bg-ivory p-3.5 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                            <span className="font-mono font-semibold text-ink tabular-nums">
                              {cit.lectureCode}
                            </span>
                            {cit.partLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono font-semibold text-teal">
                                  {cit.partLabel}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-semibold ${
                                cit.sourceType === 'teacher-example'
                                  ? 'text-teal'
                                  : cit.sourceType === 'unresolved-boundary' ||
                                      cit.sourceType === 'translated-paraphrase'
                                    ? 'text-amber'
                                    : 'text-ink'
                              }`}
                            >
                              {sourceTypeLabel(cit.sourceType)}
                            </span>
                            {cit.evidenceSourceKind && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink border border-ivory-line">
                                  {evidenceLayerLabel(cit.evidenceSourceKind)}
                                </span>
                              </>
                            )}
                            {cit.ruleId && cit.ruleReviewState && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[10px]">
                                  {cit.ruleId} ({cit.ruleReviewState})
                                </span>
                              </>
                            )}
                          </div>

                          <p className="mt-1 font-semibold text-ink">
                            {cit.title}
                          </p>
                          {cit.sourceFileName && (
                            <p className="mt-0.5 font-mono text-[10px] text-ink-muted">
                              File: {cit.sourceFileName}
                            </p>
                          )}
                          <p className="mt-1 line-clamp-3 leading-relaxed text-ink-muted">
                            {cit.excerpt}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ivory-line/80 pt-2.5">
                          <button
                            type="button"
                            onClick={() => onOpenVideoCitation(cit, turn.id)}
                            className="inline-flex items-center gap-1.5 rounded bg-teal px-2.5 py-1.5 text-[11px] font-semibold text-accent-fg whitespace-nowrap hover:opacity-90"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {cit.timestampVerified && cit.timestamp
                                ? `Open ${cit.lectureCode} at ${formatCitationTimestampLabel(cit)}`
                                : `Open ${cit.lectureCode} (Timestamp unverified)`}
                            </span>
                          </button>

                          {(cit.figureUrl || cit.figureName) && (
                            <button
                              type="button"
                              onClick={() => onOpenFigureCitation(cit, turn.id)}
                              className="inline-flex items-center gap-1 rounded border border-ivory-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink whitespace-nowrap hover:border-teal hover:text-teal"
                            >
                              <ImageIcon className="h-3 w-3" aria-hidden="true" />
                              <span>{cit.figureName ?? 'Open figure'}</span>
                            </button>
                          )}

                          {(cit.pdfUrl || cit.pdfName) && (
                            <button
                              type="button"
                              onClick={() => onOpenFigureCitation(cit, turn.id)}
                              className="inline-flex items-center gap-1 rounded border border-ivory-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink whitespace-nowrap hover:border-teal hover:text-teal"
                            >
                              <FileText className="h-3 w-3" aria-hidden="true" />
                              <span>{cit.pdfName ?? 'Open PDF'}</span>
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-ink-muted">
                    No matching citations found in currently imported lectures.
                  </p>
                )}
              </div>

              {/* Save to Open Questions Action when gap / unresolved boundary detected */}
              {turn.suggestedOpenQuestion && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded border border-ivory-line bg-ivory px-4 py-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">
                      Unresolved boundary or missing course evidence detected
                    </p>
                    <p className="mt-0.5 text-ink-muted">
                      {turn.suggestedOpenQuestion.whyItMatters}
                    </p>
                  </div>
                  {turn.savedOpenQuestionId ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-teal whitespace-nowrap">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Saved to Open Questions ({turn.savedOpenQuestionId})</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onSaveOpenQuestion(turn.id, turn.suggestedOpenQuestion!)
                      }
                      className="inline-flex items-center gap-1.5 rounded border border-amber/60 bg-amber-soft px-3 py-1.5 text-xs font-semibold text-amber whitespace-nowrap shrink-0 hover:bg-amber-soft/80"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Save to Open Questions</span>
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
