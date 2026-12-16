import { type KeyboardEvent, type RefObject, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Crosshair,
  EyeOff,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Maximize2,
  MessageSquare,
  MinusCircle,
  Play,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  CandlePoint,
  LectureRecord,
  MarkingPointSlot,
  PointMarking,
  ReplayQuizSpec,
  TopicCard,
} from '../types/study';
import { formatTimestamp, parseTimestampSeconds } from '../utils/studyLogic';
import { CandlestickDiagram } from './CandlestickDiagram';
import { SideBySideComparison } from './SideBySideComparison';
import { StillFrameMarker } from './StillFrameMarker';

interface MediaStageProps {
  lecture: LectureRecord;
  activeCard: TopicCard | undefined;
  videoRef: RefObject<HTMLVideoElement | null>;
  currentTimeSeconds: number;
  activeRecordingName?: string;
  personalNote?: string;
  onSelectRecording?: (recordingName: string) => void;
  videoRevealRequestNonce: number;
  onTimeUpdate: (seconds: number) => void;
  onDurationDetected: (
    lectureNumber: number,
    durationSeconds: number,
    recordingName?: string,
  ) => void;
  onWatchExample: (timestamp: string, recordingName?: string, cardId?: string) => void;
  onStartQuiz: (quiz: ReplayQuizSpec) => void;
  onSelectCard: (cardId: string, timestamp: string) => void;
  onAskAboutChart?: () => void;
  activeQuiz: ReplayQuizSpec | null;
  quizRevealed: boolean;
  onOpenLightbox: (mode: 'diagram' | 'pdf') => void;
  onOpenImageItem?: (img: { name: string; url: string }) => void;
  onVideoReady?: (video: HTMLVideoElement) => void;
  markingActive?: boolean;
  markingRevealed?: boolean;
  markingSurfaceMode?: 'diagram' | 'still-frame';
  markingDecisionTimestamp?: string;
  markingIsDemoFixture?: boolean;
  markingActiveSlot?: MarkingPointSlot;
  markingUserMarks?: Record<MarkingPointSlot, PointMarking>;
  markingBotMarks?: Partial<Record<MarkingPointSlot, PointMarking | null>>;
  markingTeacherMarks?: Partial<Record<MarkingPointSlot, PointMarking | null>>;
  markingFocusedCandleIdx?: number | null;
  markingStillFrameUrl?: string;
  markingStillFrameLabel?: string;
  onStartMarkingCheck?: () => void;
  onMarkingFocusCandleChange?: (idx: number) => void;
  onMarkingSelectCandle?: (candle: CandlePoint, idx: number) => void;
  onMarkingDiagramKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  onMarkingPlaceCoordinate?: (slot: MarkingPointSlot, xPct: number, yPct: number) => void;
  onMarkingStillKeyCommand?: (
    e: KeyboardEvent<HTMLDivElement>,
    cursor: { xPct: number; yPct: number },
  ) => void;
}

