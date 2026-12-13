import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Edit3,
  FileText,
  Image as ImageIcon,
  Layers,
  PenTool,
  Play,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type {
  EvidenceStatus,
  GlossaryTerm,
  LectureRecord,
  StudyRule,
  TopicCard,
  WorkspaceView,
} from '../types/study';
import { StatusLabel } from './StatusLabel';

interface RuleExercisePanelProps {
  mode: 'quick-review' | 'deep-study';
  lecture: LectureRecord;
  activeCard: TopicCard | undefined;
  lectureRules: StudyRule[];
  lectureGlossary: GlossaryTerm[];
  selectedRule: StudyRule | undefined;
  completedCardIds: string[];
  personalNote: string;
  onSelectCard: (cardId: string, timestamp: string) => void;
  onSelectRule: (ruleId: string) => void;
  onSwitchMode: (view: WorkspaceView) => void;
  onWatchExample: (timestamp: string, recordingName?: string) => void;
  onToggleCardComplete: (cardId: string) => void;
  onSaveRuleEdit: (
    ruleId: string,
    patch: Partial<
      Pick<
        StudyRule,
        | 'title'
        | 'timestamp'
        | 'plainMeaning'
        | 'observableCondition'
        | 'invalidation'
        | 'evidenceStatus'
        | 'teacherStatement'
        | 'quotationVerified'
        | 'approvedWording'
        | 'approvedForCodebook'
        | 'extremeCandleRef'
        | 'confirmationCandleRef'
      >
    >,
  ) => void;
  onApproveRule: (ruleId: string) => void;
  onSavePersonalNote: (lectureNumber: number, note: string) => void;
}

