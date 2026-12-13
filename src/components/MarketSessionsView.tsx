import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderInput,
  Globe,
  ShieldAlert,
} from 'lucide-react';
import type { StudyDeskState } from '../types/study';
import {
  analyzeTeachingSessionChanges,
  auditSbtModelsAgainstCourse,
  getMarketSessionsStatus,
} from '../utils/exchangeLogic';

interface MarketSessionsViewProps {
  state: StudyDeskState;
  onPublishNewPack: () => void;
  onToggleDiffReviewed: (diffId: string) => void;
  onAddSessionDiffs: (
    lectureNumber: number,
    sessionTitle: string,
    notesText: string,
  ) => void;
  onOpenImportFolder: () => void;
  onSimulateDeepLink: (queryString: string) => void;
}

export function MarketSessionsView({
  state,
  onPublishNewPack,
  onToggleDiffReviewed,
  onAddSessionDiffs,
  onOpenImportFolder,
  onSimulateDeepLink,
}: MarketSessionsViewProps) {
  const [clockMode, setClockMode] = useState<'live' | 'study'>('live');
  const [liveNow, setLiveNow] = useState(() => new Date());
  const [studyUtcInput, setStudyUtcInput] = useState('2026-11-26T14:15');

  // Teaching session diff analyzer inputs
  const [sessionLecture, setSessionLecture] = useState<number>(10);
  const [sessionTitle, setSessionTitle] = useState('New Teaching Session Clarifications');
  const [sessionNotesText, setSessionNotesText] = useState(
    '12:15 | Never accept a wick-only break on a two-candle retracement; wait for a full body close.\n18:40 | Confirming candle for 1-2-3 impulse and correction requires closing past Point 1.',
  );
  const [publishMessage, setPublishMessage] = useState<string | null>(null);

  useEffect(() => {
    if (clockMode !== 'live') return;
    const timer = window.setInterval(() => setLiveNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, [clockMode]);

  const effectiveDate = useMemo(() => {
    if (clockMode === 'live') return liveNow;
    const parsed = new Date(`${studyUtcInput}:00Z`);
    return Number.isNaN(parsed.getTime()) ? liveNow : parsed;
  }, [clockMode, liveNow, studyUtcInput]);

  const sessionReport = useMemo(
    () => getMarketSessionsStatus(effectiveDate),
    [effectiveDate],
  );

  const sbtModels = useMemo(() => auditSbtModelsAgainstCourse(state), [state]);
  const diffs = state.teachingSessionDiffs ?? [];
  const packHistory = state.coursePackHistory ?? [];

  const previewDiffCount = useMemo(
    () =>
      analyzeTeachingSessionChanges(
        state,
        sessionLecture,
        sessionTitle,
        sessionNotesText,
      ).length,
    [sessionLecture, sessionNotesText, sessionTitle, state],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Market Sessions Header & Clock Mode */}
      <section className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-semibold text-teal">
                Market Sessions &amp; Teaching Session Review
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{sessionReport.utcClockLabel}</span>
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-ink">
              Market Sessions Schedule &amp; Course Session Governance
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
              Inspect global FX, Metals, and US Equities session windows at live UTC or a historical replay timestamp, audit the 8 SBT models against imported lectures, and review how new teaching sessions clarify or contradict existing rules before publishing a new <span className="font-mono text-xs text-ink">CoursePack v1</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded border border-ivory-line bg-ivory p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setClockMode('live')}
                className={`rounded px-3 py-1.5 font-semibold whitespace-nowrap ${
                  clockMode === 'live'
                    ? 'bg-active-tab text-active-tab-fg'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Live UTC
              </button>
              <button
                type="button"
                onClick={() => setClockMode('study')}
                className={`rounded px-3 py-1.5 font-semibold whitespace-nowrap ${
                  clockMode === 'study'
                    ? 'bg-active-tab text-active-tab-fg'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Study UTC Time
              </button>
            </div>

            {clockMode === 'study' && (
              <input
                type="datetime-local"
                aria-label="Study UTC date and time"
                value={studyUtcInput}
                onChange={(e) => setStudyUtcInput(e.target.value)}
                className="rounded border border-ivory-line bg-ivory px-2.5 py-1.5 font-mono text-xs text-ink"
              />
            )}
          </div>
        </div>

        {sessionReport.isWeekend && (
          <div className="mt-4 flex items-center gap-2 rounded border border-amber/40 bg-amber-soft/50 px-3.5 py-2 text-xs text-ink">
            <Clock className="h-4 w-4 shrink-0 text-amber" />
            <span>
              <strong>Weekend Market Closure:</strong> FX, XAU/USD, and US Equities regular sessions are closed (crypto spot/perpetual feeds remain 24/7). Switch to “Study UTC Time” (e.g. Thursday 14:15 UTC) to inspect active overlap sessions.
            </span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {sessionReport.windows.map((win) => (
            <div
              key={win.id}
              className={`rounded-lg border p-4 ${
                win.isOpen
                  ? 'border-teal/40 bg-teal-soft/25'
                  : 'border-ivory-line bg-ivory/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <Globe className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                  <span>{win.name}</span>
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    win.isOpen ? 'text-teal' : 'text-ink-muted'
                  }`}
                >
                  {win.isOpen ? 'OPEN' : 'CLOSED'}
                </span>
              </div>

              <p className="mt-1 font-mono text-[11px] text-ink-muted tabular-nums">
                {win.shortLabel} · {win.nextTransitionLabel}
              </p>
              <p className="mt-2 text-xs font-medium text-ink">
                {win.assetFocus}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {win.courseRelevance}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Teaching Session Review (Clarifications / Contradictions) & Pack Publishing */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 rounded-lg border border-ivory-line bg-surface p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line pb-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">
                New Teaching Session Clarifications &amp; Contradictions
              </h2>
              <p className="text-xs text-ink-muted">
                Importing a new lecture session or checking new session notes compares against existing rules without overwriting approved snapshots until you publish.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenImportFolder}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-ivory px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ivory-muted"
            >
              <FolderInput className="h-3.5 w-3.5 text-teal" />
              <span>Import session folder</span>
            </button>
          </div>

          <div className="space-y-2.5 rounded border border-ivory-line bg-ivory/70 p-3.5 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="block">
                <span className="font-semibold text-ink-muted">Lecture #</span>
                <select
                  value={sessionLecture}
                  onChange={(e) => setSessionLecture(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-ivory-line bg-surface px-2 py-1.5 text-xs text-ink"
                >
                  {state.lectures.map((l) => (
                    <option key={l.lectureNumber} value={l.lectureNumber}>
                      {l.code}
                      {l.titleVerified ? ` · ${l.title}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block sm:col-span-2">
                <span className="font-semibold text-ink-muted">Session Title</span>
                <input
                  type="text"
                  value={sessionTitle}
                  onChange={(e) => setSessionTitle(e.target.value)}
                  className="mt-1 w-full rounded border border-ivory-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                />
              </label>
            </div>

            <label className="block">
              <span className="font-semibold text-ink-muted">
                Timestamped Session Notes to Compare Against Existing Rules
              </span>
              <textarea
                rows={3}
                value={sessionNotesText}
                onChange={(e) => setSessionNotesText(e.target.value)}
                className="mt-1 w-full rounded border border-ivory-line bg-surface p-2 font-mono text-xs text-ink"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-ink-muted tabular-nums">
                Detected rule impacts: <strong>{previewDiffCount}</strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  onAddSessionDiffs(sessionLecture, sessionTitle, sessionNotesText)
                }
                className="rounded border border-active-tab-border bg-active-tab px-3 py-1.5 text-xs font-semibold text-active-tab-fg hover:opacity-90"
              >
                Check &amp; Queue Session Diffs
              </button>
            </div>
          </div>

          {diffs.length === 0 ? (
            <p className="text-xs text-ink-muted">
              No queued teaching session diffs yet. Import a lecture folder or click “Check &amp; Queue Session Diffs” above.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {diffs.map((diff) => (
                <li
                  key={diff.id}
                  className="rounded border border-ivory-line bg-ivory p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-ink">
                        {diff.lectureCode} · {diff.sourceTimestamp}
                      </span>
                      <span
                        className={`font-semibold uppercase text-[10px] ${
                          diff.relation === 'contradicts' ? 'text-amber' : 'text-teal'
                        }`}
                      >
                        {diff.relation}
                      </span>
                      <span className="font-mono text-[11px] text-ink-muted">
                        → {diff.targetRuleId} ({diff.targetRuleTitle})
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleDiffReviewed(diff.id)}
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-semibold ${
                        diff.reviewed
                          ? 'border-teal/40 bg-teal-soft/50 text-teal'
                          : 'border-ivory-line bg-surface text-ink'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{diff.reviewed ? 'Reviewed' : 'Mark reviewed'}</span>
                    </button>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-ink">{diff.summary}</p>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ivory-line pt-3">
            <span className="text-xs text-ink-muted tabular-nums">
              Archived pack versions preserved: <strong>{packHistory.length}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                onPublishNewPack();
                setPublishMessage(
                  `Published CoursePack v1 (v${packHistory.length + 1}). Earlier packs remain preserved in history.`,
                );
                setTimeout(() => setPublishMessage(null), 4000);
              }}
              className="inline-flex items-center gap-1.5 rounded bg-teal px-3.5 py-2 text-xs font-semibold text-accent-fg hover:opacity-90"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>Publish new CoursePack v1 after review</span>
            </button>
          </div>
          {publishMessage && (
            <p className="text-xs font-semibold text-teal">{publishMessage}</p>
          )}
        </div>

        {/* Right Column: SBT 8-Model Audit + Deep Link Helper */}
        <aside className="space-y-4 lg:col-span-5">
          <section className="rounded-lg border border-ivory-line bg-surface p-5 space-y-3">
            <h2 className="font-display text-lg font-semibold text-ink">
              8 SBT Models Audit (Imported Course Evidence)
            </h2>
            <p className="text-xs text-ink-muted">
              Only models explicitly present in imported local lecture files are marked verified; unimported models stay unverified rather than fabricated.
            </p>
            <ul className="space-y-1.5 text-xs">
              {sbtModels.map((m) => (
                <li
                  key={m.modelNumber}
                  className="flex items-start justify-between gap-2 rounded border border-ivory-line bg-ivory px-3 py-2"
                >
                  <div>
                    <p className="font-semibold text-ink">{m.modelName}</p>
                    <p className="text-[11px] text-ink-muted">{m.notes}</p>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[10px] font-semibold ${
                      m.verificationStatus === 'verified-in-course'
                        ? 'text-teal'
                        : m.verificationStatus === 'partial-reference'
                          ? 'text-amber'
                          : 'text-ink-muted'
                    }`}
                  >
                    {m.verificationStatus === 'verified-in-course'
                      ? 'VERIFIED'
                      : m.verificationStatus === 'partial-reference'
                        ? 'PARTIAL'
                        : 'PENDING'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-ivory-line bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-ink">
              <ShieldAlert className="h-4 w-4 text-teal" />
              <span>Trady ↔ Study Desk Deep-Link Verification</span>
            </div>
            <p className="leading-relaxed text-ink-muted">
              Trady La Desk opens teacher examples in Study Desk via URL parameters, selecting the exact lecture, recording name/ID (for multipart lectures like L18), card, rule, and timestamp (including genuine <span className="font-mono text-ink">00:00</span>).
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() =>
                  onSimulateDeepLink(
                    '?view=deep-study&lecture=3&card=L03-C03&ts=15:33&ruleId=L03-R03&from=trady',
                  )
                }
                className="inline-flex items-center justify-between rounded border border-ivory-line bg-ivory px-3 py-2 font-mono text-[11px] text-ink hover:border-teal hover:text-teal"
              >
                <span>Test jump: L03 · 15:33 (Two-candle retracement)</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onSimulateDeepLink(
                    '?view=deep-study&lecture=18&recording=L18_Part2.mp4&ts=00:00&from=trady',
                  )
                }
                className="inline-flex items-center justify-between rounded border border-ivory-line bg-ivory px-3 py-2 font-mono text-[11px] text-ink hover:border-teal hover:text-teal"
              >
                <span>Test jump: L18 · L18_Part2.mp4 · 00:00</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          </section>
        </aside>
      </section>
    </div>
  );
}
