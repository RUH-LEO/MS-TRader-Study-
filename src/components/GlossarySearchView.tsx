import { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Search } from 'lucide-react';
import type { SearchResultItem, StudyDeskState } from '../types/study';
import { searchStudyDesk } from '../utils/studyLogic';

interface GlossarySearchViewProps {
  state: StudyDeskState;
  onOpenSearchResult: (item: SearchResultItem) => void;
}

export function GlossarySearchView({
  state,
  onOpenSearchResult,
}: GlossarySearchViewProps) {
  const [query, setQuery] = useState('');
  const [lectureFilter, setLectureFilter] = useState<number | 'all'>('all');

  const importedLectures = useMemo(
    () => state.lectures.filter((l) => l.status === 'imported'),
    [state.lectures],
  );

  const importedNums = useMemo(
    () => new Set(importedLectures.map((l) => l.lectureNumber)),
    [importedLectures],
  );

  const visibleGlossary = useMemo(
    () =>
      state.glossary.filter((term) => {
        if (lectureFilter !== 'all') {
          return term.lectureNumber === lectureFilter;
        }
        return importedNums.has(term.lectureNumber);
      }),
    [state.glossary, lectureFilter, importedNums],
  );

  const results = useMemo(
    () => searchStudyDesk(state, query, lectureFilter),
    [state, query, lectureFilter],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Search Bar */}
      <section className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6">
        <h1 className="font-display text-2xl font-semibold text-ink">
          Search Imported Lectures &amp; Domain Glossary
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Search across rules, topics, detailed notes, open questions, glossary definitions, and translated paraphrase drafts.
        </p>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search e.g. wick, mother candle, engulfing, 1-2-3, risk..."
              className="w-full rounded border border-ivory-line bg-ivory py-2.5 pr-3 pl-9 text-sm text-ink focus:border-teal focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by imported lecture"
            value={lectureFilter}
            onChange={(e) =>
              setLectureFilter(
                e.target.value === 'all' ? 'all' : Number(e.target.value),
              )
            }
            className="rounded border border-ivory-line bg-ivory px-3 py-2.5 text-sm text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">
              All imported lectures ({importedLectures.length})
            </option>
            {importedLectures.map((l) => (
              <option key={l.lectureNumber} value={l.lectureNumber}>
                {l.code} · {l.titleVerified ? l.title : `Lecture ${String(l.lectureNumber).padStart(2, '0')}`}
              </option>
            ))}
          </select>
        </div>

        {query.trim() && (
          <div className="mt-5 border-t border-ivory-line pt-4">
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {results.length} {results.length === 1 ? 'Match' : 'Matches'}
            </p>
            {results.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">
                No matches in imported lectures. Try another term or import additional lecture folders.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-ivory-line rounded border border-ivory-line bg-ivory/50">
                {results.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
                        <span className="font-semibold uppercase text-teal">
                          {item.kind}
                        </span>
                        <span>·</span>
                        <span>L{String(item.lectureNumber).padStart(2, '0')}</span>
                        <span>·</span>
                        {item.recordingName && <span className="break-all">{item.recordingName}</span>}
                        <span>{item.timestampVerified === false ? 'Time unverified' : item.timestamp}</span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-ink">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                        {item.snippet}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenSearchResult(item)}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-ivory-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ivory-muted"
                    >
                      <span>Open</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Course Glossary */}
      <section className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-2 border-b border-ivory-line pb-3">
          <BookOpen className="h-4 w-4 text-teal" />
          <h2 className="font-display text-xl font-semibold text-ink">
            Terminology Glossary ({visibleGlossary.length})
          </h2>
        </div>

        {visibleGlossary.length === 0 ? (
          <p className="mt-4 text-sm text-ink-muted">
            No glossary entries linked to this imported lecture yet.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {visibleGlossary.map((term) => (
              <div
                key={term.id}
                className="rounded border border-ivory-line bg-ivory p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-teal">
                    {term.shortTag}
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    L{String(term.lectureNumber).padStart(2, '0')} · {term.timestamp}
                  </span>
                </div>
                <h3 className="mt-1.5 font-display text-base font-semibold text-ink">
                  {term.term}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink">
                  {term.definition}
                </p>
                <p className="mt-2 border-t border-ivory-line pt-2 text-xs leading-relaxed text-ink-muted">
                  <strong className="text-ink">Key distinction:</strong>{' '}
                  {term.distinctionNote}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
