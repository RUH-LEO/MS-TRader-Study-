import { useState } from 'react';
import { CheckCircle2, Eye, Play, RotateCcw, X } from 'lucide-react';
import type { ReplayQuizSpec } from '../types/study';

interface ReplayQuizPanelProps {
  quiz: ReplayQuizSpec;
  revealed: boolean;
  onReveal: (selectedOptionId: string, isCorrect: boolean) => void;
  onPlayRevealClip: (timestamp: string) => void;
  onResetQuiz: () => void;
  onCloseQuiz: () => void;
}

export function ReplayQuizPanel({
  quiz,
  revealed,
  onReveal,
  onPlayRevealClip,
  onResetQuiz,
  onCloseQuiz,
}: ReplayQuizPanelProps) {
  const [selectedId, setSelectedId] = useState<string>('');
  const [submittedOptionId, setSubmittedOptionId] = useState<string | null>(null);

  const chosenOption = quiz.options.find((o) => o.id === submittedOptionId);

  const handleSubmit = () => {
    if (!selectedId) return;
    const option = quiz.options.find((o) => o.id === selectedId);
    setSubmittedOptionId(selectedId);
    onReveal(selectedId, Boolean(option?.isCorrect));
  };

  return (
    <section
      aria-label="Replay Quiz"
      className="rounded-lg border border-amber/40 bg-ivory p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ivory-line pb-3">
        <div>
          <p
            className={`text-[11px] font-semibold uppercase tracking-[0.06em] ${
              revealed ? 'text-teal' : 'text-amber'
            }`}
          >
            {revealed
              ? `Replay Check · Revealed at ${quiz.revealTimestamp} · Future Candles Unlocked`
              : `Replay Check · Paused at ${quiz.pauseTimestamp} · Future Candles Hidden`}
          </p>
          <h3 className="mt-1 font-display text-lg font-semibold text-ink">
            What could I have known at this candle, and why?
          </h3>
        </div>
        <button
          type="button"
          onClick={onCloseQuiz}
          className="inline-flex items-center gap-1 rounded border border-ivory-line px-2.5 py-1 text-xs font-medium text-ink-muted hover:bg-ivory-muted hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
          <span>Exit quiz</span>
        </button>
      </div>

      <div className="mt-3 rounded border border-ivory-line bg-ivory-muted/70 px-3.5 py-2.5 text-xs leading-relaxed text-ink">
        <span className="font-semibold text-ink">Visible up to {quiz.pauseTimestamp}: </span>
        {quiz.visibleNowSummary}
      </div>

      <p className="mt-3 text-sm font-semibold text-ink">{quiz.promptQuestion}</p>

      <div className="mt-3 space-y-2">
        {quiz.options.map((option) => {
          const isSelected = selectedId === option.id;
          const showResult = revealed && submittedOptionId === option.id;
          return (
            <label
              key={option.id}
              className={`flex cursor-pointer items-start gap-2.5 rounded border p-3 text-sm transition-colors ${
                showResult
                  ? option.isCorrect
                    ? 'border-teal bg-teal-soft/70 text-ink'
                    : 'border-amber bg-amber-soft text-ink'
                  : isSelected
                    ? 'border-teal bg-surface text-ink'
                    : 'border-ivory-line bg-surface/75 text-ink hover:bg-surface'
              }`}
            >
              <input
                type="radio"
                name={`quiz-${quiz.id}`}
                value={option.id}
                checked={isSelected}
                disabled={revealed}
                onChange={() => setSelectedId(option.id)}
                className="mt-1 accent-teal"
              />
              <span className="leading-snug">{option.label}</span>
            </label>
          );
        })}
      </div>

      {!revealed ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink-muted">
            Teacher’s {quiz.revealTimestamp} answer stays locked until you submit.
          </p>
          <button
            type="button"
            disabled={!selectedId}
            onClick={handleSubmit}
            className="inline-flex items-center gap-1.5 rounded border border-active-tab-border bg-active-tab px-4 py-2 text-xs font-semibold text-active-tab-fg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Submit & reveal teacher’s explanation</span>
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-3 rounded border border-teal/35 bg-teal-soft/50 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-teal">
            <CheckCircle2 className="h-4 w-4" />
            <span>
              Teacher Reveal Unlocked ({quiz.revealTimestamp}
              {quiz.revealEndTimestamp ? `–${quiz.revealEndTimestamp}` : ''})
            </span>
          </div>

          {chosenOption && (
            <p className="text-sm font-medium text-ink">{chosenOption.feedback}</p>
          )}

          <p className="text-sm leading-relaxed text-ink">
            {quiz.teacherExplanation}
          </p>

          <p className="border-t border-teal/20 pt-2.5 text-xs leading-relaxed text-ink-muted">
            <strong className="text-ink">Next step:</strong> {quiz.afterRevealLesson}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onPlayRevealClip(quiz.revealTimestamp)}
              className="inline-flex items-center gap-1.5 rounded bg-teal px-3.5 py-2 text-xs font-semibold text-accent-fg hover:opacity-90"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Play teacher’s explanation ({quiz.revealTimestamp})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedId('');
                setSubmittedOptionId(null);
                onResetQuiz();
              }}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-ivory-muted"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Try again</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
