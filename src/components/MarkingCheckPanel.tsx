import { useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  History,
  Play,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import type {
  MarkingAttempt,
  MarkingComparisonSide,
  MarkingPointSlot,
  PointMarking,
} from '../types/study';
import { formatPointMarkingLabel } from '../utils/markingLogic';

interface MarkingCheckPanelProps {
  lectureNumber: number;
  cardId: string;
  cardTitle: string;
  decisionTimestamp: string;
  surfaceMode: 'diagram' | 'still-frame';
  canSwitchSurface: boolean;
  onSwitchSurface: (mode: 'diagram' | 'still-frame') => void;
  isDemoFixture: boolean;
  ruleId: string;
  currentRuleVersion: number;
  currentReferenceKeyVersion: number;
  activeSlot: MarkingPointSlot;
  onSelectSlot: (slot: MarkingPointSlot) => void;
  userMarks: Record<MarkingPointSlot, PointMarking>;
  onMarkUnconfirmed: (slot: MarkingPointSlot) => void;
  canUndo: boolean;
  onUndo: () => void;
  onReset: () => void;
  onSubmit: () => void;
  markingRevealed: boolean;
  activeAttempt: MarkingAttempt | null;
  liveBotPreview?: MarkingComparisonSide;
  teacherVerificationReason: string;
  onWatchEvidence: (timestamp: string) => void;
  onSaveOpenQuestion: (note: string) => string;
  savedAttempts: MarkingAttempt[];
  onReopenAttempt: (attempt: MarkingAttempt) => void;
  onClose: () => void;
}

export function MarkingCheckPanel({
  lectureNumber,
  cardTitle,
  decisionTimestamp,
  surfaceMode,
  canSwitchSurface,
  onSwitchSurface,
  isDemoFixture,
  ruleId,
  currentRuleVersion,
  currentReferenceKeyVersion,
  activeSlot,
  onSelectSlot,
  userMarks,
  onMarkUnconfirmed,
  canUndo,
  onUndo,
  onReset,
  onSubmit,
  markingRevealed,
  activeAttempt,
  teacherVerificationReason,
  onWatchEvidence,
  onSaveOpenQuestion,
  savedAttempts,
  onReopenAttempt,
  onClose,
}: MarkingCheckPanelProps) {
  const [questionNote, setQuestionNote] = useState('');
  const [savedQuestionId, setSavedQuestionId] = useState<string | null>(null);

  const displayedBot = activeAttempt?.botSnapshot;
  const displayedTeacher = activeAttempt?.teacherSnapshot;
  const displayedDisagreement = activeAttempt?.firstDisagreement;
  const evidenceSide = displayedTeacher ?? displayedBot;
  const evidenceTimestamp =
    evidenceSide?.timestamp ?? activeAttempt?.decisionTimestamp ?? decisionTimestamp;

  const isHistoricalVersion = Boolean(
    activeAttempt &&
      (activeAttempt.ruleVersion !== currentRuleVersion ||
        activeAttempt.referenceKeyVersion !== currentReferenceKeyVersion),
  );

  const handleCreateOpenQuestion = () => {
    const id = onSaveOpenQuestion(questionNote);
    setSavedQuestionId(id);
    setQuestionNote('');
  };

  return (
    <section
      aria-label="Check the marking exercise"
      className="rounded-lg border border-ivory-line bg-surface p-4 sm:p-5 text-ink"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ivory-line pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="font-mono font-semibold text-teal tabular-nums">
              L{String(lectureNumber).padStart(2, '0')} · Pause {decisionTimestamp}
            </span>
            <span>·</span>
            <span>
              {surfaceMode === 'diagram' ? 'Clean diagram' : 'Paused still frame'}
            </span>
            {isDemoFixture && (
              <>
                <span>·</span>
                <span className="font-medium text-ink">
                  Demonstration fixture
                </span>
              </>
            )}
          </div>
          <h3 className="mt-1 text-base font-semibold text-ink">
            Check the marking — {cardTitle}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSwitchSurface && (
            <div className="inline-flex rounded border border-ivory-line bg-ivory p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onSwitchSurface('diagram')}
                className={`min-h-[34px] rounded px-2.5 font-medium whitespace-nowrap transition-colors ${
                  surfaceMode === 'diagram'
                    ? 'bg-active-tab text-active-tab-fg'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Exercise diagram
              </button>
              <button
                type="button"
                onClick={() => onSwitchSurface('still-frame')}
                className={`min-h-[34px] rounded px-2.5 font-medium whitespace-nowrap transition-colors ${
                  surfaceMode === 'still-frame'
                    ? 'bg-active-tab text-active-tab-fg'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Still frame
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[38px] items-center gap-1 rounded border border-ivory-line px-3 text-xs font-medium text-ink-muted whitespace-nowrap shrink-0 hover:bg-ivory-muted hover:text-ink"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Point 1-2-3 Selector & Marking Actions */}
      <div className="mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(['1', '2', '3'] as const).map((slot) => {
            const selected = activeSlot === slot;
            const mark = userMarks[slot];
            return (
              <button
                key={slot}
                type="button"
                onClick={() => onSelectSlot(slot)}
                className={`flex min-h-[54px] flex-col items-start justify-center rounded border px-3 py-2 text-left transition-colors ${
                  selected
                    ? 'border-teal bg-teal-soft'
                    : 'border-ivory-line bg-ivory/60 hover:bg-ivory'
                }`}
              >
                <span className="flex w-full items-center justify-between text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted">
                  <span>Point {slot}</span>
                  {selected && (
                    <span className="font-mono text-teal">Active</span>
                  )}
                </span>
                <span className="mt-0.5 font-mono text-xs font-semibold text-ink tabular-nums">
                  {formatPointMarkingLabel(mark)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={markingRevealed}
              onClick={() => onMarkUnconfirmed(activeSlot)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded border border-ivory-line bg-ivory px-3 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Still unconfirmed (Point {activeSlot})</span>
            </button>

            <button
              type="button"
              disabled={!canUndo || markingRevealed}
              onClick={onUndo}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded border border-ivory-line bg-surface px-3 text-xs font-medium text-ink whitespace-nowrap shrink-0 hover:bg-ivory disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Undo</span>
            </button>

            <button
              type="button"
              onClick={onReset}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded border border-ivory-line bg-surface px-3 text-xs font-medium text-ink-muted whitespace-nowrap shrink-0 hover:bg-ivory hover:text-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{markingRevealed ? 'Try again' : 'Reset'}</span>
            </button>
          </div>

          {!markingRevealed && (
            <button
              type="button"
              onClick={onSubmit}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded bg-teal px-4 text-xs font-semibold text-accent-fg whitespace-nowrap shrink-0 hover:opacity-90"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Submit marking</span>
            </button>
          )}
        </div>

        <p className="text-[11px] text-ink-muted">
          Keyboard: <span className="font-mono text-ink">1</span>/<span className="font-mono text-ink">2</span>/<span className="font-mono text-ink">3</span> select point · <span className="font-mono text-ink">Arrow keys</span> move · <span className="font-mono text-ink">Enter</span>/<span className="font-mono text-ink">Space</span> place · <span className="font-mono text-ink">U</span> still unconfirmed · <span className="font-mono text-ink">Z</span> undo
        </p>
      </div>

      {/* Post-submission Evaluation, Disagreement, Evidence & Open Question */}
      {markingRevealed && activeAttempt && (
        <div className="mt-5 space-y-4 border-t border-ivory-line pt-4">
          {/* Historical version banner if reopened after rule or key update */}
          {isHistoricalVersion && (
            <div className="rounded border border-amber/40 bg-amber-soft px-3.5 py-2.5 text-xs text-ink">
              <span className="font-semibold">Historical snapshot preserved:</span>{' '}
              Saved under <span className="font-mono tabular-nums">Rule v{activeAttempt.ruleVersion} · Key v{activeAttempt.referenceKeyVersion}</span>{' '}
              (current workspace is <span className="font-mono tabular-nums">Rule v{currentRuleVersion} · Key v{currentReferenceKeyVersion}</span>). Original markings and snapshots are retained verbatim.
            </div>
          )}

          {/* First Disagreement Callout */}
          {displayedDisagreement && (
            <div
              data-testid="first-disagreement"
              className="flex items-start gap-2.5 rounded border border-ivory-line bg-ivory px-3.5 py-3 text-xs"
            >
              {displayedDisagreement.slot === 'none' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-flag" aria-hidden="true" />
              )}
              <div>
                <p className="font-semibold text-ink">
                  {displayedDisagreement.slot === 'none'
                    ? 'Alignment check'
                    : `First disagreement: Point ${displayedDisagreement.slot}`}
                </p>
                <p className="mt-0.5 text-ink-muted leading-relaxed">
                  {displayedDisagreement.summary}
                </p>
              </div>
            </div>
          )}

          {/* Comparison Sides */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {/* Your marking */}
            <div className="rounded border border-ivory-line bg-ivory/40 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                Your marking
              </p>
              <dl className="mt-2 space-y-1.5 text-xs">
                {(['1', '2', '3'] as const).map((slot) => (
                  <div key={slot} className="flex items-center justify-between gap-2">
                    <dt className="text-ink-muted">Point {slot}</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums">
                      {formatPointMarkingLabel(activeAttempt.userPoints[slot])}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Bot's marking (when candle data exists) */}
            {displayedBot ? (
              <div className="rounded border border-ivory-line bg-ivory/40 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Bot&apos;s marking
                </p>
                <dl className="mt-2 space-y-1.5 text-xs">
                  {(['1', '2', '3'] as const).map((slot) => (
                    <div key={slot} className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Point {slot}</dt>
                      <dd className="font-mono font-semibold text-ink tabular-nums">
                        {formatPointMarkingLabel(displayedBot.points[slot])}
                      </dd>
                    </div>
                  ))}
                </dl>
                {displayedBot.summary && (
                  <p className="mt-2 border-t border-ivory-line pt-2 text-[11px] leading-relaxed text-ink-muted">
                    {displayedBot.summary}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded border border-ivory-line bg-ivory/30 p-3 text-xs text-ink-muted">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Bot&apos;s marking
                </p>
                <p className="mt-2 leading-relaxed">
                  Not computed for raw video frames without OHLC candle data. Use the still-frame marks and evidence timestamp below, or save an open question.
                </p>
              </div>
            )}
          </div>

          {/* Teacher reference — rendered strictly ONLY when verified annotated 1-2-3 evidence exists */}
          {displayedTeacher ? (
            <div
              data-testid="teacher-reference-card"
              className="rounded border border-teal/40 bg-teal-soft/50 p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-teal">
                  Teacher reference (verified 1–2–3 example)
                </p>
                {displayedTeacher.verifiedLabel && (
                  <span className="font-mono text-[11px] text-ink-muted">
                    {displayedTeacher.verifiedLabel}
                  </span>
                )}
              </div>
              <dl className="mt-2 grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-3">
                {(['1', '2', '3'] as const).map((slot) => (
                  <div
                    key={slot}
                    className="flex items-center justify-between rounded border border-ivory-line bg-surface px-2.5 py-1.5"
                  >
                    <dt className="text-ink-muted">Point {slot}</dt>
                    <dd className="font-mono font-semibold text-ink tabular-nums">
                      {formatPointMarkingLabel(displayedTeacher.points[slot])}
                    </dd>
                  </div>
                ))}
              </dl>
              {displayedTeacher.summary && (
                <p className="mt-2 text-xs text-ink-muted">
                  {displayedTeacher.summary}
                </p>
              )}
            </div>
          ) : (
            <div
              data-testid="teacher-reference-omitted"
              className="rounded border border-ivory-line bg-ivory/40 px-3.5 py-2.5 text-xs text-ink-muted"
            >
              <span className="font-semibold text-ink">Teacher reference omitted:</span>{' '}
              {teacherVerificationReason}
            </div>
          )}

          {/* Evidence & Clickable Video Timestamp */}
          <div className="rounded border border-ivory-line bg-ivory/40 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                Rule &amp; Video Evidence
              </p>
              <button
                type="button"
                onClick={() => onWatchEvidence(evidenceTimestamp)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-active-tab-border bg-active-tab px-3 text-xs font-semibold text-active-tab-fg whitespace-nowrap shrink-0 hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Watch evidence ({evidenceTimestamp})</span>
              </button>
            </div>

            <dl className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-[11px] text-ink-muted">Pivot candle</dt>
                <dd className="font-mono font-medium text-ink tabular-nums">
                  {evidenceSide?.pivotCandle ?? 'Not available'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-ink-muted">Confirmation candle</dt>
                <dd className="font-mono font-medium text-ink tabular-nums">
                  {evidenceSide?.confirmationCandle ?? 'Not available'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-ink-muted">Timeframe</dt>
                <dd className="font-mono font-medium text-ink tabular-nums">
                  {evidenceSide?.timeframeLabel ?? 'Video frame'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-ink-muted">Rule ID &amp; version</dt>
                <dd className="font-mono font-medium text-ink tabular-nums">
                  {activeAttempt.ruleId || ruleId} · v{activeAttempt.ruleVersion}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-ink-muted">Source lecture</dt>
                <dd className="font-medium text-ink">
                  Lecture {String(activeAttempt.lectureNumber).padStart(2, '0')}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-ink-muted">Video timestamp</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => onWatchEvidence(evidenceTimestamp)}
                    className="font-mono font-semibold text-teal underline underline-offset-2 tabular-nums hover:text-[#175e56]"
                  >
                    {evidenceTimestamp}
                  </button>
                </dd>
              </div>
            </dl>
          </div>

          {/* Insufficient Evidence -> Save Open Question */}
          <div className="rounded border border-ivory-line bg-surface p-3.5">
            <p className="text-xs font-semibold text-ink">
              Insufficient evidence? Save an open question with your marks
            </p>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Saves your 1–2–3 marks and replay time ({decisionTimestamp}) to Open Questions without modifying any approved codebook wording.
            </p>
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={questionNote}
                onChange={(e) => setQuestionNote(e.target.value)}
                placeholder="Note what remains uncertain at this pause..."
                className="min-h-[40px] flex-1 rounded border border-ivory-line bg-ivory/40 px-3 text-xs text-ink placeholder:text-ink-muted focus:border-teal focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCreateOpenQuestion}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded border border-ivory-line bg-ivory px-3.5 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                <span>Save open question</span>
              </button>
            </div>
            {savedQuestionId && (
              <p className="mt-2 font-mono text-[11px] font-semibold text-teal tabular-nums">
                Saved {savedQuestionId} at {decisionTimestamp} · Codebook approvals unchanged
              </p>
            )}
          </div>
        </div>
      )}

      {/* Saved Attempts History */}
      {savedAttempts.length > 0 && (
        <div className="mt-5 border-t border-ivory-line pt-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Saved marking attempts</span>
            </h4>
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {savedAttempts.length} saved
            </span>
          </div>

          <ul className="mt-2.5 space-y-2">
            {savedAttempts.slice(0, 6).map((attempt) => {
              const isActive = activeAttempt?.id === attempt.id;
              return (
                <li
                  key={attempt.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-xs ${
                    isActive
                      ? 'border-teal bg-teal-soft/40'
                      : 'border-ivory-line bg-ivory/30'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">
                      {attempt.cardTitle} ·{' '}
                      <span className="font-mono text-teal tabular-nums">
                        {attempt.decisionTimestamp}
                      </span>
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
                      L{String(attempt.lectureNumber).padStart(2, '0')} · {attempt.ruleId} v{attempt.ruleVersion} · Key v{attempt.referenceKeyVersion} · {attempt.surfaceMode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onReopenAttempt(attempt)}
                    className="inline-flex min-h-[36px] items-center rounded border border-ivory-line bg-surface px-3 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted"
                  >
                    Reopen
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