export function MediaStage({
  lecture,
  activeCard,
  videoRef,
  currentTimeSeconds,
  activeRecordingName,
  personalNote,
  onSelectRecording,
  videoRevealRequestNonce,
  onTimeUpdate,
  onDurationDetected,
  onWatchExample,
  onStartQuiz,
  onSelectCard,
  onAskAboutChart,
  activeQuiz,
  quizRevealed,
  onOpenLightbox,
  onOpenImageItem,
  onVideoReady,
  markingActive = false,
  markingRevealed = false,
  markingSurfaceMode = 'diagram',
  markingDecisionTimestamp = '00:00',
  markingIsDemoFixture = false,
  markingActiveSlot = '1',
  markingUserMarks,
  markingBotMarks,
  markingTeacherMarks,
  markingFocusedCandleIdx = null,
  markingStillFrameUrl,
  markingStillFrameLabel = 'Paused video still frame',
  onStartMarkingCheck,
  onMarkingFocusCandleChange,
  onMarkingSelectCandle,
  onMarkingDiagramKeyDown,
  onMarkingPlaceCoordinate,
  onMarkingStillKeyCommand,
}: MediaStageProps) {
  const [stageTab, setStageTab] = useState<'both' | 'diagram' | 'video'>('both');
  const [videoLoadError, setVideoLoadError] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const quizMasked = Boolean(activeQuiz && !quizRevealed);
  const markingMasked = Boolean(markingActive && !markingRevealed);
  const anyMasked = quizMasked || markingMasked;
  const reloadStatus = lecture.assets.reloadVerification;
  const fileAudit = lecture.assets.fileAudit ?? [];
  const acceptedAuditCount = fileAudit.filter((a) => a.disposition === 'recognized').length;
  const skippedAuditCount = fileAudit.filter((a) => a.disposition === 'skipped').length;
  const rejectedAuditCount = fileAudit.filter((a) => a.disposition === 'rejected').length;

  const recordings =
    lecture.assets.recordings && lecture.assets.recordings.length > 0
      ? lecture.assets.recordings
      : lecture.assets.videoUrl && lecture.assets.videoName
        ? [
            {
              id: `L${String(lecture.lectureNumber).padStart(2, '0')}-REC-1`,
              name: lecture.assets.videoName,
              url: lecture.assets.videoUrl,
              durationSeconds: lecture.durationSeconds,
              durationLabel: lecture.durationLabel,
            },
          ]
        : [];
  const activeRecording =
    recordings.find((r) => r.name === activeRecordingName) ?? recordings[0];
  const activeVideoUrl = activeRecording ? activeRecording.url : lecture.assets.videoUrl;
  const activeDurationLabel = activeRecording?.durationLabel ?? lecture.durationLabel;
  const hasAttachedVideo = Boolean(activeVideoUrl && !videoLoadError);
  const hasOriginalFrame = Boolean(hasAttachedVideo || activeCard?.customImageUrl);
  const originalFrameLabel =
    [
      hasAttachedVideo ? activeRecording?.name || lecture.assets.videoName : undefined,
      activeCard?.customImageName,
    ]
      .filter(Boolean)
      .join(' · ') || undefined;

  useEffect(() => {
    setVideoLoadError(false);
  }, [activeVideoUrl]);

  // When Watch example / Test yourself / Check the marking / clip jump is triggered,
  // make sure both video and diagram/marking canvas are visible.
  useEffect(() => {
    if (videoRevealRequestNonce > 0) {
      setStageTab((prev) => (prev === 'diagram' || prev === 'video' ? 'both' : prev));
    }
  }, [videoRevealRequestNonce]);

  useEffect(() => {
    if (markingActive) {
      setStageTab((prev) => (prev === 'video' ? 'both' : prev));
    }
  }, [markingActive]);

  // Self-contained: NEVER fall back to global '15:33' or synthesize '00:00' for unverified cards
  const watchTs =
    activeCard && activeCard.timestampVerified !== false
      ? activeCard.watchExampleTimestamp
      : undefined;
  const cardQuiz = activeCard?.quiz;

  const hasDiagramOrImage = Boolean(
    activeCard &&
      (activeCard.customImageUrl ||
        activeCard.comparisonExamples ||
        activeCard.diagram.candles.length > 0),
  );
  const canCheckMarking =
    lecture.lectureNumber === 3 &&
    lecture.status === 'imported' &&
    Boolean(onStartMarkingCheck) &&
    Boolean(activeCard || lecture.assets.videoUrl);

  const recognition = lecture.assets.recognition ?? {
    video: lecture.assets.videoUrl ? ('present' as const) : ('missing' as const),
    detailedNotes: lecture.detailedNotesRaw.trim()
      ? ('present' as const)
      : ('missing' as const),
    translationDraft:
      lecture.translationLines.length > 0
        ? ('present' as const)
        : ('missing' as const),
    topicImages:
      lecture.assets.topicImages.length > 0
        ? ('present' as const)
        : ('missing-optional' as const),
    pdfGuide: lecture.assets.pdfUrl
      ? ('present' as const)
      : ('missing-optional' as const),
    studyIndex: lecture.assets.studyIndexName
      ? ('present' as const)
      : ('missing-optional' as const),
  };

  // Unified clip strip across all 18 lectures built strictly from this lecture's own verified moments & topic cards
  const clipItems = (() => {
    const byKey = new Map<
      string,
      { label: string; ts: string; cardId?: string; recordingName?: string; sec: number }
    >();

    for (const m of lecture.moments ?? []) {
      if (m.timestampVerified === false || !m.timestamp) continue;
      const sec = parseTimestampSeconds(m.timestamp);
      const key = `${m.recordingName ?? ''}:${sec}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          label: `${m.recordingName && recordings.length > 1 ? `${m.recordingName} · ` : ''}${m.timestamp} ${m.label}`,
          ts: m.timestamp,
          cardId: m.parentTopicId,
          recordingName: m.recordingName,
          sec,
        });
      }
    }

    for (const m of activeCard?.moments ?? []) {
      if (m.timestampVerified === false || !m.timestamp) continue;
      const sec = parseTimestampSeconds(m.timestamp);
      const rec = m.recordingName ?? activeCard?.recordingName;
      const key = `${rec ?? ''}:${sec}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          label: `${rec && recordings.length > 1 ? `${rec} · ` : ''}${m.timestamp} ${m.label}`,
          ts: m.timestamp,
          cardId: activeCard?.id,
          recordingName: rec,
          sec,
        });
      }
    }

    for (const c of lecture.topicCards) {
      if (c.timestampVerified === false || !c.watchExampleTimestamp) continue;
      const sec = parseTimestampSeconds(c.watchExampleTimestamp);
      const key = `${c.recordingName ?? ''}:${sec}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          label: `${c.recordingName && recordings.length > 1 ? `${c.recordingName} · ` : ''}${c.timestamp} ${c.title}`,
          ts: c.watchExampleTimestamp,
          cardId: c.id,
          recordingName: c.recordingName,
          sec,
        });
      }
    }

    return Array.from(byKey.values()).sort((a, b) => a.sec - b.sec);
  })();

  const handleOpenWatchExample = (ts: string, recName?: string, cardId?: string) => {
    if (stageTab === 'diagram') {
      setStageTab('both');
    }
    onWatchExample(ts, recName, cardId);
  };

  const handleOpenQuiz = (quiz: ReplayQuizSpec) => {
    if (stageTab === 'diagram') {
      setStageTab('both');
    }
    onStartQuiz(quiz);
  };

  return (
    <section
      aria-label="Video and Chart Stage"
      className="flex flex-col overflow-hidden rounded-lg border border-charcoal-soft bg-charcoal text-[#f2ede4]"
    >
      {/* Charcoal Stage Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-[#57c2b3] tabular-nums">
            {lecture.code}
          </span>
          <span className="text-xs text-[#9aa3ad]">·</span>
          <span className="text-xs font-medium text-[#e8eaed]">
            {activeCard ? activeCard.title : lecture.title}
          </span>
          {activeRecording && recordings.length > 1 && (
            <>
              <span className="text-xs text-[#9aa3ad]">·</span>
              <span className="font-mono text-[11px] text-[#57c2b3]">
                {activeRecording.name}
              </span>
            </>
          )}
          <span className="text-xs text-[#9aa3ad]">·</span>
          <span className="font-mono text-xs text-[#cbd2d9] tabular-nums">
            Player {formatTimestamp(currentTimeSeconds)}
            {activeDurationLabel ? ` / ${activeDurationLabel}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="mr-1 inline-flex rounded border border-white/15 bg-charcoal-deep p-0.5 text-[11px]">
            {(['both', 'diagram', 'video'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStageTab(tab)}
                className={`rounded px-2 py-1 font-medium capitalize transition-colors ${
                  stageTab === tab
                    ? 'bg-white/15 text-white'
                    : 'text-[#9aa3ad] hover:text-white'
                }`}
              >
                {tab === 'both' ? 'Chart + Video' : tab}
              </button>
            ))}
          </div>

          {watchTs && (
            <button
              type="button"
              onClick={() =>
                handleOpenWatchExample(watchTs, activeCard?.recordingName)
              }
              className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 text-xs font-semibold text-accent-fg whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Watch example ({watchTs})</span>
            </button>
          )}

          {cardQuiz && (
            <button
              type="button"
              onClick={() => handleOpenQuiz(cardQuiz)}
              className="inline-flex items-center gap-1.5 rounded border border-[#eba24b]/60 bg-[#eba24b]/15 px-3 py-1.5 text-xs font-semibold text-[#f6c47e] whitespace-nowrap shrink-0 transition-colors hover:bg-[#eba24b]/25"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Test yourself ({cardQuiz.pauseTimestamp})</span>
            </button>
          )}

          {canCheckMarking && (
            <button
              type="button"
              onClick={() => {
                setStageTab('both');
                onStartMarkingCheck?.();
              }}
              className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                markingActive
                  ? 'border-[#57c2b3] bg-[#57c2b3]/20 text-white'
                  : 'border-[#57c2b3]/60 bg-charcoal-deep text-[#57c2b3] hover:bg-[#57c2b3]/15 hover:text-white'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Check the marking</span>
            </button>
          )}

          {onAskAboutChart && (
            <button
              type="button"
              onClick={onAskAboutChart}
              className="inline-flex items-center gap-1.5 rounded border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:border-[#57c2b3] hover:bg-[#57c2b3]/20"
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#57c2b3]" aria-hidden="true" />
              <span>Ask about this chart</span>
            </button>
          )}
        </div>
      </div>

      {/* Video Player inside Charcoal Bezel */}
      {stageTab !== 'diagram' && (
        <div className="border-b border-white/10 bg-black">
          {recordings.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-charcoal-deep px-4 py-2 text-[11px]">
              <span className="font-semibold uppercase tracking-[0.06em] text-[#9aa3ad]">
                Recordings ({recordings.length}):
              </span>
              {recordings.map((rec) => {
                const isSelected = rec.name === activeRecording?.name;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => onSelectRecording?.(rec.name)}
                    className={`rounded border px-2.5 py-1 font-mono text-[11px] whitespace-nowrap transition-colors ${
                      isSelected
                        ? 'border-[#57c2b3] bg-[#57c2b3]/20 font-semibold text-white'
                        : 'border-white/15 bg-charcoal text-[#cbd2d9] hover:border-white/30'
                    }`}
                  >
                    {rec.name}
                    {rec.durationLabel ? ` (${rec.durationLabel})` : ''}
                  </button>
                );
              })}
            </div>
          )}

          {activeVideoUrl && !videoLoadError ? (
            <video
              ref={videoRef}
              key={JSON.stringify([lecture.lectureNumber,activeRecording?.name,activeVideoUrl])}
              data-lecture={lecture.lectureNumber}
              data-recording={activeRecording?.name}
              src={activeVideoUrl}
              controls
              preload="metadata"
              onLoadedMetadata={(e) => {
                if (e.currentTarget !== videoRef.current) return;
                setVideoLoadError(false);
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  onDurationDetected(
                    lecture.lectureNumber,
                    dur,
                    activeRecording?.name,
                  );
                }
                onVideoReady?.(e.currentTarget);
              }}
              onError={(e) => { if (e.currentTarget === videoRef.current) setVideoLoadError(true); }}
              onTimeUpdate={(e) => {
                if (e.currentTarget === videoRef.current && !e.currentTarget.seeking) {
                  onTimeUpdate(Math.floor(e.currentTarget.currentTime));
                }
              }}
              className="max-h-[300px] w-full bg-black object-contain"
            />
          ) : (
            <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 px-6 py-8 text-center">
              <p className="text-sm font-medium text-[#e8eaed]">
                {videoLoadError
                  ? `Local recording not attached in this browser for ${lecture.code}${activeRecording?.name ? ` (${activeRecording.name})` : ''}.`
                  : `No video file loaded for ${lecture.code}.`}
              </p>
              <p className="max-w-md text-xs text-[#9aa3ad]">
                Use “Import lecture folder” to attach your local MP4 recording. Files stay on your device.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Diagram / Picture Card / Timestamped Topics Area */}
      {stageTab !== 'video' && (
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-charcoal px-4 py-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-white">
                {activeCard
                  ? `${hasDiagramOrImage ? 'Pattern' : 'Topic'} ${String(activeCard.indexNumber).padStart(2, '0')} / ${String(activeCard.totalInLecture).padStart(2, '0')} · ${activeCard.title}`
                  : lecture.status === 'imported'
                    ? `${lecture.code} · Study Materials`
                    : `${lecture.code} · Pending`}
              </span>
              {anyMasked && activeCard?.customImageUrl && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#f3b664]">
                  <EyeOff className="h-3 w-3" />
                  Annotated image hidden before reveal
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lecture.status === 'imported' && (
                <button
                  type="button"
                  onClick={() => setReceiptOpen((v) => !v)}
                  aria-expanded={receiptOpen}
                  className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    reloadStatus && !reloadStatus.allSavedFilesOpenable
                      ? 'border-[#eba24b]/60 bg-[#eba24b]/15 text-[#f6c47e]'
                      : receiptOpen
                        ? 'border-[#57c2b3] bg-[#57c2b3]/20 text-white'
                        : 'border-white/20 text-[#e8eaed] hover:bg-white/10'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Import receipt
                    {fileAudit.length > 0 ? ` (${acceptedAuditCount}/${fileAudit.length})` : ''}
                  </span>
                </button>
              )}

              {lecture.assets.pdfUrl && !anyMasked && (
                <button
                  type="button"
                  onClick={() => onOpenLightbox('pdf')}
                  className="inline-flex items-center gap-1 rounded border border-white/20 px-2.5 py-1 text-xs font-medium text-[#e8eaed] hover:bg-white/10"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Illustrated PDF</span>
                </button>
              )}

              {hasDiagramOrImage && !(markingActive && markingSurfaceMode === 'still-frame') && (
                <button
                  type="button"
                  onClick={() => onOpenLightbox('diagram')}
                  className="inline-flex items-center gap-1 rounded border border-white/20 px-2.5 py-1 text-xs font-medium text-[#e8eaed] hover:bg-white/10"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Full screen</span>
                </button>
              )}
            </div>
          </div>

          {/* Expandable Per-Lecture Import Receipt & Reload Verification */}
          {lecture.status === 'imported' &&
            (receiptOpen || (reloadStatus && !reloadStatus.allSavedFilesOpenable)) && (
              <div
                aria-label={`${lecture.code} Import Receipt and Reload Check`}
                className="border-b border-white/10 bg-charcoal-deep px-4 py-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {reloadStatus && !reloadStatus.allSavedFilesOpenable ? (
                      <AlertTriangle className="h-4 w-4 text-[#f3b664]" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-[#57c2b3]" />
                    )}
                    <span className="font-semibold text-white">
                      {lecture.code} Import Receipt &amp; Reload Verification
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#cbd2d9] tabular-nums">
                    Transcript: {lecture.assets.translationDraftName ?? 'None'} · Images saved:{' '}
                    {lecture.assets.topicImages.length}
                    {fileAudit.length > 0
                      ? ` · Accepted ${acceptedAuditCount} · Skipped ${skippedAuditCount} · Rejected ${rejectedAuditCount}`
                      : ''}
                  </span>
                </div>

                {reloadStatus && (
                  <p
                    className={`mt-1.5 text-[11px] ${
                      reloadStatus.allSavedFilesOpenable
                        ? 'text-[#57c2b3]'
                        : 'text-[#f6c47e]'
                    }`}
                  >
                    {reloadStatus.note} (Videos {reloadStatus.verifiedVideoCount}/{reloadStatus.expectedVideoCount}, Images {reloadStatus.verifiedImageCount}/{reloadStatus.expectedImageCount}
                    {reloadStatus.expectedPdf
                      ? `, PDF ${reloadStatus.verifiedPdf ? '1/1' : '0/1'}`
                      : ''}
                    )
                  </p>
                )}

                {fileAudit.length > 0 ? (
                  <ul className="mt-2.5 max-h-40 space-y-1 overflow-y-auto pr-1">
                    {fileAudit.map((entry, idx) => (
                      <li
                        key={`${entry.relativePath}-${idx}`}
                        className="flex items-start gap-2 rounded border border-white/10 bg-charcoal px-2.5 py-1.5"
                      >
                        {entry.disposition === 'recognized' ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#57c2b3]" />
                        ) : entry.disposition === 'skipped' ? (
                          <MinusCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f3b664]" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f28b82]" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate font-mono text-[11px] font-semibold text-white">
                              {entry.fileName}
                            </span>
                            <span className="font-mono text-[10px] uppercase text-[#cbd2d9]">
                              {entry.disposition} · {entry.assignedRole}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#9aa3ad]">{entry.reason}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[11px] text-[#9aa3ad]">
                    Summary: {lecture.assets.sourceLabel} · Notes:{' '}
                    {lecture.assets.detailedNotesName ?? 'None'} · Transcript:{' '}
                    {lecture.assets.translationDraftName ?? 'None'} · Images:{' '}
                    {lecture.assets.topicImages.length}
                  </p>
                )}
              </div>
            )}

          {lecture.status === 'pending' ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 bg-charcoal-deep px-6 py-10 text-center">
              <p className="text-sm font-medium text-[#e8eaed]">
                {lecture.code} — Pending
              </p>
              <p className="max-w-md text-xs text-[#9aa3ad]">
                Import your local folder with the MP4 and study notes (topic JPGs and PDF guide are optional) to open this lecture for study.
              </p>
            </div>
          ) : markingActive && markingSurfaceMode === 'still-frame' && markingUserMarks && onMarkingPlaceCoordinate && onMarkingStillKeyCommand ? (
            <StillFrameMarker
              frameDataUrl={markingStillFrameUrl}
              frameLabel={markingStillFrameLabel}
              decisionTimestamp={markingDecisionTimestamp}
              activeSlot={markingActiveSlot}
              markingRevealed={markingRevealed}
              userMarks={markingUserMarks}
              botMarks={markingBotMarks}
              teacherMarks={markingTeacherMarks}
              onPlaceCoordinate={onMarkingPlaceCoordinate}
              onKeyCommand={onMarkingStillKeyCommand}
            />
          ) : hasDiagramOrImage && activeCard ? (
            <div>
              {!anyMasked && !markingActive && activeCard.comparisonExamples ? (
                <SideBySideComparison
                  comparison={activeCard.comparisonExamples}
                  hasOriginalFrame={hasOriginalFrame}
                  originalFrameLabel={originalFrameLabel}
                  originalImageUrl={activeCard.customImageUrl}
                  originalImageName={activeCard.customImageName}
                  personalNote={personalNote}
                  onWatchExample={(ts) =>
                    handleOpenWatchExample(ts, activeCard.recordingName)
                  }
                />
              ) : (
                <CandlestickDiagram
                  diagram={activeCard.diagram}
                  customImageUrl={activeCard.customImageUrl}
                  customImageName={activeCard.customImageName}
                  quizMasked={quizMasked}
                  markingMode={markingActive}
                  markingRevealed={markingRevealed}
                  isDemoFixture={markingIsDemoFixture}
                  focusedCandleIdx={markingFocusedCandleIdx}
                  onFocusedCandleChange={onMarkingFocusCandleChange}
                  onSelectCandle={onMarkingSelectCandle}
                  userMarks={markingUserMarks}
                  botMarks={markingBotMarks}
                  teacherMarks={markingTeacherMarks}
                  onDiagramKeyDown={onMarkingDiagramKeyDown}
                />
              )}
              {activeCard.moments && activeCard.moments.length > 0 && !anyMasked && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 bg-charcoal-deep px-4 py-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#9aa3ad]">
                    Study moments:
                  </span>
                  {activeCard.moments.map((moment) => (
                    <button
                      key={moment.id}
                      type="button"
                      disabled={moment.timestampVerified === false}
                      onClick={() => handleOpenWatchExample(moment.timestamp, moment.recordingName ?? activeCard.recordingName)}
                      className="inline-flex items-center gap-1 rounded border border-white/15 bg-charcoal px-2 py-0.5 text-[11px] text-[#e8eaed] hover:border-[#57c2b3] hover:text-white"
                    >
                      <span className="font-mono text-[#57c2b3] tabular-nums">
                        {moment.timestamp}
                      </span>
                      <span>{moment.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Imported lecture with video/notes and no picture cards/JPGs: show Timestamped Topic List + File Recognition Status */
            <div className="space-y-4 bg-charcoal-deep p-4 sm:p-5">
              {/* File Recognition Status */}
              <div className="rounded border border-white/10 bg-charcoal px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9aa3ad]">
                  Imported Files Recognized ({lecture.code})
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  {[
                    {
                      label: 'Video (MP4)',
                      present: recognition.video === 'present',
                      detail: lecture.assets.videoName ?? 'Missing',
                    },
                    {
                      label: 'Detailed study notes',
                      present: recognition.detailedNotes === 'present',
                      detail: lecture.assets.detailedNotesName ?? 'Missing',
                    },
                    {
                      label: 'Translation draft',
                      present: recognition.translationDraft === 'present',
                      detail: lecture.assets.translationDraftName ?? 'Missing',
                    },
                    {
                      label: 'Topic JPGs (optional)',
                      present: recognition.topicImages === 'present',
                      detail:
                        lecture.assets.topicImages.length > 0
                          ? `${lecture.assets.topicImages.length} file(s)`
                          : 'Not included',
                    },
                    {
                      label: 'Illustrated PDF (optional)',
                      present: recognition.pdfGuide === 'present',
                      detail: lecture.assets.pdfName ?? 'Not included',
                    },
                    {
                      label: 'Study index (optional)',
                      present: recognition.studyIndex === 'present',
                      detail: lecture.assets.studyIndexName ?? 'Not included',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-start gap-2 rounded border border-white/10 bg-charcoal-deep/60 px-2.5 py-1.5"
                    >
                      {item.present ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#57c2b3]" />
                      ) : (
                        <MinusCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9aa3ad]" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-[#e8eaed]">{item.label}</p>
                        <p className="truncate font-mono text-[11px] text-[#9aa3ad]">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Timestamped Topic List built from Detailed Notes & Translation Draft */}
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#cbd2d9]">
                    Timestamped Topics from Study Notes &amp; Working Draft
                  </h3>
                  <span className="font-mono text-[11px] text-[#9aa3ad] tabular-nums">
                    {lecture.topicCards.length} topic(s)
                  </span>
                </div>

                {lecture.topicCards.length > 0 ? (
                  <ul className="mt-2.5 space-y-2">
                    {lecture.topicCards.map((card) => {
                      const isSelected = card.id === activeCard?.id;
                      const isVerifiedTs =
                        card.timestampVerified !== false && Boolean(card.timestamp);
                      const rangeLabel = isVerifiedTs
                        ? card.endTimestamp
                          ? `${card.timestamp}–${card.endTimestamp}`
                          : card.timestamp
                        : 'Timestamp unverified';
                      return (
                        <li
                          key={card.id}
                          className={`rounded border p-3 transition-colors ${
                            isSelected
                              ? 'border-[#57c2b3] bg-charcoal'
                              : 'border-white/10 bg-charcoal/60 hover:border-white/25'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectCard(card.id, card.timestamp)}
                              className="text-left text-sm font-semibold text-white hover:text-[#57c2b3]"
                            >
                              <span
                                className={`mr-2 font-mono text-xs tabular-nums ${
                                  isVerifiedTs ? 'text-[#57c2b3]' : 'text-[#f3b664]'
                                }`}
                              >
                                {rangeLabel}
                              </span>
                              <span>{card.title}</span>
                            </button>
                            {isVerifiedTs && card.watchExampleTimestamp && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleOpenWatchExample(
                                    card.watchExampleTimestamp!,
                                    card.recordingName,
                                    card.id,
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded bg-teal px-2.5 py-1 text-[11px] font-semibold text-accent-fg hover:opacity-90"
                              >
                                <Play className="h-3 w-3" />
                                <span>
                                  Watch example ({card.watchExampleTimestamp})
                                </span>
                              </button>
                            )}
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-[#cbd2d9]">
                            {card.shortExplanation}
                          </p>
                          {card.moments && card.moments.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#9aa3ad]">
                                Moments:
                              </span>
                              {card.moments.map((moment) => (
                                <button
                                  key={moment.id}
                                  type="button"
                                  disabled={moment.timestampVerified === false}
                                  onClick={() => {
                                    handleOpenWatchExample(
                                      moment.timestamp,
                                      moment.recordingName ?? card.recordingName,
                                      card.id,
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-white/15 bg-charcoal-deep px-2 py-0.5 text-[11px] text-[#e8eaed] hover:border-[#57c2b3] hover:text-white"
                                >
                                  <span className="font-mono text-[#57c2b3] tabular-nums">
                                    {moment.timestamp}
                                  </span>
                                  <span>{moment.label}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-[#9aa3ad]">
                    Video is loaded. Add timestamps in Detailed study notes or inspect the Translation draft lines on the right to jump to moments in the video.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Clickable Saved Images / Fib Reference Frames Strip */}
          {lecture.status === 'imported' &&
            lecture.assets.topicImages.length > 0 &&
            !anyMasked && (
              <div className="border-t border-white/10 bg-charcoal-deep px-4 py-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-[0.06em] text-[#9aa3ad]">
                    <ImageIcon className="h-3.5 w-3.5 text-[#57c2b3]" />
                    <span>
                      Saved Lecture Images ({lecture.assets.topicImages.length})
                    </span>
                  </span>
                  <span className="text-[10px] text-[#9aa3ad]">
                    Click any frame to open in viewer
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {lecture.assets.topicImages.map((img) => (
                    <button
                      key={img.name}
                      type="button"
                      disabled={!img.url}
                      onClick={() => onOpenImageItem?.({ name: img.name, url: img.url })}
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                        activeCard?.customImageName === img.name
                          ? 'border-[#57c2b3] bg-[#57c2b3]/20 text-white'
                          : img.url
                            ? 'border-white/15 bg-charcoal text-[#e8eaed] hover:border-[#57c2b3] hover:text-white'
                            : 'border-white/10 bg-charcoal text-[#9aa3ad] opacity-60'
                      }`}
                    >
                      <ImageIcon className="h-3 w-3 text-[#57c2b3]" />
                      <span>{img.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

          {/* Lecture-scoped timestamp jump strip (only this lecture's own timestamps) */}
          {lecture.status === 'imported' && clipItems.length > 0 && !anyMasked && (
            <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-charcoal px-4 py-2 text-[11px] text-[#cbd2d9]">
              <span className="font-semibold uppercase tracking-[0.06em] text-[#9aa3ad]">
                Jump clip:
              </span>
              {clipItems.map((clip) => (
                <button
                  key={`${clip.recordingName ?? ''}-${clip.ts}-${clip.label}`}
                  type="button"
                  onClick={() =>
                    handleOpenWatchExample(clip.ts, clip.recordingName, clip.cardId)
                  }
                  className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-0.5 font-mono tabular-nums hover:border-[#57c2b3] hover:text-white"
                >
                  <RotateCcw className="h-2.5 w-2.5 text-[#57c2b3]" />
                  <span>{clip.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
