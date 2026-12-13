import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  FolderInput,
  Image as ImageIcon,
  Layers,
  Play,
} from 'lucide-react';
import { DEFAULT_REFERENCE_COLLECTIONS } from '../data/courseSeed';
import type {
  LectureRecord,
  ReferenceCollectionFileRecord,
  ReferenceCollectionId,
  StudyDeskState,
  StudyProgressState,
} from '../types/study';
import { calculateStudyProgress, formatTimestamp } from '../utils/studyLogic';
import { StatusLabel } from './StatusLabel';

interface HomeOverviewProps {
  state: StudyDeskState;
  onContinueStudying: () => void;
  onOpenQuickReview: () => void;
  onOpenQuestions: () => void;
  onSelectLecture: (lectureNumber: number) => void;
  onOpenImport: () => void;
  onOpenReferenceImport?: (collectionId: ReferenceCollectionId) => void;
  onOpenReferenceFile?: (
    collectionId: ReferenceCollectionId,
    file: ReferenceCollectionFileRecord,
  ) => void;
}

export function HomeOverview({
  state,
  onContinueStudying,
  onOpenQuickReview,
  onOpenQuestions,
  onSelectLecture,
  onOpenImport,
  onOpenReferenceImport,
  onOpenReferenceFile,
}: HomeOverviewProps) {
  const [expandedTextRefKey, setExpandedTextRefKey] = useState<string | null>(null);
  const stats = calculateStudyProgress(state);
  const lastLecture: LectureRecord | undefined = state.lectures.find(
    (l) => l.lectureNumber === state.progress.lastLectureNumber,
  );
  const progress: StudyProgressState = state.progress;
  const resumeTs = formatTimestamp(progress.lastVideoSeconds);
  const referenceCollections =
    state.referenceCollections && state.referenceCollections.length > 0
      ? state.referenceCollections
      : DEFAULT_REFERENCE_COLLECTIONS;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Hero Resume Workbench */}
      <section className="rounded-lg border border-ivory-line bg-surface p-6 sm:p-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-teal">
              Private 18-Lecture Study Workbench
            </p>
            <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              “What could I have known at this candle, and why?”
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted">
              Study each Urdu–English lecture candle by candle, separate the teacher’s stated rules from working interpretations, and approve only verified wording for the post-Lecture 18 automation codebook.
            </p>

            {/* Primary 3 Entry Actions */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onContinueStudying}
                className="inline-flex items-center gap-2 rounded border border-active-tab-border bg-active-tab px-4 py-2.5 text-sm font-semibold text-active-tab-fg transition-opacity hover:opacity-90"
              >
                <Play className="h-4 w-4 text-teal" />
                <span>
                  Continue studying ({lastLecture?.code ?? 'L03'} · {resumeTs})
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenQuickReview}
                className="inline-flex items-center gap-2 rounded border border-teal bg-teal-soft/50 px-4 py-2.5 text-sm font-semibold text-teal transition-colors hover:bg-teal-soft"
              >
                <Layers className="h-4 w-4" />
                <span>Review picture cards</span>
              </button>

              <button
                type="button"
                onClick={onOpenQuestions}
                className="inline-flex items-center gap-2 rounded border border-amber/50 bg-amber-soft/70 px-4 py-2.5 text-sm font-semibold text-amber transition-colors hover:bg-amber-soft"
              >
                <AlertCircle className="h-4 w-4" />
                <span>
                  Resolve open questions ({stats.unresolvedQuestionCount})
                </span>
              </button>
            </div>
          </div>

          {/* Three Separate Progress Measures */}
          <div className="rounded-lg border border-ivory-line bg-ivory p-5 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-ivory-line pb-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                Course Progress &amp; Authority
              </span>
              <span className="font-mono text-xs font-semibold text-teal tabular-nums">
                {stats.importedLectureCount} / {stats.totalLectureCount} Ready
              </span>
            </div>

            <div className="mt-3.5 space-y-3">
              <div className="rounded border border-ivory-line bg-surface px-3.5 py-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">1. Import progress</span>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {stats.importedLectureCount} / {stats.totalLectureCount} lectures
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {stats.pendingLectureCount} pending folders awaiting local import
                </p>
              </div>

              <div className="rounded border border-ivory-line bg-surface px-3.5 py-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">2. Study coverage</span>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {stats.completedCardCount} / {stats.totalCardCountInImported} topics
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {stats.completedQuizCount} / {stats.totalQuizCountInImported} replay quizzes completed across imported lectures
                </p>
              </div>

              <div className="rounded border border-teal/35 bg-teal-soft/35 px-3.5 py-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-teal">3. Operator approval</span>
                  <span className="font-mono font-semibold text-teal tabular-nums">
                    {stats.approvedRuleCount} / {stats.totalRuleCount} approved
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {stats.inReviewRuleCount} in review · {stats.draftRuleCount} drafts · only explicitly approved versions export
                </p>
              </div>
            </div>

            <div className="mt-3.5 border-t border-ivory-line pt-3 text-xs text-ink-muted">
              Last session:{' '}
              <span className="font-semibold text-ink">
                {lastLecture?.code}
                {lastLecture?.titleVerified ? ` (${lastLecture.title})` : ''}
              </span>{' '}
              at{' '}
              <span className="font-mono font-semibold text-ink tabular-nums">
                {resumeTs}
              </span>
              . Strategy design, backtesting &amp; Observe/Paper/Live stay deferred until Lecture 18.
            </div>
          </div>
        </div>
      </section>

      {/* 18-Lecture Curriculum Grid */}
      <section className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ivory-line pb-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">
              18-Lecture Study Ledger
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Unimported lectures show only their lecture number and Pending until local files provide an exact title, transcript, or MP4 duration.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-ivory px-3.5 py-2 text-xs font-semibold text-ink hover:bg-ivory-muted"
          >
            <FolderInput className="h-3.5 w-3.5 text-teal" />
            <span>Import lecture folder</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {state.lectures.map((lec) => {
            const isImported = lec.status === 'imported';
            const reloadWarn =
              isImported &&
              lec.assets.reloadVerification &&
              !lec.assets.reloadVerification.allSavedFilesOpenable;
            return (
              <div
                key={lec.lectureNumber}
                className={`flex flex-col justify-between rounded-lg border p-4 transition-colors ${
                  isImported
                    ? 'border-teal/35 bg-ivory'
                    : 'border-ivory-line bg-surface/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                      {lec.code}
                    </span>
                    {isImported ? (
                      <StatusLabel status="imported" customText="Imported" />
                    ) : (
                      <StatusLabel status="pending" customText="Pending" />
                    )}
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-ink">
                    {isImported
                      ? lec.titleVerified
                        ? lec.title
                        : `Lecture ${String(lec.lectureNumber).padStart(2, '0')}`
                      : `Lecture ${String(lec.lectureNumber).padStart(2, '0')}`}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {isImported ? lec.subtitle : 'Pending'}
                  </p>
                  {isImported && lec.assets.translationDraftName && (
                    <p className="mt-1 truncate font-mono text-[11px] text-ink-muted">
                      Transcript: {lec.assets.translationDraftName}
                    </p>
                  )}
                  {reloadWarn && (
                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber">
                      <AlertTriangle className="h-3 w-3" />
                      <span>Reload check: missing local blob</span>
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-ivory-line pt-3">
                  {isImported ? (
                    <>
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                        {lec.topicCards.length} topics
                        {lec.assets.topicImages.length > 0
                          ? ` · ${lec.assets.topicImages.length} img`
                          : ''}
                        {lec.durationLabel ? ` · ${lec.durationLabel}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectLecture(lec.lectureNumber)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal hover:underline"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Study</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                        <Clock className="h-3 w-3" />
                        <span>Pending</span>
                      </span>
                      <button
                        type="button"
                        onClick={onOpenImport}
                        className="inline-flex items-center gap-1 text-xs font-medium text-ink hover:text-teal"
                      >
                        <span>Import</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Separate Course Reference Sets */}
      <section
        aria-label="Course Reference Sets"
        className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ivory-line pb-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">
              Course Reference Sets
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Kept separate from Lectures 01–18 so reference screenshots, handouts, and visual question cards are always easy to open and verify after reload.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {referenceCollections.map((col) => {
            const missingCount = col.files.filter(
              (f) => f.reopenStatus === 'missing-blob',
            ).length;
            const verifiedCount = col.files.filter(
              (f) => f.reopenStatus === 'verified' || f.reopenStatus === 'text-saved',
            ).length;
            return (
              <div
                key={col.id}
                className="flex flex-col justify-between rounded-lg border border-ivory-line bg-ivory/75 p-4"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">
                      {col.title}
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenReferenceImport
                          ? onOpenReferenceImport(col.id)
                          : onOpenImport()
                      }
                      className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-surface px-2.5 py-1 text-xs font-semibold text-teal hover:border-teal"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                      <span>Import {col.title}</span>
                    </button>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {col.description}
                  </p>
                  <p className="mt-2 font-mono text-[11px] text-ink-muted tabular-nums">
                    {col.files.length} file(s) saved
                    {col.files.length > 0
                      ? ` · ${verifiedCount}/${col.files.length} openable`
                      : ''}
                    {missingCount > 0 ? ` · ${missingCount} missing after reload` : ''}
                  </p>

                  {col.files.length > 0 ? (
                    <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {col.files.map((file) => {
                        const textKey = `${col.id}:${file.name}`;
                        const isExpanded = expandedTextRefKey === textKey;
                        const canOpen =
                          file.kind === 'text'
                            ? Boolean(file.textContent)
                            : Boolean(file.url);
                        return (
                          <li
                            key={textKey}
                            className="rounded border border-ivory-line bg-surface px-2.5 py-2 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                disabled={!canOpen}
                                onClick={() => {
                                  if (file.kind === 'text') {
                                    setExpandedTextRefKey((prev) =>
                                      prev === textKey ? null : textKey,
                                    );
                                  } else {
                                    onOpenReferenceFile?.(col.id, file);
                                  }
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left font-mono text-[11px] font-medium text-ink hover:text-teal disabled:opacity-50"
                              >
                                {file.kind === 'image' ? (
                                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-teal" />
                                ) : (
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-teal" />
                                )}
                                <span className="truncate">{file.name}</span>
                              </button>
                              <span
                                className={`inline-flex shrink-0 items-center gap-1 font-mono text-[10px] font-semibold ${
                                  file.reopenStatus === 'missing-blob'
                                    ? 'text-amber'
                                    : 'text-teal'
                                }`}
                              >
                                {file.reopenStatus === 'missing-blob' ? (
                                  <AlertTriangle className="h-3 w-3" />
                                ) : (
                                  <CheckCircle2 className="h-3 w-3" />
                                )}
                                <span>
                                  {file.reopenStatus === 'missing-blob'
                                    ? 'missing-blob'
                                    : file.kind === 'text'
                                      ? 'text-saved'
                                      : 'verified'}
                                </span>
                              </span>
                            </div>
                            {isExpanded && file.textContent && (
                              <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded border border-ivory-line bg-ivory p-2 font-sans text-[11px] leading-relaxed text-ink">
                                {file.textContent}
                              </pre>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-3 rounded border border-dashed border-ivory-line bg-surface px-3 py-2.5 text-xs text-ink-muted">
                      No files imported into {col.title} yet.
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

