import { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Download,
  FileCode2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CoursePackHistoryEntry } from '../types/exchange';
import type { StudyDeskState, StudyRule } from '../types/study';
import {
  buildCoursePackV1,
  CHART_MOMENT_V1_JSON_SCHEMA,
  COURSE_PACK_V1_JSON_SCHEMA,
} from '../utils/exchangeLogic';
import { buildApprovedCodebookExport } from '../utils/studyLogic';

interface CodebookExportModalProps {
  open: boolean;
  onClose: () => void;
  rules: StudyRule[];
  state?: StudyDeskState;
  onPublishCoursePack?: (options: {
    includeDraftsForStudyPreview: boolean;
    ruleIdsFilter?: string[];
    scopeLabel?: string;
  }) => void;
}

export function CodebookExportModal({
  open,
  onClose,
  rules,
  state,
  onPublishCoursePack,
}: CodebookExportModalProps) {
  const [formatTab, setFormatTab] = useState<'course-pack-v1' | 'codebook-v1'>('course-pack-v1');
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [selectedRuleId, setSelectedRuleId] = useState<string>('all');
  const [copied, setCopied] = useState(false);
  const [publishedNotice, setPublishedNotice] = useState<string | null>(null);

  const codebookDoc = useMemo(() => buildApprovedCodebookExport(rules), [rules]);

  const coursePackDoc = useMemo(() => {
    const baseState: StudyDeskState = state ?? {
      lectures: [],
      rules,
      openQuestions: [],
      glossary: [],
      progress: {
        lastView: 'home',
        lastStudyMode: 'deep-study',
        lastLectureNumber: 3,
        lastCardId: '',
        lastRuleId: '',
        lastVideoSeconds: 0,
        completedCardIds: [],
        completedQuizIds: [],
        personalNotesByLecture: {},
      },
    };
    return buildCoursePackV1(baseState, {
      includeDraftsForStudyPreview: includeDrafts,
      ruleIdsFilter: selectedRuleId === 'all' ? undefined : [selectedRuleId],
    });
  }, [includeDrafts, rules, selectedRuleId, state]);

  const jsonText = useMemo(
    () =>
      JSON.stringify(
        formatTab === 'course-pack-v1' ? coursePackDoc : codebookDoc,
        null,
        2,
      ),
    [codebookDoc, coursePackDoc, formatTab],
  );

  const packHistory: CoursePackHistoryEntry[] = state?.coursePackHistory ?? [];
  const excludedCount = rules.length - codebookDoc.approvedRuleCount;
  const inReviewNewerCount = rules.filter(
    (r) => r.reviewState === 'in-review' && Boolean(r.approvedSnapshot),
  ).length;

  if (!open) return null;

  const triggerDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownload = () => {
    const filename =
      formatTab === 'course-pack-v1'
        ? `ms-trader-course-pack-v${coursePackDoc.packVersion}.v1.json`
        : 'ms-trader-approved-codebook.json';
    triggerDownload(filename, jsonText);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  const handlePublishArchive = () => {
    if (!onPublishCoursePack) return;
    onPublishCoursePack({
      includeDraftsForStudyPreview: includeDrafts,
      ruleIdsFilter: selectedRuleId === 'all' ? undefined : [selectedRuleId],
    });
    setPublishedNotice(
      `Published & archived CoursePack v1 (v${coursePackDoc.packVersion}) — earlier packs remain preserved.`,
    );
    setTimeout(() => setPublishedNotice(null), 4000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal-deep/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Course Pack and Codebook"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-ivory-line bg-surface shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ivory-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-teal">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>CoursePack v1 · Trady Exchange &amp; Operator Approval Gate</span>
            </div>
            <h2 className="mt-1 font-display text-xl font-semibold text-ink">
              Export Course Pack (CoursePack v1)
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded border border-ivory-line bg-ivory p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFormatTab('course-pack-v1')}
                className={`rounded px-3 py-1.5 font-semibold whitespace-nowrap transition-colors ${
                  formatTab === 'course-pack-v1'
                    ? 'bg-active-tab text-active-tab-fg'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                CoursePack v1
              </button>
              <button
                type="button"
                onClick={() => setFormatTab('codebook-v1')}
                className={`rounded px-3 py-1.5 font-semibold whitespace-nowrap transition-colors ${
                  formatTab === 'codebook-v1'
                    ? 'bg-active-tab text-active-tab-fg'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Codebook v1.1.0
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded border border-ivory-line p-1.5 text-ink-muted hover:bg-ivory-muted hover:text-ink"
              aria-label="Close export modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {formatTab === 'course-pack-v1' ? (
          <div className="space-y-3 border-b border-ivory-line bg-ivory px-5 py-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-ink">
                <span>
                  Pack{' '}
                  <strong className="font-mono text-teal tabular-nums">
                    {coursePackDoc.packId}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-ink-muted">·</span>
                <span className="tabular-nums">
                  Version <strong>v{coursePackDoc.packVersion}</strong>
                </span>
                <span aria-hidden="true" className="text-ink-muted">·</span>
                <span className="tabular-nums">
                  <strong className="font-mono text-teal">
                    {coursePackDoc.approvedRuleCount}
                  </strong>{' '}
                  approved /{' '}
                  <strong className="font-mono">{coursePackDoc.totalRuleCount}</strong>{' '}
                  included rules
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-ink">
                  <span>Scope:</span>
                  <select
                    value={selectedRuleId}
                    onChange={(e) => setSelectedRuleId(e.target.value)}
                    aria-label="Export rule scope"
                    className="rounded border border-ivory-line bg-surface px-2 py-1 text-xs text-ink"
                  >
                    <option value="all">All eligible rules</option>
                    {rules.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id} · {r.title.slice(0, 38)} ({r.reviewState})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-ivory-line bg-surface px-2.5 py-1 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={includeDrafts}
                    onChange={(e) => setIncludeDrafts(e.target.checked)}
                    className="accent-teal"
                  />
                  <span>Include drafts (labeled non-approved)</span>
                </label>
              </div>
            </div>

            <p className="text-[11px] text-ink-muted">
              Preserves genuine <span className="font-mono text-ink">00:00</span> timestamps, multipart recording IDs (e.g. Lecture 18), source types (teacher example vs translated paraphrase vs interpretation vs research hypothesis), and explicit approval states. Drafts are never silently promoted to approved.
            </p>

            {publishedNotice && (
              <div className="rounded border border-teal/40 bg-teal-soft/50 px-3 py-1.5 text-xs font-medium text-teal">
                {publishedNotice}
              </div>
            )}
          </div>
        ) : (
          <div className="border-b border-ivory-line bg-ivory px-5 py-3 text-xs text-ink-muted">
            Exporting{' '}
            <strong className="font-mono text-teal tabular-nums">
              {codebookDoc.approvedRuleCount}
            </strong>{' '}
            explicitly approved rule snapshot(s) with version and approval date.{' '}
            {excludedCount > 0 && (
              <span>
                <strong className="font-mono text-amber tabular-nums">
                  {excludedCount}
                </strong>{' '}
                draft or unapproved rule(s) are strictly excluded.{' '}
              </span>
            )}
            {inReviewNewerCount > 0 && (
              <span>
                ({inReviewNewerCount} rule(s) have newer unapproved edits in review; only their earlier approved snapshot is included.)
              </span>
            )}
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          <div className="min-h-[260px] overflow-auto bg-charcoal-deep p-4 lg:col-span-8">
            <pre className="font-mono text-xs leading-relaxed text-[#e6edf3]">
              {jsonText}
            </pre>
          </div>

          <aside className="flex flex-col justify-between gap-4 overflow-y-auto border-t border-ivory-line bg-ivory/60 p-4 text-xs lg:col-span-4 lg:border-t-0 lg:border-l">
            <div className="space-y-3">
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Published Pack History ({packHistory.length})
                </h3>
                {packHistory.length === 0 ? (
                  <p className="mt-1.5 text-xs text-ink-muted">
                    No archived CoursePack v1 snapshots yet. Click “Publish &amp; archive v{coursePackDoc.packVersion}” to save an immutable pack snapshot before updating rules.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {packHistory.slice(0, 5).map((item) => (
                      <li
                        key={item.packId}
                        className="rounded border border-ivory-line bg-surface p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-teal tabular-nums">
                            v{item.packVersion} · {item.packId}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              triggerDownload(
                                `ms-trader-course-pack-v${item.packVersion}.v1.json`,
                                JSON.stringify(item.packSnapshot, null, 2),
                              )
                            }
                            className="font-semibold text-teal hover:underline"
                          >
                            Download
                          </button>
                        </div>
                        <p className="mt-1 text-[11px] text-ink-muted tabular-nums">
                          {item.approvedRuleCount} approved · {new Date(item.publishedAt).toLocaleString()}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-t border-ivory-line pt-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Trady Exchange Files (Schemas &amp; Sample)
                </h3>
                <p className="mt-1 text-[11px] text-ink-muted">
                  Download the shared schemas and <strong className="text-amber">TEST DATA</strong> sample fixture to import into Trady. Your personal rule approvals stay untouched.
                </p>

                <button
                  type="button"
                  onClick={async () => {
                    const files: Array<{ url: string; filename: string; fallback?: string }> = [
                      {
                        url: '/exchange/course-pack.v1.schema.json',
                        filename: 'course-pack.v1.schema.json',
                        fallback: JSON.stringify(COURSE_PACK_V1_JSON_SCHEMA, null, 2),
                      },
                      {
                        url: '/exchange/sample-course-pack.v1.json',
                        filename: 'sample-course-pack.v1.json',
                      },
                      {
                        url: '/exchange/chart-moment.v1.schema.json',
                        filename: 'chart-moment.v1.schema.json',
                        fallback: JSON.stringify(CHART_MOMENT_V1_JSON_SCHEMA, null, 2),
                      },
                    ];
                    for (const file of files) {
                      try {
                        const res = await fetch(file.url);
                        if (res.ok) {
                          const txt = await res.text();
                          triggerDownload(file.filename, txt);
                        } else if (file.fallback) {
                          triggerDownload(file.filename, file.fallback);
                        }
                      } catch {
                        if (file.fallback) {
                          triggerDownload(file.filename, file.fallback);
                        }
                      }
                      await new Promise((resolve) => setTimeout(resolve, 160));
                    }
                  }}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded bg-active-tab border border-active-tab-border px-3 py-2 text-xs font-semibold text-active-tab-fg hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download exchange files (3)</span>
                </button>

                <div className="mt-2 flex flex-col gap-1.5">
                  <a
                    href="/exchange/course-pack.v1.schema.json"
                    download="course-pack.v1.schema.json"
                    className="inline-flex items-center justify-between gap-1.5 rounded border border-ivory-line bg-surface px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:border-teal hover:text-teal"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-teal" />
                      <span className="font-mono text-[11px]">course-pack.v1.schema.json</span>
                    </span>
                    <Download className="h-3 w-3 shrink-0 text-ink-muted" />
                  </a>
                  <a
                    href="/exchange/sample-course-pack.v1.json"
                    download="sample-course-pack.v1.json"
                    className="inline-flex items-center justify-between gap-1.5 rounded border border-amber/40 bg-amber-soft/30 px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:border-amber"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-amber" />
                      <span className="truncate font-mono text-[11px]">sample-course-pack.v1.json</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-mono text-[10px] font-semibold uppercase tracking-wide text-amber">
                      Test data
                    </span>
                  </a>
                  <a
                    href="/exchange/chart-moment.v1.schema.json"
                    download="chart-moment.v1.schema.json"
                    className="inline-flex items-center justify-between gap-1.5 rounded border border-ivory-line bg-surface px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:border-teal hover:text-teal"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-teal" />
                      <span className="font-mono text-[11px]">chart-moment.v1.schema.json</span>
                    </span>
                    <Download className="h-3 w-3 shrink-0 text-ink-muted" />
                  </a>
                </div>
              </div>
            </div>

            {formatTab === 'course-pack-v1' && onPublishCoursePack && (
              <button
                type="button"
                onClick={handlePublishArchive}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-teal bg-teal-soft/50 px-3 py-2 text-xs font-semibold text-teal hover:bg-teal-soft"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>Publish &amp; archive v{coursePackDoc.packVersion}</span>
              </button>
            )}
          </aside>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ivory-line px-5 py-3.5">
          <span className="text-xs text-ink-muted">
            {formatTab === 'course-pack-v1'
              ? 'CoursePack v1 is ready for file exchange into Trady La Desk ("Import course pack").'
              : 'Classic Codebook v1.1.0 format with approved rule snapshots.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-ivory px-3 py-2 text-xs font-semibold text-ink hover:bg-ivory-muted"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-teal" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? 'Copied' : 'Copy JSON'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded bg-teal px-4 py-2 text-xs font-semibold text-accent-fg hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download .json</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
