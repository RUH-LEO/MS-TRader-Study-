import { CheckCircle2, Clock } from 'lucide-react';
import type { LectureRecord } from '../types/study';

interface LectureRailProps {
  lectures: LectureRecord[];
  activeLectureNumber: number;
  activeCardId: string;
  onSelectLecture: (lectureNumber: number) => void;
  onSelectCard: (cardId: string, timestamp: string) => void;
  onSelectMoment?: (cardId: string, timestamp: string) => void;
}

export function LectureRail({
  lectures,
  activeLectureNumber,
  activeCardId,
  onSelectLecture,
  onSelectCard,
  onSelectMoment,
}: LectureRailProps) {
  const activeLecture = lectures.find(
    (l) => l.lectureNumber === activeLectureNumber,
  );

  return (
    <aside
      aria-label="Course Lectures and Topics"
      className="flex flex-col gap-4 lg:w-[252px] lg:shrink-0"
    >
      {/* Active Lecture Topic Jump List */}
      {activeLecture && activeLecture.topicCards.length > 0 && (
        <div className="rounded-lg border border-ivory-line bg-surface p-3">
          <div className="flex items-center justify-between border-b border-ivory-line pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {activeLecture.code} Topics
            </span>
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {activeLecture.topicCards.length} topics
            </span>
          </div>
          <ul className="mt-2 space-y-1">
            {activeLecture.topicCards.map((card) => {
              const selected = card.id === activeCardId;
              const isVerifiedTs =
                card.timestampVerified !== false && Boolean(card.timestamp);
              const rangeLabel = isVerifiedTs
                ? card.endTimestamp
                  ? `${card.timestamp}–${card.endTimestamp}`
                  : card.timestamp
                : 'Unverified';
              return (
                <li key={card.id}>
                  <button
                    type="button"
                    onClick={() => onSelectCard(card.id, card.timestamp)}
                    className={`flex w-full items-start justify-between gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors ${
                      selected
                        ? 'border border-active-tab-border bg-active-tab text-active-tab-fg'
                        : 'text-ink hover:bg-ivory-muted'
                    }`}
                  >
                    <span className="font-medium leading-snug">
                      {String(card.indexNumber).padStart(2, '0')}. {card.title}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[11px] tabular-nums ${
                        selected
                          ? 'text-[#57c2b3]'
                          : isVerifiedTs
                            ? 'text-ink-muted'
                            : 'text-amber'
                      }`}
                    >
                      {rangeLabel}
                    </span>
                  </button>

                  {card.moments && card.moments.length > 0 && (
                    <ul className="mt-1 space-y-0.5 pl-3">
                      {card.moments.map((moment) => (
                        <li key={moment.id}>
                          <button
                            type="button"
                            onClick={() =>
                              (onSelectMoment ?? onSelectCard)(
                                card.id,
                                moment.timestamp,
                              )
                            }
                            className="flex w-full items-center justify-between gap-1.5 rounded px-2 py-1 text-left text-[11px] text-ink-muted transition-colors hover:bg-ivory-muted hover:text-ink"
                          >
                            <span className="truncate">↳ {moment.label}</span>
                            <span className="shrink-0 font-mono text-[10px] text-teal tabular-nums">
                              {moment.timestamp}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* 18-Lecture Course Rail */}
      <div className="rounded-lg border border-ivory-line bg-surface p-3">
        <div className="flex items-center justify-between border-b border-ivory-line pb-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
            18-Lecture Course
          </span>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {lectures.filter((l) => l.status === 'imported').length}/18
          </span>
        </div>

        <ul className="mt-2 max-h-[360px] space-y-1 overflow-y-auto pr-1">
          {lectures.map((lec) => {
            const isCurrent = lec.lectureNumber === activeLectureNumber;
            const isImported = lec.status === 'imported';
            const displayLabel = isImported
              ? lec.titleVerified
                ? lec.title
                : `Lecture ${String(lec.lectureNumber).padStart(2, '0')}`
              : 'Pending';
            return (
              <li key={lec.lectureNumber}>
                <button
                  type="button"
                  onClick={() => onSelectLecture(lec.lectureNumber)}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isCurrent
                      ? 'bg-ivory-muted font-semibold text-ink ring-1 ring-ink/15'
                      : 'text-ink-muted hover:bg-ivory-muted/60 hover:text-ink'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-ink tabular-nums">
                        {lec.code}
                      </span>
                      <span className="truncate">{displayLabel}</span>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.05em]">
                    {isImported ? (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-teal" aria-hidden="true" />
                        <span className="text-teal">Ready</span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3 text-ink-muted" aria-hidden="true" />
                        <span className="text-ink-muted">Pending</span>
                      </>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
