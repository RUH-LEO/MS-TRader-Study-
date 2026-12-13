import { useState } from 'react';
import { CheckCircle2, Play, SplitSquareHorizontal } from 'lucide-react';
import type { OpenQuestion } from '../types/study';
import { StatusLabel } from './StatusLabel';

interface OpenQuestionsViewProps {
  questions: OpenQuestion[];
  onResolveQuestion: (
    questionId: string,
    resolutionWording: string,
    approveLinkedRule: boolean,
  ) => void;
  onJumpToClip: (lectureNumber: number, timestamp: string) => void;
}

export function OpenQuestionsView({
  questions,
  onResolveQuestion,
  onJumpToClip,
}: OpenQuestionsViewProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [approveFlags, setApproveFlags] = useState<Record<string, boolean>>({});

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <StatusLabel
              status="unresolved"
              customText={`${questions.filter((q) => q.status === 'unresolved').length} Open Questions`}
            />
            <h1 className="mt-1.5 font-display text-2xl font-semibold text-ink">
              Open Questions &amp; Side-by-Side Conflict Resolution
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              When two clips or two lectures appear to disagree, compare their wording side by side before approving a final rule for the codebook.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {questions.map((q) => {
          const currentDraft =
            drafts[q.id] ?? q.resolutionWording ?? '';
          const approveLinked = approveFlags[q.id] ?? true;

          return (
            <article
              key={q.id}
              className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line pb-3">
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-ink-muted tabular-nums">
                  <span className="font-semibold text-ink">{q.id}</span>
                  <span>·</span>
                  <span>L{String(q.lectureNumber).padStart(2, '0')}</span>
                  {q.recordingName && (
                    <>
                      <span>·</span>
                      <span>{q.recordingName}</span>
                    </>
                  )}
                  <span>·</span>
                  <span>{q.timestamp}</span>
                </div>

                {q.status === 'resolved' ? (
                  <StatusLabel status="resolved" customText="Resolved" />
                ) : (
                  <StatusLabel status="unresolved" customText="Unresolved" />
                )}
              </div>

              <h2 className="mt-3 font-display text-lg font-semibold text-ink">
                {q.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink">{q.question}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                <strong className="text-ink">Why it matters for automation:</strong>{' '}
                {q.whyItMatters}
              </p>

              {/* Side-by-Side Comparison when two clips or lectures appear to disagree */}
              {q.comparison && (
                <div className="mt-4 rounded-lg border border-ivory-line bg-ivory p-4">
                  <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    <SplitSquareHorizontal className="h-4 w-4 text-teal" />
                    <span>Side-by-Side Evidence Comparison</span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {[q.comparison.left, q.comparison.right].map((side, idx) => (
                      <div
                        key={idx}
                        className="flex flex-col justify-between rounded border border-ivory-line bg-surface p-3.5"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                              {side.lectureTitle}
                            </span>
                            <span className="text-[11px] font-medium text-ink-muted">
                              {side.ruleOrNoteLabel}
                            </span>
                          </div>
                          <blockquote className="mt-2 rounded bg-ivory px-3 py-2 text-xs italic leading-relaxed text-ink">
                            {side.excerpt}
                          </blockquote>
                          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                            {side.interpretation}
                          </p>
                        </div>

                        {side.timestamp &&
                          !/unverified/i.test(side.timestamp) && (
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToClip(
                                side.lectureNumber,
                                side.timestamp.split('/')[0].trim(),
                              )
                            }
                            className="mt-3 inline-flex items-center gap-1 self-start text-xs font-semibold text-teal hover:underline"
                          >
                            <Play className="h-3 w-3" />
                            <span>Inspect clip ({side.timestamp})</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Resolution Form */}
              <div className="mt-4 space-y-2.5 border-t border-ivory-line pt-4">
                <label
                  htmlFor={`resolve-${q.id}`}
                  className="block text-xs font-semibold text-ink"
                >
                  Your resolved wording (only approved wording enters JSON codebook export)
                </label>
                <textarea
                  id={`resolve-${q.id}`}
                  rows={2}
                  value={currentDraft}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  placeholder="Write your decision (e.g., use Mother Candle high wick vs. opening price)..."
                  className="w-full rounded border border-ivory-line bg-ivory p-2.5 text-xs leading-relaxed text-ink focus:border-teal focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {q.linkedRuleId ? (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={approveLinked}
                        onChange={(e) =>
                          setApproveFlags((prev) => ({
                            ...prev,
                            [q.id]: e.target.checked,
                          }))
                        }
                        className="accent-teal"
                      />
                      <span>
                        Update &amp; approve linked rule ({q.linkedRuleId}) for codebook
                      </span>
                    </label>
                  ) : (
                    <span className="text-xs text-ink-muted">
                      Stored in study log until later lectures settle edge cases.
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={!currentDraft.trim()}
                    onClick={() =>
                      onResolveQuestion(q.id, currentDraft, approveLinked)
                    }
                    className="inline-flex items-center gap-1.5 rounded bg-teal px-3.5 py-2 text-xs font-semibold text-accent-fg hover:opacity-90 disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {q.status === 'resolved'
                        ? 'Update resolution'
                        : 'Save resolution'}
                    </span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