export function RuleExercisePanel({
  mode,
  lecture,
  activeCard,
  lectureRules,
  lectureGlossary,
  selectedRule,
  completedCardIds,
  personalNote,
  onSelectCard,
  onSelectRule,
  onSwitchMode,
  onWatchExample,
  onToggleCardComplete,
  onSaveRuleEdit,
  onApproveRule,
  onSavePersonalNote,
}: RuleExercisePanelProps) {
  const [deepTab, setDeepTab] = useState<'rule' | 'example' | 'notes'>('rule');
  const [isEditing, setIsEditing] = useState(false);

  const [draftWording, setDraftWording] = useState('');
  const [draftPlainMeaning, setDraftPlainMeaning] = useState('');
  const [draftCondition, setDraftCondition] = useState('');
  const [draftInvalidation, setDraftInvalidation] = useState('');
  const [draftStatus, setDraftStatus] =
    useState<EvidenceStatus>('our-interpretation');
  const [draftQuotationVerified, setDraftQuotationVerified] = useState(false);
  const [draftExtremeRef, setDraftExtremeRef] = useState('');
  const [draftConfirmRef, setDraftConfirmRef] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [noteBuffer, setNoteBuffer] = useState(personalNote);

  useEffect(() => {
    setNoteBuffer(personalNote);
  }, [personalNote, lecture.lectureNumber]);

  useEffect(() => {
    setSavedNotice(null);
  }, [selectedRule?.id]);

  useEffect(() => {
    if (!selectedRule) return;
    setDraftWording(selectedRule.approvedWording || selectedRule.plainMeaning);
    setDraftPlainMeaning(selectedRule.plainMeaning);
    setDraftCondition(selectedRule.observableCondition);
    setDraftInvalidation(selectedRule.invalidation);
    setDraftStatus(selectedRule.evidenceStatus);
    setDraftQuotationVerified(Boolean(selectedRule.quotationVerified));
    setDraftExtremeRef(selectedRule.extremeCandleRef ?? '');
    setDraftConfirmRef(selectedRule.confirmationCandleRef ?? '');
    setIsEditing(false);
  }, [selectedRule?.id, selectedRule?.userEditedAt]);

  if (lecture.status === 'pending') {
    return (
      <section className="rounded-lg border border-ivory-line bg-surface p-5 lg:w-[400px] lg:shrink-0">
        <StatusLabel status="pending" customText="Pending lecture" />
        <h2 className="mt-2 font-display text-xl font-semibold text-ink">
          {lecture.code} — Lecture {String(lecture.lectureNumber).padStart(2, '0')}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          Pending. Import your local folder with the MP4 and study notes (topic JPGs and illustrated PDF are optional) to open this lecture.
        </p>
      </section>
    );
  }

  // QUICK REVIEW CARD MODE
  if (mode === 'quick-review' && activeCard) {
    const idx = lecture.topicCards.findIndex((c) => c.id === activeCard.id);
    const prevCard = idx > 0 ? lecture.topicCards[idx - 1] : null;
    const nextCard =
      idx >= 0 && idx < lecture.topicCards.length - 1
        ? lecture.topicCards[idx + 1]
        : null;
    const isDone = completedCardIds.includes(activeCard.id);
    const linkedRule = lectureRules.find(
      (r) => r.id === activeCard.linkedRuleId,
    );

    return (
      <section
        aria-label="Quick Review Card"
        className="flex flex-col justify-between rounded-lg border border-ivory-line bg-surface p-5 lg:w-[400px] lg:shrink-0"
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line pb-3">
            <div className="flex items-center gap-2 font-mono text-xs text-ink-muted tabular-nums">
              <span className="font-semibold text-ink">
                Topic {String(activeCard.indexNumber).padStart(2, '0')} /{' '}
                {String(activeCard.totalInLecture).padStart(2, '0')}
              </span>
              <span>·</span>
              <span>
                {activeCard.timestampVerified !== false && activeCard.timestamp
                  ? `${activeCard.timestamp}${activeCard.endTimestamp ? `–${activeCard.endTimestamp}` : ''}`
                  : 'Timestamp unverified'}
              </span>
            </div>
            {linkedRule && <StatusLabel status={linkedRule.evidenceStatus} />}
          </div>

          <h2 className="mt-3 font-display text-xl font-semibold text-ink">
            {activeCard.title}
          </h2>

          <p className="mt-2.5 text-sm leading-relaxed text-ink">
            {activeCard.shortExplanation}
          </p>

          <div className="mt-4 rounded border border-ivory-line bg-ivory p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Replay Check
            </p>
            <p className="mt-1 text-xs leading-relaxed text-ink">
              {activeCard.replayCheckPrompt}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {activeCard.watchExampleTimestamp &&
              activeCard.timestampVerified !== false && (
              <button
                type="button"
                onClick={() =>
                  onWatchExample(
                    activeCard.watchExampleTimestamp!,
                    activeCard.recordingName,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 text-xs font-semibold text-accent-fg hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Watch example ({activeCard.watchExampleTimestamp})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleCardComplete(activeCard.id)}
              className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium ${
                isDone
                  ? 'border-teal bg-teal-soft text-teal'
                  : 'border-ivory-line bg-ivory text-ink hover:bg-ivory-muted'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              <span>{isDone ? 'Reviewed' : 'Mark reviewed'}</span>
            </button>
          </div>
        </div>

        <div className="mt-6 space-y-3 border-t border-ivory-line pt-4">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!prevCard}
              onClick={() =>
                prevCard && onSelectCard(prevCard.id, prevCard.timestamp)
              }
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-ivory-muted disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              disabled={!nextCard}
              onClick={() =>
                nextCard && onSelectCard(nextCard.id, nextCard.timestamp)
              }
              className="inline-flex items-center gap-1.5 rounded border border-active-tab-border bg-active-tab px-3 py-1.5 text-xs font-semibold text-active-tab-fg hover:opacity-90 disabled:opacity-40"
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSwitchMode('deep-study')}
            className="flex w-full items-center justify-center gap-1.5 rounded border border-ivory-line bg-ivory py-2 text-xs font-semibold text-ink hover:bg-ivory-muted"
          >
            <BookOpen className="h-3.5 w-3.5 text-teal" />
            <span>Open in Deep Study (keeps topic &amp; timestamp)</span>
          </button>
        </div>
      </section>
    );
  }

  // DEEP STUDY INSPECTOR
  const handleSave = (approveForCodebook: boolean) => {
    if (!selectedRule) return;
    const effectiveApprove =
      draftStatus === 'unresolved' ? false : approveForCodebook;
    onSaveRuleEdit(selectedRule.id, {
      plainMeaning: draftPlainMeaning.trim() || selectedRule.plainMeaning,
      observableCondition:
        draftCondition.trim() || selectedRule.observableCondition,
      invalidation: draftInvalidation.trim() || selectedRule.invalidation,
      evidenceStatus: draftStatus,
      quotationVerified: draftQuotationVerified,
      approvedWording: draftWording.trim(),
      approvedForCodebook: effectiveApprove,
      extremeCandleRef: draftExtremeRef.trim() || undefined,
      confirmationCandleRef: draftConfirmRef.trim() || undefined,
    });
    setIsEditing(false);
    setSavedNotice(
      effectiveApprove
        ? 'Approved and recorded in codebook export snapshot.'
        : selectedRule.approvedSnapshot
          ? 'Saved new version in review — JSON export preserves your earlier approved version until you approve this revision.'
          : 'Saved as draft — will stay out of JSON export until approved.',
    );
  };

  const formattedApprovalDate = selectedRule?.approvedSnapshot?.approvedAt
    ? new Date(selectedRule.approvedSnapshot.approvedAt).toLocaleDateString()
    : null;

  return (
    <section
      aria-label="Deep Study Notes and Rules"
      className="flex flex-col rounded-lg border border-ivory-line bg-surface lg:w-[410px] lg:shrink-0"
    >
      {/* Mode & Sub-tab Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'rule', label: 'Rule & Evidence' },
              { id: 'example', label: 'Seeing vs. Confirming' },
              { id: 'notes', label: 'Draft & Notes' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDeepTab(tab.id)}
              className={`whitespace-nowrap rounded px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                deepTab === tab.id
                  ? 'border border-active-tab-border bg-active-tab text-active-tab-fg'
                  : 'border border-transparent text-ink-muted hover:bg-ivory-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onSwitchMode('quick-review')}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-teal hover:underline"
          title="Switch to Quick Review picture cards"
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Cards</span>
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        {/* TAB 1: RULE & EVIDENCE */}
        {deepTab === 'rule' && (
          <div className="space-y-4">
            {lectureRules.length > 0 && (
              <div>
                <label
                  htmlFor="rule-selector"
                  className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  Select rule ({lectureRules.length})
                </label>
                <select
                  id="rule-selector"
                  value={selectedRule?.id ?? ''}
                  onChange={(e) => onSelectRule(e.target.value)}
                  className="mt-1 w-full rounded border border-ivory-line bg-ivory px-3 py-2 text-xs font-medium text-ink focus:border-teal focus:outline-none"
                >
                  {lectureRules.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} ({r.timestampVerified !== false && r.timestamp ? r.timestamp : 'Unverified'}) · {r.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedRule ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line pb-3">
                  <div className="flex items-center gap-2 font-mono text-xs text-ink-muted tabular-nums">
                    <span className="font-semibold text-ink">
                      {selectedRule.id}
                    </span>
                    <span>·</span>
                    {selectedRule.timestampVerified !== false && selectedRule.timestamp ? (
                      <button
                        type="button"
                        onClick={() =>
                          onWatchExample(
                            selectedRule.timestamp,
                            selectedRule.recordingName,
                          )
                        }
                        className="text-teal underline-offset-2 hover:underline"
                      >
                        {selectedRule.timestamp}
                      </button>
                    ) : (
                      <span className="text-ink-muted">Timestamp unverified</span>
                    )}
                    <span>·</span>
                    <span>v{selectedRule.version}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusLabel status={selectedRule.evidenceStatus} />
                    <StatusLabel
                      status={selectedRule.reviewState}
                      customText={
                        selectedRule.reviewState === 'approved'
                          ? `Approved v${selectedRule.version}`
                          : selectedRule.reviewState === 'in-review'
                            ? `In review (v${selectedRule.version})`
                            : 'Draft'
                      }
                    />
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-lg font-semibold text-ink">
                    {selectedRule.title}
                  </h3>
                  {savedNotice && (
                    <p className="mt-1 text-xs font-semibold text-teal">
                      {savedNotice}
                    </p>
                  )}
                </div>

                {!isEditing ? (
                  <div className="space-y-3 text-sm">
                    <div className="rounded border border-ivory-line bg-ivory p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                          Teacher’s Statement ({selectedRule.timestampVerified !== false && selectedRule.timestamp ? selectedRule.timestamp : 'Timestamp unverified'})
                        </p>
                        {selectedRule.teacherStatement.trim() ? (
                          <StatusLabel
                            status={
                              selectedRule.quotationVerified
                                ? 'verified-quote'
                                : 'translated-paraphrase'
                            }
                          />
                        ) : null}
                      </div>
                      {selectedRule.teacherStatement.trim() ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-ink">
                          {selectedRule.teacherStatement}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs leading-relaxed text-ink-muted italic">
                          No supporting translation passage matched{selectedRule.timestampVerified !== false && selectedRule.timestamp ? ` near ${selectedRule.timestamp}` : ''}. Inspect the MP4 recording or study notes directly before approving.
                        </p>
                      )}
                    </div>

                    {/* 3-Layer Source Provenance Distinction */}
                    <div
                      data-testid="rule-source-provenance"
                      className="rounded border border-ivory-line bg-ivory/70 p-3 text-xs"
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                        Source Provenance Breakdown
                      </p>
                      <ul className="mt-2 space-y-2">
                        <li className="flex items-start gap-2">
                          <ImageIcon
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal"
                            aria-hidden="true"
                          />
                          <div>
                            <span className="font-semibold text-ink">
                              1. Original lecture frame:{' '}
                            </span>
                            <span className="text-ink-muted">
                              {activeCard?.customImageName
                                ? `Attached (${activeCard.customImageName})`
                                : lecture.assets.videoUrl?.startsWith('blob:')
                                  ? `Local video attached (${lecture.assets.videoName})`
                                  : 'Not attached locally — stage shows illustrative study schematic until you import the lecture MP4 or topic JPG.'}
                            </span>
                          </div>
                        </li>
                        <li className="flex items-start gap-2">
                          <FileText
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber"
                            aria-hidden="true"
                          />
                          <div>
                            <span className="font-semibold text-ink">
                              2. Translated study notes:{' '}
                            </span>
                            <span className="text-ink-muted">
                              {selectedRule.quotationVerified
                                ? 'Verified direct quote + detailed study notes.'
                                : 'Translated paraphrase (working draft) + Detailed English Study Notes — verify against recording before approving.'}
                            </span>
                          </div>
                        </li>
                        <li className="flex items-start gap-2">
                          <PenTool
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal"
                            aria-hidden="true"
                          />
                          <div>
                            <span className="font-semibold text-ink">
                              3. Handwritten &amp; study annotations:{' '}
                            </span>
                            <span className="text-ink-muted">
                              {activeCard?.comparisonExamples
                                ? 'Side-by-side comparison lines & forming states'
                                : 'Diagram level/candle annotations'}
                              {personalNote.trim()
                                ? ` · Personal note: “${personalNote.trim().slice(0, 64)}${personalNote.trim().length > 64 ? '…' : ''}”`
                                : ' · No personal handwritten note saved yet.'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setDeepTab('notes')}
                              className="ml-1.5 font-semibold text-teal hover:underline"
                            >
                              Open Draft &amp; Notes
                            </button>
                          </div>
                        </li>
                      </ul>
                    </div>

                    <div className="rounded border border-ivory-line bg-surface p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                        Working Interpretation
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                        {selectedRule.aiInterpretation}
                      </p>
                    </div>

                    {/* Working / Approved Wording Card */}
                    <div
                      className={`rounded border p-3 ${
                        selectedRule.reviewState === 'approved'
                          ? 'border-teal/40 bg-teal-soft/40'
                          : 'border-amber/35 bg-amber-soft/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-[11px] font-semibold uppercase tracking-[0.06em] ${
                            selectedRule.reviewState === 'approved'
                              ? 'text-teal'
                              : 'text-amber'
                          }`}
                        >
                          {selectedRule.reviewState === 'approved'
                            ? `Approved Codebook Wording (v${selectedRule.version})`
                            : selectedRule.reviewState === 'in-review'
                              ? `Edited Wording in Review (v${selectedRule.version})`
                              : 'Draft Codebook Wording (Unapproved)'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-teal hover:underline"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Edit wording</span>
                        </button>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-ink">
                        {selectedRule.approvedWording
                          ? selectedRule.approvedWording
                          : selectedRule.plainMeaning}
                      </p>

                      {selectedRule.reviewState !== 'approved' &&
                        selectedRule.evidenceStatus !== 'unresolved' && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-ivory-line/80 pt-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                onApproveRule(selectedRule.id);
                                setSavedNotice(
                                  `Approved v${selectedRule.version} for JSON codebook export.`,
                                );
                              }}
                              className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 text-xs font-semibold text-accent-fg hover:opacity-90"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>
                                Approve v{selectedRule.version} for Codebook
                              </span>
                            </button>
                          </div>
                        )}
                    </div>

                    {/* Show frozen earlier snapshot if a newer edit is still in review */}
                    {selectedRule.approvedSnapshot &&
                      selectedRule.reviewState === 'in-review' && (
                        <div className="rounded border border-teal/35 bg-teal-soft/25 p-3 text-xs">
                          <div className="flex items-center gap-1.5 font-semibold text-teal">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              Currently Exported Approved Snapshot (v
                              {selectedRule.approvedSnapshot.version} ·{' '}
                              {selectedRule.approvedSnapshot.sourceTimestamp} ·{' '}
                              {formattedApprovalDate})
                            </span>
                          </div>
                          <p className="mt-1 leading-relaxed text-ink">
                            {selectedRule.approvedSnapshot.approvedWording}
                          </p>
                        </div>
                      )}

                    {selectedRule.approvedSnapshot &&
                      selectedRule.reviewState === 'approved' && (
                        <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                          Recorded snapshot: v
                          {selectedRule.approvedSnapshot.version} · Source{' '}
                          {selectedRule.approvedSnapshot.sourceTimestamp} ·
                          Approved {formattedApprovalDate}
                        </p>
                      )}

                    <dl className="space-y-2 border-t border-ivory-line pt-3 text-xs">
                      <div>
                        <dt className="font-semibold text-ink">
                          Observable condition
                        </dt>
                        <dd className="mt-0.5 leading-relaxed text-ink-muted">
                          {selectedRule.observableCondition}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-ink">Invalidation</dt>
                        <dd className="mt-0.5 leading-relaxed text-ink-muted">
                          {selectedRule.invalidation}
                        </dd>
                      </div>
                      {(selectedRule.extremeCandleRef ||
                        selectedRule.confirmationCandleRef) && (
                        <div className="grid grid-cols-1 gap-2 rounded bg-ivory p-2.5 sm:grid-cols-2">
                          <div>
                            <dt className="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                              Extreme candle ref
                            </dt>
                            <dd className="mt-0.5 font-mono text-[11px] text-ink">
                              {selectedRule.extremeCandleRef ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                              Confirmation candle ref
                            </dt>
                            <dd className="mt-0.5 font-mono text-[11px] text-ink">
                              {selectedRule.confirmationCandleRef ?? '—'}
                            </dd>
                          </div>
                        </div>
                      )}
                    </dl>
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div>
                      <label
                        htmlFor="edit-evidence-status"
                        className="block font-semibold text-ink"
                      >
                        Evidence status
                      </label>
                      <select
                        id="edit-evidence-status"
                        value={draftStatus}
                        onChange={(e) =>
                          setDraftStatus(e.target.value as EvidenceStatus)
                        }
                        className="mt-1 w-full rounded border border-ivory-line bg-ivory px-2.5 py-2 text-xs text-ink"
                      >
                        <option value="teacher-stated">Teacher-stated</option>
                        <option value="our-interpretation">
                          Our interpretation
                        </option>
                        <option value="unresolved">Unresolved</option>
                      </select>
                    </div>

                    <label className="flex items-center gap-2 rounded border border-ivory-line bg-ivory p-2.5 font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={draftQuotationVerified}
                        onChange={(e) =>
                          setDraftQuotationVerified(e.target.checked)
                        }
                        className="accent-teal"
                      />
                      <span>
                        Mark teacher statement as verified direct quotation (otherwise labeled Translated paraphrase)
                      </span>
                    </label>

                    <div>
                      <label
                        htmlFor="edit-codebook-wording"
                        className="block font-semibold text-ink"
                      >
                        Codebook wording
                      </label>
                      <textarea
                        id="edit-codebook-wording"
                        rows={3}
                        value={draftWording}
                        onChange={(e) => setDraftWording(e.target.value)}
                        placeholder="Write the exact wording you trust for your automation codebook..."
                        className="mt-1 w-full rounded border border-ivory-line bg-surface p-2.5 text-xs leading-relaxed text-ink focus:border-teal focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-plain-meaning"
                        className="block font-semibold text-ink"
                      >
                        Plain-English meaning (reused on topic card)
                      </label>
                      <textarea
                        id="edit-plain-meaning"
                        rows={2}
                        value={draftPlainMeaning}
                        onChange={(e) => setDraftPlainMeaning(e.target.value)}
                        className="mt-1 w-full rounded border border-ivory-line bg-surface p-2 text-xs text-ink"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-observable-condition"
                        className="block font-semibold text-ink"
                      >
                        Observable condition
                      </label>
                      <textarea
                        id="edit-observable-condition"
                        rows={2}
                        value={draftCondition}
                        onChange={(e) => setDraftCondition(e.target.value)}
                        className="mt-1 w-full rounded border border-ivory-line bg-surface p-2 text-xs text-ink"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-invalidation"
                        className="block font-semibold text-ink"
                      >
                        Invalidation
                      </label>
                      <textarea
                        id="edit-invalidation"
                        rows={2}
                        value={draftInvalidation}
                        onChange={(e) => setDraftInvalidation(e.target.value)}
                        className="mt-1 w-full rounded border border-ivory-line bg-surface p-2 text-xs text-ink"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsEditing(false)}
                        className="rounded border border-ivory-line px-3 py-1.5 font-medium text-ink-muted hover:bg-ivory-muted"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSave(false)}
                        className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-surface px-3 py-1.5 font-semibold text-ink hover:bg-ivory-muted"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>
                          {selectedRule.approvedSnapshot
                            ? 'Save & return to review'
                            : 'Save as draft'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          draftStatus === 'unresolved' || !draftWording.trim()
                        }
                        onClick={() => handleSave(true)}
                        className="inline-flex items-center gap-1.5 rounded bg-teal px-3.5 py-1.5 font-semibold text-accent-fg hover:opacity-90 disabled:opacity-40"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Approve for Codebook</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-ink-muted">
                No rules extracted for this lecture yet. Add timestamps in Detailed study notes or inspect the Draft &amp; Notes tab.
              </p>
            )}
          </div>
        )}

        {/* TAB 2: SEEING VS. CONFIRMING */}
        {deepTab === 'example' && activeCard && (
          <div className="space-y-3 text-sm">
            <div>
              <p className="font-mono text-xs text-ink-muted tabular-nums">
                Topic {String(activeCard.indexNumber).padStart(2, '0')} ·{' '}
                {activeCard.timestampVerified !== false && activeCard.timestamp
                  ? `${activeCard.timestamp}${activeCard.endTimestamp ? `–${activeCard.endTimestamp}` : ''}`
                  : 'Timestamp unverified'}
              </p>
              <h3 className="mt-1 font-display text-lg font-semibold text-ink">
                {activeCard.title}
              </h3>
            </div>

            <div className="rounded border border-ivory-line bg-ivory p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink">
                1. What is visible now
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {activeCard.visibleNow}
              </p>
            </div>

            <div className="rounded border border-teal/30 bg-teal-soft/45 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-teal">
                2. What still needs to happen (Confirmation)
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink">
                {activeCard.waitingFor}
              </p>
            </div>

            <div className="rounded border border-amber/35 bg-amber-soft/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-amber">
                3. What would invalidate this idea
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink">
                {activeCard.invalidation}
              </p>
            </div>

            {activeCard.moments && activeCard.moments.length > 0 && (
              <div className="rounded border border-ivory-line bg-ivory p-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Documented Teaching Moments
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeCard.moments.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onWatchExample(
                          m.timestamp,
                          m.recordingName ?? activeCard.recordingName,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-ivory-line bg-surface px-2 py-1 text-xs text-ink hover:border-teal hover:text-teal"
                    >
                      <span className="font-mono font-semibold text-teal tabular-nums">
                        {m.timestamp}
                      </span>
                      <span>{m.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeCard.watchExampleTimestamp &&
              activeCard.timestampVerified !== false && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onWatchExample(
                      activeCard.watchExampleTimestamp!,
                      activeCard.recordingName,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 text-xs font-semibold text-accent-fg hover:opacity-90"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Jump to {activeCard.watchExampleTimestamp}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {deepTab === 'example' && !activeCard && (
          <p className="text-xs text-ink-muted">
            Select a timestamped topic from {lecture.code} to inspect what is visible now vs. what still requires confirmation.
          </p>
        )}

        {/* TAB 3: TRANSLATION WORKING DRAFT, NOTES & LECTURE GLOSSARY */}
        {deepTab === 'notes' && (
          <div className="space-y-4">
            <div className="rounded border border-ivory-line bg-ivory/70 px-3 py-2 text-[11px] text-ink-muted">
              <span className="font-semibold text-ink">Original Lecture Frame: </span>
              {activeCard?.customImageName
                ? `Imported image (${activeCard.customImageName})`
                : lecture.assets.videoUrl?.startsWith('blob:')
                  ? `Local recording attached (${lecture.assets.videoName})`
                  : 'Not attached locally (import MP4 / Topic JPG to view original frame)'}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="personal-lecture-note"
                  className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  Handwritten &amp; Personal Annotations · {lecture.code}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onSavePersonalNote(lecture.lectureNumber, noteBuffer)
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal hover:underline"
                >
                  <Save className="h-3 w-3" />
                  <span>Save note</span>
                </button>
              </div>
              <textarea
                id="personal-lecture-note"
                rows={3}
                value={noteBuffer}
                onChange={(e) => {
                  setNoteBuffer(e.target.value);
                  onSavePersonalNote(lecture.lectureNumber, e.target.value);
                }}
                placeholder="Write handwritten margin notes, wick observations, or edge cases to verify..."
                className="mt-1.5 w-full rounded border border-ivory-line bg-ivory p-2.5 text-xs leading-relaxed text-ink focus:border-teal focus:outline-none"
              />
            </div>

            {/* Translation Working Draft */}
            <div className="border-t border-ivory-line pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-ink">
                    Transcript · {lecture.translationDraftTitle}
                  </span>
                  {lecture.assets.translationDraftName && (
                    <p className="font-mono text-[11px] text-ink-muted">
                      File: {lecture.assets.translationDraftName}
                    </p>
                  )}
                </div>
                <StatusLabel
                  status="translated-paraphrase"
                  customText={
                    lecture.assets.translationDraftVerified
                      ? 'Verified Transcript'
                      : 'Translated Paraphrase — Working Draft'
                  }
                />
              </div>

              <div className="mt-2 max-h-[240px] space-y-1 overflow-y-auto rounded border border-amber/30 bg-amber-soft/35 p-2.5">
                {lecture.translationLines.length > 0 ? (
                  lecture.translationLines.map((line, i) => {
                    const prevPart = i > 0 ? lecture.translationLines[i - 1]?.partLabel : undefined;
                    const showPartHeader = Boolean(line.partLabel && line.partLabel !== prevPart);
                    return (
                      <div key={`${line.partLabel ?? ''}-${line.timestamp}-${i}`}>
                        {showPartHeader && (
                          <div className="mt-2 mb-1 rounded border border-teal/30 bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-teal first:mt-0">
                            {line.partLabel}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => onWatchExample(line.timestamp, line.recordingName)}
                          className="flex w-full items-start gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-surface/80"
                        >
                          <span className="shrink-0 font-mono text-[11px] font-semibold text-teal tabular-nums">
                            {line.timestamp}
                          </span>
                          <span className="leading-snug text-ink">{line.text}</span>
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-ink-muted">
                    No translation draft lines loaded for {lecture.code}.
                  </p>
                )}
              </div>
            </div>

            {/* Detailed Study Notes */}
            {lecture.detailedNotesRaw && (
              <div className="border-t border-ivory-line pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Translated Detailed English Study Notes ({lecture.code})
                </p>
                <pre className="mt-1.5 max-h-[180px] overflow-y-auto whitespace-pre-wrap rounded border border-ivory-line bg-ivory p-2.5 font-sans text-xs leading-relaxed text-ink">
                  {lecture.detailedNotesRaw}
                </pre>
              </div>
            )}

            {/* Lecture-scoped Glossary Links */}
            {lectureGlossary.length > 0 && (
              <div className="border-t border-ivory-line pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {lecture.code} Glossary Terms ({lectureGlossary.length})
                </p>
                <ul className="mt-2 space-y-2">
                  {lectureGlossary.map((term) => (
                    <li
                      key={term.id}
                      className="rounded border border-ivory-line bg-ivory p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">
                          {term.term}
                        </span>
                        <button
                          type="button"
                          onClick={() => onWatchExample(term.timestamp)}
                          className="font-mono text-[11px] text-teal hover:underline tabular-nums"
                        >
                          {term.timestamp}
                        </button>
                      </div>
                      <p className="mt-1 leading-relaxed text-ink-muted">
                        {term.definition}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
