import { type KeyboardEvent, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Clock,
  Crosshair,
  Download,
  ExternalLink,
  FolderInput,
  Home,
  Layers,
  MessageSquare,
  Moon,
  Search,
  Sun,
} from 'lucide-react';
import { AskCourseView } from './components/AskCourseView';
import { ChartLightbox } from './components/ChartLightbox';
import { ChartMomentsView } from './components/ChartMomentsView';
import { CodebookExportModal } from './components/CodebookExportModal';
import { FolderImportModal, type ImportTargetMode } from './components/FolderImportModal';
import { GlossarySearchView } from './components/GlossarySearchView';
import { HomeOverview } from './components/HomeOverview';
import { LectureRail } from './components/LectureRail';
import { MarketSessionsView } from './components/MarketSessionsView';
import { MarkingCheckPanel } from './components/MarkingCheckPanel';
import { MediaStage } from './components/MediaStage';
import { OpenQuestionsView } from './components/OpenQuestionsView';
import { ReplayQuizPanel } from './components/ReplayQuizPanel';
import { RuleExercisePanel } from './components/RuleExercisePanel';
import {
  createInitialStudyDeskState,
  LECTURE_03_TRANSLATION_URL,
} from './data/courseSeed';
import type {
  DeepLinkTarget,
  ImportedChartMomentRecord,
} from './types/exchange';
import type {
  CandlePoint,
  ClassifiedFolderImport,
  MarkingAttempt,
  MarkingPointSlot,
  PointMarking,
  ReferenceCollectionFileRecord,
  ReferenceCollectionId,
  ReplayQuizSpec,
  SearchResultItem,
  StudyDeskState,
  StudyRule,
  TopicCard,
  TutorCitation,
  TutorQuestionSuggestion,
  TutorTurn,
  WorkspaceView,
} from './types/study';
import {
  analyzeTeachingSessionChanges,
  parseTradyDeepLink,
  publishCoursePackV1,
  saveChartMomentDisagreementToOpenQuestion,
  validateAndImportChartMomentV1,
} from './utils/exchangeLogic';
import {
  loadAllPersistedMediaFromIndexedDb,
  loadAllPersistedReferenceMediaFromIndexedDb,
  saveLectureMediaToIndexedDb,
  saveReferenceCollectionMediaToIndexedDb,
} from './utils/mediaStorage';
import {
  buildAskCourseSourceAudit,
  buildFallbackTutorAnswer,
  formatCitationTimestampLabel,
  inspectCourseCoverage,
  resolveTargetCardForCitation,
  retrieveCourseEvidence,
  saveTutorOpenQuestionToState,
} from './utils/courseTutorLogic';
import {
  buildVerifiedTeacher123Reference,
  captureVideoStillFrame,
  createEmptyUserMarks,
  createOpenQuestionFromMarking,
  evaluateBot123Marking,
  findFirstMarkingDisagreement,
  getDiagramVisibleCandles,
  getMarkingDecisionTimestamp,
  getReferenceKeyVersion,
  isDemonstrationFixtureCard,
  saveMarkingAttemptToState,
  verifyTeacher123ClipEvidence,
} from './utils/markingLogic';
import {
  applyImportedFolderToLecture,
  applyImportedReferenceCollection,
  approveRuleInState,
  calculateStudyProgress,
  formatTimestamp,
  mergePersistedState,
  parseTimestampSeconds,
  resolveStudyLink,
  parseTranslationDraftLines,
  resolveOpenQuestionInState,
  serializeStudyState,
  updateRuleInState,
  verifyLectureMediaAfterReload,
  verifyReferenceCollectionsAfterReload,
} from './utils/studyLogic';

// Keep the chart engine and its controls out of the initial course download.
const ChartWorkspace = lazy(() => import('./components/ChartWorkspace')
  .then(module => ({ default: module.ChartWorkspace }))
  .catch(() => ({ default: () => (
    <div role="alert" className="p-4">
      Could not load Live Marking. Check your connection and <button className="underline" onClick={() => window.location.reload()}>reload the desk</button>.
    </div>
  ) })));

const STORAGE_KEY = 'ms-trader-study-desk-v1';
const THEME_STORAGE_KEY = 'ms-study.theme.v1';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota issues gracefully
    }
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const [state, setState] = useState<StudyDeskState>(() => {
    const seed = createInitialStudyDeskState();
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return mergePersistedState(seed, saved);
    } catch {
      return seed;
    }
  });

  const [activeQuiz, setActiveQuiz] = useState<ReplayQuizSpec | null>(null);
  const [quizRevealed, setQuizRevealed] = useState(false);
  const [markingActive, setMarkingActive] = useState(false);
  const [markingRevealed, setMarkingRevealed] = useState(false);
  const [markingSurfaceMode, setMarkingSurfaceMode] = useState<'diagram' | 'still-frame'>('diagram');
  const [markingActiveSlot, setMarkingActiveSlot] = useState<MarkingPointSlot>('1');
  const [markingUserMarks, setMarkingUserMarks] = useState<Record<MarkingPointSlot, PointMarking>>(
    () => createEmptyUserMarks(),
  );
  const [markingUndoStack, setMarkingUndoStack] = useState<
    Array<Record<MarkingPointSlot, PointMarking>>
  >([]);
  const [markingFocusedCandleIdx, setMarkingFocusedCandleIdx] = useState<number | null>(0);
  const [markingStillFrameUrl, setMarkingStillFrameUrl] = useState<string | undefined>(undefined);
  const [markingStillFrameLabel, setMarkingStillFrameLabel] = useState<string>('Paused video still frame');
  const [markingActiveAttempt, setMarkingActiveAttempt] = useState<MarkingAttempt | null>(null);
  const [videoRevealRequestNonce, setVideoRevealRequestNonce] = useState(0);
  const [tutorSubmitting, setTutorSubmitting] = useState(false);
  const [focusedTutorTurnId, setFocusedTutorTurnId] = useState<string | null>(null);
  const [returnToTutor, setReturnToTutor] = useState<{
    citationTitle: string;
    lectureCode: string;
    turnId?: string;
    originLectureNumber: number;
    originCardId: string;
    originRuleId: string;
    originRecordingName?: string;
    originVideoSeconds: number;
    originStudyMode: 'deep-study' | 'quick-review';
  } | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    open: boolean;
    mode: 'diagram' | 'pdf';
    overrideTitle?: string;
    overrideTimestamp?: string;
    overrideImageUrl?: string;
    overrideImageName?: string;
    overridePdfUrl?: string;
  }>({ open: false, mode: 'diagram' });
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDefaultTarget, setImportDefaultTarget] = useState<ImportTargetMode>('lecture');
  const [deepLinkOrigin, setDeepLinkOrigin] = useState<{
    fromLabel: string;
    lectureCode: string;
    recordingName?: string;
    timestampLabel: string;
    returnUrl?: string;
    returnToView?: WorkspaceView;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pendingSeekRef = useRef<{ seconds: number; autoPlay: boolean; lecture?: number; recording?: string } | null>(
    null,
  );
  const lastVideoSecondsRef = useRef<number>(state.progress.lastVideoSeconds);
  lastVideoSecondsRef.current = state.progress.lastVideoSeconds;

  // Persist structured study state to localStorage (media blobs persist separately in IndexedDB)
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, serializeStudyState(state));
    } catch {
      // Ignore storage quota issues gracefully
    }
  }, [state]);

  // Hydrate locally imported media files (MP4, PDF, nested JPGs, and Reference Sets) from IndexedDB across page reload and verify openability
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadAllPersistedMediaFromIndexedDb(),
      loadAllPersistedReferenceMediaFromIndexedDb(),
    ]).then(([mediaMap, refMediaMap]) => {
      if (cancelled) return;
      setState((prev) => ({
        ...prev,
        lectures: prev.lectures.map((lec) =>
          verifyLectureMediaAfterReload(lec, mediaMap.get(lec.lectureNumber)),
        ),
        referenceCollections: verifyReferenceCollectionsAfterReload(
          prev.referenceCollections,
          refMediaMap,
        ),
      }));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate full Lecture 03 machine-translated draft text from bundled asset
  useEffect(() => {
    let cancelled = false;
    fetch(LECTURE_03_TRANSLATION_URL)
      .then((res) => {
        const ct = res.headers.get('content-type')?.toLowerCase() ?? '';
        if (!res.ok || ct.includes('text/html')) return '';
        return res.text();
      })
      .then((text) => {
        if (cancelled || !text) return;
        const lines = parseTranslationDraftLines(text);
        if (lines.length === 0) return;
        setState((prev) => ({
          ...prev,
          lectures: prev.lectures.map((lec) =>
            lec.lectureNumber === 3 &&
            lec.assets.sourceLabel === 'Bundled Lecture 03 Folder'
              ? { ...lec, translationLines: lines }
              : lec,
          ),
        }));
      })
      .catch(() => {
        // Keep seeded excerpt lines if fetch unavailable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyTargetToVideo = useCallback(
    (video: HTMLVideoElement, seconds: number, autoPlay: boolean) => {
      try {
        video.currentTime = seconds;
        if (autoPlay) {
          void video.play().catch(() => {});
        } else {
          video.pause();
        }
      } catch {
        // Ignore seek errors on unbuffered streams
      }
    },
    [],
  );

  const handleVideoReady = useCallback(
    (video: HTMLVideoElement) => {
      if (video !== videoRef.current) return;
      if (pendingSeekRef.current) {
        const target = pendingSeekRef.current;
        if (target.lecture != null && (video.dataset.lecture !== String(target.lecture) ||
          (target.recording && video.dataset.recording !== target.recording))) return;
        pendingSeekRef.current = null;
        applyTargetToVideo(video, target.seconds, target.autoPlay);
        return;
      }
      const savedSec = lastVideoSecondsRef.current;
      if (savedSec > 0 && Math.abs(video.currentTime - savedSec) > 0.1) {
        try {
          video.currentTime = savedSec;
        } catch {
          // Ignore seek errors on unbuffered streams
        }
      }
    },
    [applyTargetToVideo],
  );

  const seekVideoTo = useCallback(
    (seconds: number, autoPlay: boolean, lecture?: number, recording?: string) => {
      lastVideoSecondsRef.current = seconds;
      const request = { seconds, autoPlay, lecture, recording };
      pendingSeekRef.current = request;
      setState((prev) => ({
        ...prev,
        progress: {
          ...prev.progress,
          lastVideoSeconds: seconds,
        },
      }));

      const tryAttachSeek = (attemptsLeft: number) => {
        if (pendingSeekRef.current !== request) return;
        const video = videoRef.current;
        if (!video || (lecture != null && (video.dataset.lecture !== String(lecture) ||
          (recording && video.dataset.recording !== recording)))) {
          if (attemptsLeft > 0) {
            requestAnimationFrame(() => tryAttachSeek(attemptsLeft - 1));
          }
          return;
        }

        if (video.readyState >= 1) {
          pendingSeekRef.current = null;
          applyTargetToVideo(video, seconds, autoPlay);
        }
      };

      requestAnimationFrame(() => tryAttachSeek(12));
    },
    [applyTargetToVideo],
  );

  const activeLecture = useMemo(
    () =>
      state.lectures.find(
        (l) => l.lectureNumber === state.progress.lastLectureNumber,
      ) ?? state.lectures[2],
    [state.lectures, state.progress.lastLectureNumber],
  );

  const activeRecordingName = useMemo(() => {
    const recs = activeLecture.assets.recordings ?? [];
    if (
      state.progress.lastRecordingName &&
      recs.some((r) => r.name === state.progress.lastRecordingName)
    ) {
      return state.progress.lastRecordingName;
    }
    return recs[0]?.name ?? activeLecture.assets.videoName;
  }, [
    activeLecture.assets.recordings,
    activeLecture.assets.videoName,
    state.progress.lastRecordingName,
  ]);

  const activeRecordingUrl = useMemo(() => {
    const recs = activeLecture.assets.recordings ?? [];
    const matched = recs.find((r) => r.name === activeRecordingName);
    return matched ? matched.url : activeLecture.assets.videoUrl;
  }, [activeLecture.assets.recordings, activeLecture.assets.videoUrl, activeRecordingName]);

  // Restore saved video timestamp when entering Deep Study / Quick Review or after videoUrl hydrates
  useEffect(() => {
    if (
      state.progress.lastView !== 'deep-study' &&
      state.progress.lastView !== 'quick-review'
    ) {
      return;
    }
    const video = videoRef.current;
    if (!video || video.readyState < 1) return;
    handleVideoReady(video);
  }, [
    state.progress.lastView,
    state.progress.lastLectureNumber,
    activeRecordingUrl,
    handleVideoReady,
  ]);

  const activeCard = useMemo(
    () =>
      activeLecture.topicCards.find((c) => c.id === state.progress.lastCardId) ??
      activeLecture.topicCards[0],
    [activeLecture.topicCards, state.progress.lastCardId],
  );

  const lectureRules = useMemo(
    () =>
      state.rules.filter(
        (r) => r.lectureNumber === activeLecture.lectureNumber,
      ),
    [state.rules, activeLecture.lectureNumber],
  );

  const lectureGlossary = useMemo(
    () =>
      state.glossary.filter(
        (g) => g.lectureNumber === activeLecture.lectureNumber,
      ),
    [state.glossary, activeLecture.lectureNumber],
  );

  const selectedRule = useMemo(
    () =>
      lectureRules.find((r) => r.id === state.progress.lastRuleId) ??
      lectureRules[0],
    [lectureRules, state.progress.lastRuleId],
  );

  const stats = useMemo(() => calculateStudyProgress(state), [state]);

  const setView = (view: WorkspaceView) => {
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastView: view,
        ...(view === 'deep-study' || view === 'quick-review'
          ? { lastStudyMode: view }
          : {}),
      },
    }));
  };

  const handleSelectLecture = (lectureNumber: number) => {
    const lec = state.lectures.find((l) => l.lectureNumber === lectureNumber);
    const firstCard = lec?.topicCards[0];
    const firstRule = state.rules.find((r) => r.lectureNumber === lectureNumber);
    const firstRec =
      lec?.assets.recordings?.[0]?.name ?? lec?.assets.videoName;
    pendingSeekRef.current = null;
    lastVideoSecondsRef.current = 0;
    setActiveQuiz(null);
    setQuizRevealed(false);
    setMarkingActive(false);
    setMarkingRevealed(false);
    setMarkingActiveAttempt(null);
    setReturnToTutor(null);
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastLectureNumber: lectureNumber,
        lastCardId: firstCard?.id ?? '',
        lastRuleId: firstRule?.id ?? '',
        lastVideoSeconds: 0,
        lastRecordingName: firstRec,
      },
    }));
  };

  const handleSelectRecording = (recordingName: string) => {
    pendingSeekRef.current = null;
    lastVideoSecondsRef.current = 0;
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastRecordingName: recordingName,
        lastVideoSeconds: 0,
      },
    }));
  };

  const openStudyLink = (item: SearchResultItem, fromSearch: boolean, autoPlay = false) => {
    const target = resolveStudyLink(state, item);
    if (!target) return;
    pendingSeekRef.current = null;
    if (target.resetPosition) lastVideoSecondsRef.current = 0;
    setActiveQuiz(null);
    setQuizRevealed(false);
    setMarkingActive(false);
    setMarkingRevealed(false);
    setMarkingActiveAttempt(null);
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastLectureNumber: item.lectureNumber,
        lastRecordingName: target.recordingName,
        lastCardId: target.cardId ?? (item.lectureNumber === prev.progress.lastLectureNumber ? prev.progress.lastCardId : ''),
        lastRuleId: target.ruleId ?? (item.lectureNumber === prev.progress.lastLectureNumber ? prev.progress.lastRuleId : ''),
        ...(target.resetPosition ? {lastVideoSeconds: 0} : {}),
        ...(fromSearch ? {lastView: item.kind === 'question' ? 'open-questions' as const : 'deep-study' as const} : {}),
      },
    }));
    if (target.seconds !== null) {
      if (fromSearch || autoPlay) setVideoRevealRequestNonce(n => n + 1);
      seekVideoTo(target.seconds, autoPlay, item.lectureNumber, target.recordingName);
    }
  };

  const handleSelectCard = (cardId: string, timestamp: string) => {
    const card = activeLecture.topicCards.find(c => c.id === cardId);
    if (!card) return;
    openStudyLink({id: cardId, kind: 'card', title: card.title, snippet: '', targetCardId: cardId,
      timestamp, timestampVerified: card.timestampVerified, recordingName: card.recordingName,
      lectureNumber: activeLecture.lectureNumber}, false);
  };

  const handleWatchExample = (timestamp: string, recordingName?: string, targetCardId?: string) => {
    if (!timestamp?.trim()) return;
    const lectureNumber = activeLecture.lectureNumber;
    const clip: SearchResultItem = { id: 'clip', title: '', snippet: '', kind: 'translation',
      lectureNumber, recordingName, timestamp, timestampVerified: true, targetCardId };
    if (targetCardId) {
      openStudyLink(clip, false, true);
      return;
    }
    const target = resolveStudyLink(state, clip);
    if (target?.seconds == null) return;
    setState(prev => ({ ...prev, progress: { ...prev.progress, lastRecordingName: target.recordingName } }));
    setVideoRevealRequestNonce(n => n + 1);
    seekVideoTo(target.seconds, true, lectureNumber, target.recordingName);
  };

  const handleStartQuiz = (quiz: ReplayQuizSpec) => {
    const pauseSec = parseTimestampSeconds(quiz.pauseTimestamp);
    setActiveQuiz(quiz);
    setQuizRevealed(false);
    setMarkingActive(false);
    setMarkingRevealed(false);
    setVideoRevealRequestNonce((n) => n + 1);
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastCardId: quiz.cardId,
        lastRuleId: quiz.ruleId,
      },
    }));
    seekVideoTo(pauseSec, false);
  };

  const handleRevealQuiz = (
    _selectedOptionId: string,
    _isCorrect: boolean,
  ) => {
    setQuizRevealed(true);
    if (activeQuiz) {
      setState((prev) => ({
        ...prev,
        progress: {
          ...prev.progress,
          completedQuizIds: prev.progress.completedQuizIds.includes(
            activeQuiz.id,
          )
            ? prev.progress.completedQuizIds
            : [...prev.progress.completedQuizIds, activeQuiz.id],
        },
      }));
    }
  };

  const effectiveMarkingCard: TopicCard | undefined = useMemo(() => {
    if (activeCard) return activeCard;
    if (activeLecture.lectureNumber !== 3) return undefined;
    const ts = formatTimestamp(state.progress.lastVideoSeconds);
    return {
      id: 'L03-FRAME',
      lectureNumber: 3,
      indexNumber: 1,
      totalInLecture: 1,
      title: 'Imported Lecture 03 frame',
      timestamp: ts,
      shortExplanation: 'Manual 1–2–3 frame marking on paused Lecture 03 video.',
      replayCheckPrompt: 'Mark points 1, 2, and 3 or Still unconfirmed.',
      visibleNow: 'Paused video still frame',
      waitingFor: 'Manual 1–2–3 frame marking',
      invalidation: 'No candle OHLC data attached.',
      linkedRuleId: selectedRule?.id ?? 'L03-R04',
      diagram: {
        id: 'diag-l03-frame',
        title: 'Imported Lecture 03 frame',
        subtitle: 'Paused still frame',
        timeframeLabel: `Paused · ${ts}`,
        candles: [],
        levels: [],
        annotations: [],
      },
    };
  }, [activeCard, activeLecture.lectureNumber, selectedRule?.id, state.progress.lastVideoSeconds]);

  const markingVisibleCandles = useMemo(
    () => (effectiveMarkingCard ? getDiagramVisibleCandles(effectiveMarkingCard) : []),
    [effectiveMarkingCard],
  );

  const markingDecisionTimestamp = useMemo(() => {
    if (markingActiveAttempt) return markingActiveAttempt.decisionTimestamp;
    return effectiveMarkingCard ? getMarkingDecisionTimestamp(effectiveMarkingCard) : '00:00';
  }, [effectiveMarkingCard, markingActiveAttempt]);

  const markingRule = useMemo(() => {
    if (!effectiveMarkingCard) return selectedRule;
    return (
      lectureRules.find((r) => r.id === effectiveMarkingCard.linkedRuleId) ??
      selectedRule
    );
  }, [effectiveMarkingCard, lectureRules, selectedRule]);

  const captureFrameAtPause = useCallback((pauseSeconds: number) => {
    const video = videoRef.current;
    if (!video) {
      setMarkingStillFrameUrl(undefined);
      setMarkingStillFrameLabel(`Still-frame canvas · ${formatTimestamp(pauseSeconds)}`);
      return;
    }
    const updateCapture = () => {
      const captured = captureVideoStillFrame(video);
      setMarkingStillFrameUrl(captured.dataUrl);
      setMarkingStillFrameLabel(captured.label);
    };
    if (video.readyState >= 2 && Math.abs(video.currentTime - pauseSeconds) < 0.75) {
      updateCapture();
    } else {
      const onSeeked = () => {
        updateCapture();
      };
      video.addEventListener('seeked', onSeeked, { once: true });
      setMarkingStillFrameLabel(`Paused video · ${formatTimestamp(pauseSeconds)}`);
    }
  }, []);

  const handleStartMarkingCheck = () => {
    if (!effectiveMarkingCard) return;
    const decisionTs = getMarkingDecisionTimestamp(effectiveMarkingCard);
    const pauseSec = parseTimestampSeconds(decisionTs);
    const hasCandles = getDiagramVisibleCandles(effectiveMarkingCard).length > 0;
    setActiveQuiz(null);
    setQuizRevealed(false);
    setMarkingActive(true);
    setMarkingRevealed(false);
    setMarkingActiveAttempt(null);
    setMarkingSurfaceMode(hasCandles ? 'diagram' : 'still-frame');
    setMarkingUserMarks(createEmptyUserMarks());
    setMarkingUndoStack([]);
    setMarkingActiveSlot('1');
    setMarkingFocusedCandleIdx(hasCandles ? 0 : null);
    setVideoRevealRequestNonce((n) => n + 1);
    seekVideoTo(pauseSec, false);
    captureFrameAtPause(pauseSec);
  };

  const commitUserMarks = useCallback(
    (nextMarks: Record<MarkingPointSlot, PointMarking>) => {
      setMarkingUndoStack((prev) => [...prev.slice(-24), markingUserMarks]);
      setMarkingUserMarks(nextMarks);
    },
    [markingUserMarks],
  );

  const advanceMarkingSlot = useCallback((current: MarkingPointSlot) => {
    setMarkingActiveSlot(current === '1' ? '2' : current === '2' ? '3' : '3');
  }, []);

  const handleMarkingSelectCandle = useCallback(
    (candle: CandlePoint, idx: number) => {
      if (markingRevealed) return;
      const next: Record<MarkingPointSlot, PointMarking> = {
        ...markingUserMarks,
        [markingActiveSlot]: {
          slot: markingActiveSlot,
          status: 'marked',
          candleId: candle.id,
          label: `C${idx + 1}`,
        },
      };
      commitUserMarks(next);
      advanceMarkingSlot(markingActiveSlot);
    },
    [advanceMarkingSlot, commitUserMarks, markingActiveSlot, markingRevealed, markingUserMarks],
  );

  const handleMarkingPlaceCoordinate = useCallback(
    (slot: MarkingPointSlot, xPct: number, yPct: number) => {
      if (markingRevealed) return;
      const next: Record<MarkingPointSlot, PointMarking> = {
        ...markingUserMarks,
        [slot]: {
          slot,
          status: 'marked',
          xPct,
          yPct,
        },
      };
      commitUserMarks(next);
      advanceMarkingSlot(slot);
    },
    [advanceMarkingSlot, commitUserMarks, markingRevealed, markingUserMarks],
  );

  const handleMarkingMarkUnconfirmed = useCallback(
    (slot: MarkingPointSlot) => {
      if (markingRevealed) return;
      const next: Record<MarkingPointSlot, PointMarking> = {
        ...markingUserMarks,
        [slot]: {
          slot,
          status: 'unconfirmed',
        },
      };
      commitUserMarks(next);
      advanceMarkingSlot(slot);
    },
    [advanceMarkingSlot, commitUserMarks, markingRevealed, markingUserMarks],
  );

  const handleMarkingUndo = useCallback(() => {
    if (markingRevealed || markingUndoStack.length === 0) return;
    const previous = markingUndoStack[markingUndoStack.length - 1];
    setMarkingUndoStack((prev) => prev.slice(0, -1));
    setMarkingUserMarks(previous);
  }, [markingRevealed, markingUndoStack]);

  const handleMarkingReset = useCallback(() => {
    setMarkingUndoStack([]);
    setMarkingUserMarks(createEmptyUserMarks());
    setMarkingActiveSlot('1');
    setMarkingRevealed(false);
    setMarkingActiveAttempt(null);
  }, []);

  const handleMarkingDiagramKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        e.preventDefault();
        setMarkingActiveSlot(e.key);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (markingVisibleCandles.length === 0) return;
        setMarkingFocusedCandleIdx((prev) => {
          const curr = prev ?? 0;
          return Math.max(0, curr - 1);
        });
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (markingVisibleCandles.length === 0) return;
        setMarkingFocusedCandleIdx((prev) => {
          const curr = prev ?? 0;
          return Math.min(markingVisibleCandles.length - 1, curr + 1);
        });
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && !markingRevealed) {
        e.preventDefault();
        const idx = markingFocusedCandleIdx ?? 0;
        const candle = markingVisibleCandles[idx];
        if (candle) {
          handleMarkingSelectCandle(candle, idx);
        }
        return;
      }
      if ((e.key === 'u' || e.key === 'U') && !markingRevealed) {
        e.preventDefault();
        handleMarkingMarkUnconfirmed(markingActiveSlot);
        return;
      }
      if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && !markingRevealed) {
        e.preventDefault();
        handleMarkingUndo();
      }
    },
    [
      handleMarkingMarkUnconfirmed,
      handleMarkingSelectCandle,
      handleMarkingUndo,
      markingActiveSlot,
      markingFocusedCandleIdx,
      markingRevealed,
      markingVisibleCandles,
    ],
  );

  const handleMarkingStillKeyCommand = useCallback(
    (e: KeyboardEvent<HTMLDivElement>, cursor: { xPct: number; yPct: number }) => {
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        e.preventDefault();
        setMarkingActiveSlot(e.key);
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && !markingRevealed) {
        e.preventDefault();
        handleMarkingPlaceCoordinate(markingActiveSlot, cursor.xPct, cursor.yPct);
        return;
      }
      if ((e.key === 'u' || e.key === 'U') && !markingRevealed) {
        e.preventDefault();
        handleMarkingMarkUnconfirmed(markingActiveSlot);
        return;
      }
      if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && !markingRevealed) {
        e.preventDefault();
        handleMarkingUndo();
      }
    },
    [
      handleMarkingMarkUnconfirmed,
      handleMarkingPlaceCoordinate,
      handleMarkingUndo,
      markingActiveSlot,
      markingRevealed,
    ],
  );

  const handleSubmitMarking = () => {
    if (!effectiveMarkingCard) return;
    const decisionTs = getMarkingDecisionTimestamp(effectiveMarkingCard);
    const botSnapshot =
      markingSurfaceMode === 'diagram'
        ? evaluateBot123Marking(
            effectiveMarkingCard,
            markingRule,
            activeLecture.lectureNumber,
          )
        : undefined;
    // Candle IDs on a diagram cannot grade coordinates on a still frame.
    const teacherSnapshot = markingSurfaceMode === 'diagram'
      ? buildVerifiedTeacher123Reference(activeLecture, effectiveMarkingCard, markingRule)
      : undefined;
    const firstDisagreement = findFirstMarkingDisagreement(
      markingUserMarks,
      teacherSnapshot,
      botSnapshot,
    );
    const attempt: MarkingAttempt = {
      id: `MA-${Date.now()}`,
      lectureNumber: activeLecture.lectureNumber,
      cardId: effectiveMarkingCard.id,
      cardTitle: effectiveMarkingCard.title,
      ruleId: markingRule?.id ?? effectiveMarkingCard.linkedRuleId,
      ruleVersion: markingRule?.version ?? 1,
      referenceKeyVersion: getReferenceKeyVersion(effectiveMarkingCard, activeLecture),
      decisionTimestamp: decisionTs,
      surfaceMode: markingSurfaceMode,
      isDemoFixture: isDemonstrationFixtureCard(
        activeLecture,
        effectiveMarkingCard,
        markingSurfaceMode,
      ),
      submittedAt: new Date().toISOString(),
      userPoints: markingUserMarks,
      botSnapshot,
      teacherSnapshot,
      firstDisagreement,
      stillFrameLabel:
        markingSurfaceMode === 'still-frame' ? markingStillFrameLabel : undefined,
    };
    setState((prev) => saveMarkingAttemptToState(prev, attempt));
    setMarkingActiveAttempt(attempt);
    setMarkingRevealed(true);
  };

  const handleReopenMarkingAttempt = (attempt: MarkingAttempt) => {
    const pauseSec = parseTimestampSeconds(attempt.decisionTimestamp);
    setActiveQuiz(null);
    setQuizRevealed(false);
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastView: 'deep-study',
        lastLectureNumber: attempt.lectureNumber,
        lastCardId: attempt.cardId,
        lastRuleId: attempt.ruleId,
      },
    }));
    setMarkingActive(true);
    setMarkingSurfaceMode(attempt.surfaceMode);
    setMarkingUserMarks(attempt.userPoints);
    setMarkingUndoStack([]);
    setMarkingActiveSlot('1');
    setMarkingActiveAttempt(attempt);
    setMarkingRevealed(true);
    if (attempt.stillFrameLabel) {
      setMarkingStillFrameLabel(attempt.stillFrameLabel);
    }
    setVideoRevealRequestNonce((n) => n + 1);
    seekVideoTo(pauseSec, false);
    if (attempt.surfaceMode === 'still-frame') {
      captureFrameAtPause(pauseSec);
    }
  };

  const handleSaveMarkingOpenQuestion = (note: string): string => {
    if (!effectiveMarkingCard) return '';
    const { nextState, createdQuestion } = createOpenQuestionFromMarking(state, {
      lectureNumber: activeLecture.lectureNumber,
      card: effectiveMarkingCard,
      rule: markingRule,
      decisionTimestamp: markingDecisionTimestamp,
      userPoints: markingUserMarks,
      userNote: note,
      attemptId: markingActiveAttempt?.id,
    });
    setState(nextState);
    return createdQuestion.id;
  };

  const handleDurationDetected = useCallback(
    (lectureNumber: number, durationSeconds: number, recordingName?: string) => {
      const rounded = Math.round(durationSeconds);
      if (!Number.isFinite(rounded) || rounded <= 0) return;
      const label = formatTimestamp(rounded);
      setState((prev) => {
        const target = prev.lectures.find(
          (l) => l.lectureNumber === lectureNumber,
        );
        if (!target) return prev;
        const recs = target.assets.recordings ?? [];
        const targetRec = recordingName
          ? recs.find((r) => r.name === recordingName)
          : recs[0];
        const recNeedsUpdate = Boolean(targetRec && targetRec.durationSeconds !== rounded);
        const lecNeedsUpdate =
          !recordingName || recs.length <= 1
            ? target.durationSeconds !== rounded
            : !target.durationSeconds;
        if (!recNeedsUpdate && !lecNeedsUpdate) return prev;
        return {
          ...prev,
          lectures: prev.lectures.map((lec) => {
            if (lec.lectureNumber !== lectureNumber) return lec;
            const nextRecs = lec.assets.recordings?.map((r) =>
              (recordingName ? r.name === recordingName : r.name === recs[0]?.name)
                ? { ...r, durationSeconds: rounded, durationLabel: label }
                : r,
            );
            return {
              ...lec,
              ...(lecNeedsUpdate
                ? { durationSeconds: rounded, durationLabel: label }
                : {}),
              ...(nextRecs ? { assets: { ...lec.assets, recordings: nextRecs } } : {}),
            };
          }),
        };
      });
    },
    [],
  );

  const handleSaveRuleEdit = (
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
  ) => {
    setState((prev) => updateRuleInState(prev, ruleId, patch));
  };

  const handleApproveRule = (ruleId: string) => {
    setState((prev) => approveRuleInState(prev, ruleId));
  };

  const handleToggleCardComplete = (cardId: string) => {
    setState((prev) => {
      const exists = prev.progress.completedCardIds.includes(cardId);
      return {
        ...prev,
        progress: {
          ...prev.progress,
          completedCardIds: exists
            ? prev.progress.completedCardIds.filter((id) => id !== cardId)
            : [...prev.progress.completedCardIds, cardId],
        },
      };
    });
  };

  const handleSavePersonalNote = (lectureNumber: number, note: string) => {
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        personalNotesByLecture: {
          ...prev.progress.personalNotesByLecture,
          [lectureNumber]: note,
        },
      },
    }));
  };

  const handleResolveQuestion = (
    questionId: string,
    resolutionWording: string,
    approveLinkedRule: boolean,
  ) => {
    setState((prev) =>
      resolveOpenQuestionInState(
        prev,
        questionId,
        resolutionWording,
        approveLinkedRule,
      ),
    );
  };

  const handleConfirmFolderImport = async (
    targetLectureNumber: number,
    classified: ClassifiedFolderImport,
  ) => {
    if (
      classified.targetCollection === 'plan-z' ||
      classified.targetCollection === 'shared-course'
    ) {
      const colId: ReferenceCollectionId = classified.targetCollection;
      const pdfFiles =
        classified.pdfFiles && classified.pdfFiles.length > 0
          ? classified.pdfFiles
          : classified.pdfFile
            ? [classified.pdfFile]
            : [];
      await saveReferenceCollectionMediaToIndexedDb(colId, {
        imageFiles: classified.topicImageFiles,
        pdfFiles,
      });

      const refFiles: ReferenceCollectionFileRecord[] = [];
      for (const imgFile of classified.topicImageFiles) {
        const relPath =
          (imgFile as File & { webkitRelativePath?: string }).webkitRelativePath ||
          imgFile.name;
        refFiles.push({
          name: imgFile.name,
          relativePath: relPath,
          kind: 'image',
          url: URL.createObjectURL(imgFile),
          reopenStatus: 'verified',
        });
      }
      for (const pFile of pdfFiles) {
        const relPath =
          (pFile as File & { webkitRelativePath?: string }).webkitRelativePath ||
          pFile.name;
        refFiles.push({
          name: pFile.name,
          relativePath: relPath,
          kind: 'pdf',
          url: URL.createObjectURL(pFile),
          reopenStatus: 'verified',
        });
      }
      for (const cand of classified.candidateTextFiles ?? []) {
        const textContent = await cand.file.text();
        refFiles.push({
          name: cand.fileName,
          relativePath: cand.relativePath,
          kind: 'text',
          textContent,
          reopenStatus: 'text-saved',
        });
      }

      setState((prev) => ({
        ...applyImportedReferenceCollection(prev, colId, {
          sourceLabel: `Local import (${new Date().toLocaleDateString()})`,
          files: refFiles,
          fileAudit: classified.fileAudit,
        }),
        progress: {
          ...prev.progress,
          lastView: 'home',
        },
      }));
      return;
    }

    const detailedText = classified.detailedNotesFile
      ? await classified.detailedNotesFile.text()
      : undefined;
    const translationText = classified.translationDraftFile
      ? await classified.translationDraftFile.text()
      : undefined;
    const studyIndexText = classified.studyIndexFile
      ? await classified.studyIndexFile.text()
      : undefined;

    const filesForDb =
      classified.videoFiles && classified.videoFiles.length > 0
        ? classified.videoFiles
        : classified.videoFile
          ? [classified.videoFile]
          : [];

    await saveLectureMediaToIndexedDb(targetLectureNumber, {
      videoFiles: filesForDb,
      videoFile: filesForDb[0] ?? null,
      pdfFile: classified.pdfFile,
      topicImageFiles: classified.topicImageFiles,
    });

    const recordings = filesForDb.map((file, idx) => ({
      id: `L${String(targetLectureNumber).padStart(2, '0')}-REC-${idx + 1}`,
      name: file.name,
      url: URL.createObjectURL(file),
      relativePath:
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name,
    }));
    const video = recordings[0]
      ? { name: recordings[0].name, url: recordings[0].url! }
      : undefined;
    const pdf = classified.pdfFile
      ? {
          name: classified.pdfFile.name,
          url: URL.createObjectURL(classified.pdfFile),
        }
      : undefined;
    const topicImages = classified.topicImageFiles.map((file) => ({
      name: file.name,
      url: URL.createObjectURL(file),
      path:
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name,
    }));

    pendingSeekRef.current = null;
    lastVideoSecondsRef.current = 0;
    setActiveQuiz(null);
    setQuizRevealed(false);
    setMarkingActive(false);
    setMarkingRevealed(false);
    setMarkingActiveAttempt(null);

    setState((prev) => {
      const next = applyImportedFolderToLecture(prev, targetLectureNumber, {
        sourceLabel: `Local import (${new Date().toLocaleDateString()})`,
        detectedLectureTitle: classified.detectedLectureTitle,
        video,
        recordings,
        pdf,
        topicImages,
        detailedNotes:
          detailedText !== undefined && classified.detailedNotesFile
            ? { name: classified.detailedNotesFile.name, text: detailedText }
            : undefined,
        translationDraft:
          translationText !== undefined && classified.translationDraftFile
            ? {
                name: classified.translationDraftFile.name,
                text: translationText,
              }
            : undefined,
        studyIndex:
          studyIndexText !== undefined && classified.studyIndexFile
            ? {
                name: classified.studyIndexFile.name,
                text: studyIndexText,
              }
            : undefined,
        fileAudit: classified.fileAudit,
      });

      const incomingDiffs = detailedText
        ? analyzeTeachingSessionChanges(
            prev,
            targetLectureNumber,
            classified.detectedLectureTitle ?? `Lecture ${String(targetLectureNumber).padStart(2, '0')}`,
            detailedText,
          )
        : [];
      const existingDiffIds = new Set((prev.teachingSessionDiffs ?? []).map((d) => d.id));
      const mergedDiffs = [
        ...incomingDiffs.filter((d) => !existingDiffIds.has(d.id)),
        ...(prev.teachingSessionDiffs ?? []),
      ].slice(0, 30);

      return {
        ...next,
        teachingSessionDiffs: mergedDiffs,
        progress: {
          ...next.progress,
          lastView: 'deep-study',
          ...(video?.name ? { lastRecordingName: video.name } : {}),
        },
      };
    });
  };

  const handleOpenSearchResult = (item: SearchResultItem) => {
    openStudyLink(item, true);
  };

  const handleJumpToClipFromQuestion = (
    lectureNumber: number,
    timestamp: string,
  ) => {
    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastView: 'deep-study',
        lastLectureNumber: lectureNumber,
      },
    }));
    setVideoRevealRequestNonce((n) => n + 1);
    seekVideoTo(parseTimestampSeconds(timestamp), true);
  };

  const replayMasked = Boolean(
    (activeQuiz && !quizRevealed) || (markingActive && !markingRevealed),
  );

  const handleAskCourseQuestion = async (question: string) => {
    setTutorSubmitting(true);
    setFocusedTutorTurnId(null);
    try {
      const ctx = {
        activeLectureNumber: activeLecture.lectureNumber,
        activeCardId: activeCard?.id,
        activeRecordingName,
        replayMasked,
        quizPausedAt: activeQuiz?.pauseTimestamp,
        markingPausedAt: markingActive ? markingDecisionTimestamp : undefined,
      };
      const retrieval = retrieveCourseEvidence(state, question, ctx);
      const coverage = inspectCourseCoverage(state);
      const sourceAudit = buildAskCourseSourceAudit(state, retrieval, ctx);

      let turn: TutorTurn | null = null;
      let fallbackNote: string | undefined;

      try {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 12000);
        const res = await fetch('/api/ask-course', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            question,
            normalizedQuery: {
              isWhyWaitQuestion: retrieval.normalizedQuery.isWhyWaitQuestion,
              isPoint2Question: retrieval.normalizedQuery.isPoint2Question,
              isChartQuestion: retrieval.normalizedQuery.isChartQuestion,
              wantsDeepWalkthrough: retrieval.normalizedQuery.wantsDeepWalkthrough,
              mentionedTimeframes: retrieval.normalizedQuery.mentionedTimeframes,
            },
            chartContext: {
              activeLectureNumber: activeLecture.lectureNumber,
              activeLectureTitle: activeLecture.title,
              activeCardId: activeCard?.id,
              activeCardTitle: activeCard?.title,
              activeRecordingName,
              replayMasked,
              visibleChartSummary: retrieval.visibleChartSummary,
            },
            coverageSummary: {
              importedCount: coverage.importedCount,
              lecturesSummary: coverage.lectures
                .filter((l) => l.status === 'imported' || l.coverageLevel !== 'none')
                .map((l) => ({
                  code: l.code,
                  status: l.status,
                  coverageLevel: l.coverageLevel,
                  hasVideo: l.hasVideo,
                  hasNotes: l.hasNotes,
                  hasTranslationDraft: l.hasTranslationDraft,
                  hasStudyIndex: l.hasStudyIndex,
                  topicImageCount: l.topicImageCount,
                  hasPdfGuide: l.hasPdfGuide,
                  recordings: l.recordings.map((r) => ({ name: r.name })),
                })),
              coverageGaps: retrieval.coverageGaps,
              sourceAudit,
            },
            evidenceItems: retrieval.citations.map((c) => ({
              id: c.id,
              lectureNumber: c.lectureNumber,
              lectureCode: c.lectureCode,
              lectureTitle: c.lectureTitle,
              title: c.title,
              excerpt: c.excerpt,
              sourceType: c.sourceType,
              evidenceSourceKind: c.evidenceSourceKind,
              sourceFileName: c.sourceFileName,
              partLabel: c.partLabel,
              ruleId: c.ruleId,
              ruleReviewState: c.ruleReviewState,
              recordingName: c.recordingName,
              timestamp: c.timestamp,
              timestampVerified: c.timestampVerified,
              figureName: c.figureName,
              pdfName: c.pdfName,
            })),
          }),
        }).finally(() => window.clearTimeout(timeoutId));

        if (res.ok) {
          const payload = (await res.json()) as {
            ok?: boolean;
            mode?: string;
            reason?: string;
            answer?: {
              plainAnswer?: string;
              chartBreakdown?: {
                mainIdeaTimeframe?: string;
                entryTimeframe?: string;
                firstPointToMark?: string;
                visibleAtSelectedCandle?: string;
                confirmationAndInvalidation?: string;
                stopAndNextObjective?: string;
                verificationSource?: string;
              };
              glossaryNotes?: Array<{ term: string; explanation: string }>;
              epistemicNotes?: string[];
              citedEvidenceIds?: string[];
            };
          };

          if (payload.ok && payload.answer?.plainAnswer) {
            const matchedCitations = (payload.answer.citedEvidenceIds ?? [])
              .map((id) => retrieval.citations.find((c) => c.id === id))
              .filter((c): c is TutorCitation => Boolean(c));
            const finalCitations =
              matchedCitations.length > 0 ? matchedCitations : retrieval.citations;
            const topCit = finalCitations[0];
            const bd = payload.answer.chartBreakdown;
            const hasBd =
              bd &&
              Object.values(bd).some((v) => typeof v === 'string' && v.trim().length > 0);
            const mergedGlossary =
              payload.answer.glossaryNotes && payload.answer.glossaryNotes.length > 0
                ? payload.answer.glossaryNotes
                : retrieval.glossaryNotes;
            const mergedEpistemic = Array.from(
              new Set([
                ...retrieval.epistemicNotes,
                ...(payload.answer.epistemicNotes ?? []),
              ]),
            );

            turn = {
              id: `TUT-${Date.now()}`,
              askedAt: new Date().toISOString(),
              question: question.trim(),
              contextLectureNumber: activeLecture.lectureNumber,
              contextCardId: activeCard?.id,
              contextRecordingName: activeRecordingName,
              replayMasked,
              mode: 'gemini',
              plainAnswer: payload.answer.plainAnswer.trim(),
              ...(hasBd
                ? {
                    chartBreakdown: {
                      ...bd,
                      ...(topCit
                        ? {
                            verificationSource: `${topCit.lectureCode} · ${formatCitationTimestampLabel(topCit)}${topCit.figureName ? ` · Figure: ${topCit.figureName}` : ''}`,
                          }
                        : {}),
                    },
                  }
                : {}),
              glossaryNotes: mergedGlossary,
              epistemicNotes: mergedEpistemic,
              coverageGaps: retrieval.coverageGaps,
              sourceAudit,
              citations: finalCitations,
              ...(retrieval.suggestedOpenQuestion
                ? { suggestedOpenQuestion: retrieval.suggestedOpenQuestion }
                : {}),
            };
          } else {
            fallbackNote =
              payload.reason ||
              'Gemini tutor service unavailable; showing direct grounded local course evidence.';
          }
        } else {
          fallbackNote = `Tutor API returned HTTP ${res.status}; showing direct grounded local course evidence.`;
        }
      } catch {
        fallbackNote =
          'Could not reach /api/ask-course; showing direct grounded local course evidence.';
      }

      const finalTurn =
        turn ?? buildFallbackTutorAnswer(state, question, retrieval, ctx, fallbackNote);

      setState((prev) => ({
        ...prev,
        tutorHistory: [...(prev.tutorHistory ?? []).slice(-19), finalTurn],
      }));
    } finally {
      setTutorSubmitting(false);
    }
  };

  const handleOpenVideoCitation = (cit: TutorCitation, turnId?: string) => {
    const targetLec = state.lectures.find((l) => l.lectureNumber === cit.lectureNumber);
    const targetCard = resolveTargetCardForCitation(targetLec, cit);
    const targetRec =
      cit.recordingName ??
      targetCard?.recordingName ??
      targetLec?.assets.recordings?.[0]?.name ??
      targetLec?.assets.videoName;

    setActiveQuiz(null);
    setQuizRevealed(false);
    setMarkingActive(false);
    setMarkingRevealed(false);
    setMarkingActiveAttempt(null);
    setReturnToTutor({
      citationTitle: cit.title,
      lectureCode: cit.lectureCode,
      turnId,
      originLectureNumber: state.progress.lastLectureNumber,
      originCardId: state.progress.lastCardId,
      originRuleId: state.progress.lastRuleId,
      originRecordingName: activeRecordingName ?? state.progress.lastRecordingName,
      originVideoSeconds: lastVideoSecondsRef.current,
      originStudyMode: state.progress.lastStudyMode,
    });

    setState((prev) => ({
      ...prev,
      progress: {
        ...prev.progress,
        lastView: 'deep-study',
        lastStudyMode: 'deep-study',
        lastLectureNumber: cit.lectureNumber,
        lastCardId: targetCard?.id ?? '',
        ...(cit.ruleId ? { lastRuleId: cit.ruleId } : {}),
        ...(targetRec ? { lastRecordingName: targetRec } : {}),
      },
    }));

    if (cit.timestampVerified && cit.timestamp) {
      setVideoRevealRequestNonce((n) => n + 1);
      const firstTs = cit.timestamp.match(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/)?.[1] ?? cit.timestamp;
      seekVideoTo(parseTimestampSeconds(firstTs), true);
    }
  };

  const handleOpenFigureCitation = (cit: TutorCitation, turnId?: string) => {
    if (cit.pdfUrl) {
      setLightboxState({
        open: true,
        mode: 'pdf',
        overrideTitle: `${cit.lectureCode} — ${cit.title}`,
        overrideTimestamp: cit.timestampVerified ? cit.timestamp : 'Unverified',
        overridePdfUrl: cit.pdfUrl,
      });
      return;
    }
    if (cit.figureUrl) {
      setLightboxState({
        open: true,
        mode: 'diagram',
        overrideTitle: `${cit.lectureCode} — ${cit.title}`,
        overrideTimestamp: cit.timestampVerified ? cit.timestamp : 'Unverified',
        overrideImageUrl: cit.figureUrl,
        overrideImageName: cit.figureName,
      });
      return;
    }
    handleOpenVideoCitation(cit, turnId);
    setLightboxState({ open: true, mode: 'diagram' });
  };

  const handleSaveTutorOpenQuestion = (
    turnId: string,
    suggestion: TutorQuestionSuggestion,
  ) => {
    setState((prev) => {
      const { nextState, createdQuestion } = saveTutorOpenQuestionToState(
        prev,
        suggestion,
      );
      return {
        ...nextState,
        tutorHistory: (nextState.tutorHistory ?? []).map((t) =>
          t.id === turnId ? { ...t, savedOpenQuestionId: createdQuestion.id } : t,
        ),
      };
    });
  };

  const applyDeepLinkTarget = useCallback(
    (target: DeepLinkTarget, returnToView?: WorkspaceView) => {
      const targetLecNum = target.lectureNumber ?? state.progress.lastLectureNumber;
      const targetLec =
        state.lectures.find((l) => l.lectureNumber === targetLecNum) ??
        state.lectures[2];

      let resolvedRecName = target.recordingName;
      if (!resolvedRecName && target.recordingId) {
        resolvedRecName = targetLec.assets.recordings?.find(
          (r) => r.id === target.recordingId,
        )?.name;
      }
      if (!resolvedRecName) {
        resolvedRecName =
          targetLec.assets.recordings?.[0]?.name ?? targetLec.assets.videoName;
      }

      const matchedCard =
        (target.cardId
          ? targetLec.topicCards.find((c) => c.id === target.cardId)
          : undefined) ??
        (target.ruleId
          ? targetLec.topicCards.find((c) => c.linkedRuleId === target.ruleId)
          : undefined) ??
        targetLec.topicCards[0];

      const matchedRule =
        (target.ruleId
          ? state.rules.find((r) => r.id === target.ruleId)
          : undefined) ??
        state.rules.find((r) => r.lectureNumber === targetLecNum);

      const targetSec =
        typeof target.seconds === 'number'
          ? target.seconds
          : target.timestamp
            ? parseTimestampSeconds(target.timestamp)
            : 0;
      const tsLabel =
        target.timestamp ??
        (typeof target.seconds === 'number' ? formatTimestamp(target.seconds) : '00:00');

      setActiveQuiz(null);
      setQuizRevealed(false);
      setMarkingActive(false);
      setMarkingRevealed(false);
      setMarkingActiveAttempt(null);

      setDeepLinkOrigin({
        fromLabel: returnToView === 'chart-moments' ? 'Chart Moment' : target.fromApp === 'trady' ? 'Trady La Desk' : 'External link',
        lectureCode: targetLec.code,
        recordingName: resolvedRecName,
        timestampLabel: tsLabel,
        returnUrl: target.returnUrl,
        returnToView,
      });

      setState((prev) => ({
        ...prev,
        progress: {
          ...prev.progress,
          lastView: target.view ?? 'deep-study',
          lastStudyMode: 'deep-study',
          lastLectureNumber: targetLecNum,
          lastCardId: matchedCard?.id ?? '',
          lastRuleId: matchedRule?.id ?? '',
          lastVideoSeconds: targetSec,
          ...(resolvedRecName ? { lastRecordingName: resolvedRecName } : {}),
        },
      }));

      setVideoRevealRequestNonce((n) => n + 1);
      seekVideoTo(targetSec, false);
    },
    [seekVideoTo, state.lectures, state.progress.lastLectureNumber, state.rules],
  );

  // Support direct deep links from Trady La Desk on mount (?view=deep-study&lecture=...&recording=...&ts=...)
  const deepLinkAppliedRef = useRef(false);
  useEffect(() => {
    if (deepLinkAppliedRef.current) return;
    deepLinkAppliedRef.current = true;
    const parsed = parseTradyDeepLink(window.location.search);
    if (parsed) {
      applyDeepLinkTarget(parsed);
    }
  }, [applyDeepLinkTarget]);

  const handleImportChartMoment = (rawJsonOrObject: string | unknown) => {
    const res = validateAndImportChartMomentV1(state, rawJsonOrObject);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    setState(res.nextState);
    return {
      ok: true,
      snapshotId: res.record.snapshotId,
      primaryTimeframe: res.record.moment.primaryTimeframe,
      duplicateUpdated: res.duplicateUpdated,
      strippedKeys: res.record.strippedSensitiveKeys,
    };
  };

  const handleUpdateMomentRecord = (
    snapshotId: string,
    updater: (prev: ImportedChartMomentRecord) => ImportedChartMomentRecord,
  ) => {
    setState((prev) => ({
      ...prev,
      chartMoments: (prev.chartMoments ?? []).map((m) =>
        m.snapshotId === snapshotId ? updater(m) : m,
      ),
    }));
  };

  const handleSaveMomentDisagreement = (
    record: ImportedChartMomentRecord,
    timeframe: string,
    candleTimeUtc: string,
    ruleId: string,
    userNote: string,
  ): string => {
    const { nextState, createdQuestion } = saveChartMomentDisagreementToOpenQuestion(
      state,
      record,
      timeframe,
      candleTimeUtc,
      ruleId,
      userNote,
    );
    setState(nextState);
    return createdQuestion.id;
  };

  const handleAskTutorFromMoment = async (
    record: ImportedChartMomentRecord,
    timeframe: string,
    questionText: string,
  ) => {
    const tfData = record.moment.timeframes[timeframe];
    const lastCandle = tfData?.visibleCandles[tfData.visibleCandles.length - 1];
    const enrichedQuestion = `[Frozen ${record.moment.instrument.symbol} ${timeframe} @ ${record.moment.decisionTimeUtc} · ${record.moment.provider}${lastCandle ? ` · Last candle ${lastCandle.open}/${lastCandle.high}/${lastCandle.low}/${lastCandle.close} (${lastCandle.isClosed ? 'closed' : 'forming'})` : ''}] ${questionText}`;
    setView('ask-course');
    await handleAskCourseQuestion(enrichedQuestion);
  };

  const handlePublishCoursePack = (options?: {
    includeDraftsForStudyPreview?: boolean;
    ruleIdsFilter?: string[];
    scopeLabel?: string;
  }) => {
    setState((prev) => publishCoursePackV1(prev, options).nextState);
  };

  const handleToggleDiffReviewed = (diffId: string) => {
    setState((prev) => ({
      ...prev,
      teachingSessionDiffs: (prev.teachingSessionDiffs ?? []).map((d) =>
        d.id === diffId ? { ...d, reviewed: !d.reviewed } : d,
      ),
    }));
  };

  const handleAddSessionDiffs = (
    lectureNumber: number,
    sessionTitle: string,
    notesText: string,
  ) => {
    setState((prev) => {
      const incoming = analyzeTeachingSessionChanges(
        prev,
        lectureNumber,
        sessionTitle,
        notesText,
      );
      const existingIds = new Set((prev.teachingSessionDiffs ?? []).map((d) => d.id));
      const merged = [
        ...incoming.filter((d) => !existingIds.has(d.id)),
        ...(prev.teachingSessionDiffs ?? []),
      ].slice(0, 30);
      return {
        ...prev,
        teachingSessionDiffs: merged,
      };
    });
  };

  const currentView = state.progress.lastView;
  const isStudioView =
    currentView === 'deep-study' || currentView === 'quick-review';

  return (
    <div className="min-h-screen bg-ivory text-ink">
      {/* Top Bar */}
      <header className={`${currentView === 'live-marking' ? 'relative' : 'sticky top-0'} z-30 border-b border-ivory-line bg-ivory/95 backdrop-blur-xs`}>
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setView('home')}
              className="text-left"
            >
              <span className="font-display text-lg font-semibold tracking-tight text-ink">
                MS Trader Study Desk
              </span>
            </button>

            <nav
              aria-label="Primary sections"
              className="hidden items-center gap-1 lg:flex"
            >
              {(
                [
                  { id: 'home', label: 'Home', icon: Home },
                  { id: 'deep-study', label: 'Deep Study', icon: BookOpen },
                  { id: 'live-marking', label: 'Live Marking', icon: Activity },
                  { id: 'chart-moments', label: 'Chart Moments', icon: Crosshair },
                  { id: 'market-sessions', label: 'Market Sessions', icon: Clock },
                  { id: 'ask-course', label: 'Ask Course', icon: MessageSquare },
                  {
                    id: 'open-questions',
                    label: `Questions (${stats.unresolvedQuestionCount})`,
                    icon: AlertCircle,
                  },
                  {
                    id: 'search-glossary',
                    label: 'Glossary',
                    icon: Search,
                  },
                ] as const
              ).map((navItem) => {
                const Icon = navItem.icon;
                const active =
                  currentView === navItem.id ||
                  (navItem.id === 'deep-study' && currentView === 'quick-review');
                return (
                  <button
                    key={navItem.id}
                    type="button"
                    onClick={() => setView(navItem.id)}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'border border-active-tab-border bg-active-tab text-active-tab-fg'
                        : 'border border-transparent text-ink-muted hover:bg-ivory-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{navItem.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to Warm Pearl light theme' : 'Switch to Midnight Navy dark theme'}
              title={theme === 'dark' ? 'Switch to Warm Pearl light theme' : 'Switch to Midnight Navy dark theme'}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber" aria-hidden="true" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
              )}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setImportDefaultTarget('lecture');
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink whitespace-nowrap shrink-0 hover:bg-ivory-muted"
            >
              <FolderInput className="h-3.5 w-3.5 text-teal" />
              <span>Import lecture folder</span>
            </button>
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 text-xs font-semibold text-accent-fg whitespace-nowrap shrink-0 hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export course pack ({stats.approvedRuleCount})</span>
            </button>
          </div>
        </div>

        {/* Mobile / tablet navigation strip */}
        <nav
          aria-label="Mobile sections"
          className="flex items-center gap-1 overflow-x-auto border-t border-ivory-line px-4 py-1.5 lg:hidden"
        >
          {(
            [
              { id: 'home', label: 'Home' },
              { id: 'deep-study', label: 'Deep Study' },
              { id: 'quick-review', label: 'Quick Review' },
              { id: 'live-marking', label: 'Live Marking' },
              { id: 'chart-moments', label: 'Chart Moments' },
              { id: 'market-sessions', label: 'Market Sessions' },
              { id: 'ask-course', label: 'Ask Course' },
              {
                id: 'open-questions',
                label: `Questions (${stats.unresolvedQuestionCount})`,
              },
              { id: 'search-glossary', label: 'Glossary' },
            ] as const
          ).map((navItem) => (
            <button
              key={navItem.id}
              type="button"
              onClick={() => setView(navItem.id)}
              className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold ${
                currentView === navItem.id
                  ? 'border border-active-tab-border bg-active-tab text-active-tab-fg'
                  : 'text-ink-muted hover:bg-ivory-muted'
              }`}
            >
              {navItem.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1520px] px-4 py-5 sm:px-6">
        {currentView === 'home' && (
          <HomeOverview
            state={state}
            onContinueStudying={() => setView(state.progress.lastStudyMode)}
            onOpenQuickReview={() => setView('quick-review')}
            onOpenQuestions={() => setView('open-questions')}
            onSelectLecture={(num) => {
              handleSelectLecture(num);
              setView('deep-study');
            }}
            onOpenImport={() => {
              setImportDefaultTarget('lecture');
              setImportOpen(true);
            }}
            onOpenReferenceImport={(colId) => {
              setImportDefaultTarget(colId);
              setImportOpen(true);
            }}
            onOpenReferenceFile={(colId, file) => {
              const colTitle =
                colId === 'plan-z'
                  ? 'Plan Z References'
                  : 'Shared Course References';
              if (file.kind === 'pdf' && file.url) {
                setLightboxState({
                  open: true,
                  mode: 'pdf',
                  overrideTitle: `${colTitle} — ${file.name}`,
                  overrideTimestamp: 'Reference PDF',
                  overridePdfUrl: file.url,
                });
              } else if (file.kind === 'image' && file.url) {
                setLightboxState({
                  open: true,
                  mode: 'diagram',
                  overrideTitle: `${colTitle} — ${file.name}`,
                  overrideTimestamp: 'Reference Image',
                  overrideImageUrl: file.url,
                  overrideImageName: file.name,
                });
              }
            }}
          />
        )}

        {isStudioView && (
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
            {/* Mobile order: MediaStage first, Notes/Rules second, LectureRail third.
                Desktop order: Left LectureRail, Center MediaStage, Right RuleExercisePanel. */}
            <div className="order-1 min-w-0 flex-1 space-y-4 lg:order-2">
              {deepLinkOrigin && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal/35 bg-teal-soft/50 px-4 py-2.5 text-xs">
                  <span className="text-ink">
                    Opened from <strong>{deepLinkOrigin.fromLabel}</strong> at{' '}
                    <strong className="font-mono">{deepLinkOrigin.lectureCode}</strong>
                    {deepLinkOrigin.recordingName
                      ? ` · ${deepLinkOrigin.recordingName}`
                      : ''}{' '}
                    · <strong className="font-mono">{deepLinkOrigin.timestampLabel}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    {deepLinkOrigin.returnToView ? (
                      <button
                        type="button"
                        onClick={() => {
                          const dest = deepLinkOrigin.returnToView!;
                          setDeepLinkOrigin(null);
                          setView(dest);
                        }}
                        className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1 font-semibold text-accent-fg whitespace-nowrap hover:opacity-90"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Return to {deepLinkOrigin.fromLabel}</span>
                      </button>
                    ) : deepLinkOrigin.returnUrl ? (
                      <a
                        href={deepLinkOrigin.returnUrl}
                        className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1 font-semibold text-accent-fg whitespace-nowrap hover:opacity-90"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Return to Trady</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeepLinkOrigin(null)}
                        className="rounded border border-ivory-line bg-surface px-2.5 py-1 font-semibold text-ink hover:bg-ivory-muted"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              )}
              {returnToTutor && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal/35 bg-teal-soft/50 px-4 py-2.5 text-xs">
                  <span className="text-ink">
                    Viewing cited source{' '}
                    <strong className="font-mono">{returnToTutor.lectureCode}</strong>{' '}
                    ({returnToTutor.citationTitle}) from Ask the Course
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const ret = returnToTutor;
                      pendingSeekRef.current = null;
                      lastVideoSecondsRef.current = ret.originVideoSeconds;
                      setFocusedTutorTurnId(ret.turnId ?? null);
                      setReturnToTutor(null);
                      setState((prev) => ({
                        ...prev,
                        progress: {
                          ...prev.progress,
                          lastView: 'ask-course',
                          lastStudyMode: ret.originStudyMode,
                          lastLectureNumber: ret.originLectureNumber,
                          lastCardId: ret.originCardId,
                          lastRuleId: ret.originRuleId,
                          lastRecordingName: ret.originRecordingName,
                          lastVideoSeconds: ret.originVideoSeconds,
                        },
                      }));
                    }}
                    className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1 font-semibold text-accent-fg whitespace-nowrap hover:opacity-90"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Return to question</span>
                  </button>
                </div>
              )}
              <MediaStage
                lecture={activeLecture}
                activeCard={activeCard}
                videoRef={videoRef}
                currentTimeSeconds={state.progress.lastVideoSeconds}
                activeRecordingName={activeRecordingName}
                personalNote={
                  state.progress.personalNotesByLecture[
                    activeLecture.lectureNumber
                  ] ?? ''
                }
                onSelectRecording={handleSelectRecording}
                videoRevealRequestNonce={videoRevealRequestNonce}
                onTimeUpdate={(seconds) => {
                  if (pendingSeekRef.current) return;
                  // A queued timeupdate from a previous player cannot overwrite the new target.
                  setState(prev => prev.progress.lastLectureNumber !== activeLecture.lectureNumber ||
                    prev.progress.lastRecordingName !== state.progress.lastRecordingName ? prev : ({
                      ...prev, progress: { ...prev.progress, lastVideoSeconds: seconds },
                    }));
                }}
                onDurationDetected={handleDurationDetected}
                onWatchExample={handleWatchExample}
                onStartQuiz={handleStartQuiz}
                onSelectCard={handleSelectCard}
                onAskAboutChart={() => setView('ask-course')}
                activeQuiz={activeQuiz}
                quizRevealed={quizRevealed}
                onOpenLightbox={(mode) =>
                  setLightboxState({ open: true, mode })
                }
                onOpenImageItem={(img) =>
                  setLightboxState({
                    open: true,
                    mode: 'diagram',
                    overrideTitle: `${activeLecture.code} — ${img.name}`,
                    overrideTimestamp: activeCard?.timestamp ?? 'Saved Frame',
                    overrideImageUrl: img.url,
                    overrideImageName: img.name,
                  })
                }
                onVideoReady={handleVideoReady}
                markingActive={markingActive}
                markingRevealed={markingRevealed}
                markingSurfaceMode={markingSurfaceMode}
                markingDecisionTimestamp={markingDecisionTimestamp}
                markingIsDemoFixture={
                  effectiveMarkingCard
                    ? isDemonstrationFixtureCard(
                        activeLecture,
                        effectiveMarkingCard,
                        markingSurfaceMode,
                      )
                    : false
                }
                markingActiveSlot={markingActiveSlot}
                markingUserMarks={markingUserMarks}
                markingBotMarks={markingActiveAttempt?.botSnapshot?.points}
                markingTeacherMarks={markingActiveAttempt?.teacherSnapshot?.points}
                markingFocusedCandleIdx={markingFocusedCandleIdx}
                markingStillFrameUrl={markingStillFrameUrl}
                markingStillFrameLabel={markingStillFrameLabel}
                onStartMarkingCheck={handleStartMarkingCheck}
                onMarkingFocusCandleChange={setMarkingFocusedCandleIdx}
                onMarkingSelectCandle={handleMarkingSelectCandle}
                onMarkingDiagramKeyDown={handleMarkingDiagramKeyDown}
                onMarkingPlaceCoordinate={handleMarkingPlaceCoordinate}
                onMarkingStillKeyCommand={handleMarkingStillKeyCommand}
              />

              {activeQuiz && (
                <ReplayQuizPanel
                  quiz={activeQuiz}
                  revealed={quizRevealed}
                  onReveal={handleRevealQuiz}
                  onPlayRevealClip={(ts) => handleWatchExample(ts, activeCard?.recordingName)}
                  onResetQuiz={() => setQuizRevealed(false)}
                  onCloseQuiz={() => {
                    setActiveQuiz(null);
                    setQuizRevealed(false);
                  }}
                />
              )}

              {markingActive && effectiveMarkingCard && (
                <MarkingCheckPanel
                  lectureNumber={activeLecture.lectureNumber}
                  cardId={effectiveMarkingCard.id}
                  cardTitle={effectiveMarkingCard.title}
                  decisionTimestamp={markingDecisionTimestamp}
                  surfaceMode={markingSurfaceMode}
                  canSwitchSurface={markingVisibleCandles.length > 0}
                  onSwitchSurface={(mode) => {
                    setMarkingSurfaceMode(mode);
                    setMarkingUserMarks(createEmptyUserMarks());
                    setMarkingUndoStack([]);
                    setMarkingActiveSlot('1');
                    setMarkingRevealed(false);
                    setMarkingActiveAttempt(null);
                    if (mode === 'still-frame') {
                      captureFrameAtPause(parseTimestampSeconds(markingDecisionTimestamp));
                    }
                  }}
                  isDemoFixture={isDemonstrationFixtureCard(
                    activeLecture,
                    effectiveMarkingCard,
                    markingSurfaceMode,
                  )}
                  ruleId={markingRule?.id ?? effectiveMarkingCard.linkedRuleId}
                  currentRuleVersion={markingRule?.version ?? 1}
                  currentReferenceKeyVersion={getReferenceKeyVersion(
                    effectiveMarkingCard,
                    activeLecture,
                  )}
                  activeSlot={markingActiveSlot}
                  onSelectSlot={setMarkingActiveSlot}
                  userMarks={markingUserMarks}
                  onMarkUnconfirmed={handleMarkingMarkUnconfirmed}
                  canUndo={markingUndoStack.length > 0}
                  onUndo={handleMarkingUndo}
                  onReset={handleMarkingReset}
                  onSubmit={handleSubmitMarking}
                  markingRevealed={markingRevealed}
                  activeAttempt={markingActiveAttempt}
                  teacherVerificationReason={
                    markingSurfaceMode === 'diagram'
                      ? verifyTeacher123ClipEvidence(activeLecture, effectiveMarkingCard, markingRule).reason
                      : 'Still-frame marks require a separate reference with verified frame coordinates.'
                  }
                  onWatchEvidence={(ts) => handleWatchExample(ts, activeCard?.recordingName)}
                  onSaveOpenQuestion={handleSaveMarkingOpenQuestion}
                  savedAttempts={(state.markingAttempts ?? []).filter(
                    (a) => a.lectureNumber === activeLecture.lectureNumber,
                  )}
                  onReopenAttempt={handleReopenMarkingAttempt}
                  onClose={() => {
                    setMarkingActive(false);
                    setMarkingRevealed(false);
                    setMarkingActiveAttempt(null);
                  }}
                />
              )}
            </div>

            <div className="order-2 lg:order-3">
              <RuleExercisePanel
                mode={
                  currentView === 'quick-review' ? 'quick-review' : 'deep-study'
                }
                lecture={activeLecture}
                activeCard={activeCard}
                lectureRules={lectureRules}
                lectureGlossary={lectureGlossary}
                selectedRule={selectedRule}
                completedCardIds={state.progress.completedCardIds}
                personalNote={
                  state.progress.personalNotesByLecture[
                    activeLecture.lectureNumber
                  ] ?? ''
                }
                onSelectCard={handleSelectCard}
                onSelectRule={(ruleId) => {
                  const chosenRule = lectureRules.find((r) => r.id === ruleId);
                  const targetCard = chosenRule?.relatedTopicCardId
                    ? activeLecture.topicCards.find(
                        (c) => c.id === chosenRule.relatedTopicCardId,
                      )
                    : undefined;
                  if (targetCard) {
                    setActiveQuiz(null);
                    setQuizRevealed(false);
                    setMarkingActive(false);
                    setMarkingRevealed(false);
                    setMarkingActiveAttempt(null);
                  }
                  setState((prev) => ({
                    ...prev,
                    progress: {
                      ...prev.progress,
                      lastRuleId: ruleId,
                      ...(targetCard ? { lastCardId: targetCard.id } : {}),
                    },
                  }));
                }}
                onSwitchMode={setView}
                onWatchExample={handleWatchExample}
                onToggleCardComplete={handleToggleCardComplete}
                onSaveRuleEdit={handleSaveRuleEdit}
                onApproveRule={handleApproveRule}
                onSavePersonalNote={handleSavePersonalNote}
              />
            </div>

            <div className="order-3 lg:order-1">
              <LectureRail
                lectures={state.lectures}
                activeLectureNumber={activeLecture.lectureNumber}
                activeCardId={activeCard?.id ?? ''}
                onSelectLecture={handleSelectLecture}
                onSelectCard={handleSelectCard}
                onSelectMoment={(cardId, momentTs) => {
                  const card = activeLecture.topicCards.find(c => c.id === cardId);
                  const matches = card?.moments?.filter(m => m.timestamp === momentTs) ?? [];
                  if (!card || matches.length !== 1 || matches[0].timestampVerified === false) return;
                  const moment = matches[0];
                  handleWatchExample(momentTs, moment.recordingName ?? card.recordingName, cardId);
                }}
              />
            </div>
          </div>
        )}

        {currentView === 'ask-course' && (
          <AskCourseView
            state={state}
            activeLecture={activeLecture}
            activeCard={activeCard}
            activeRecordingName={activeRecordingName}
            replayMasked={replayMasked}
            isSubmitting={tutorSubmitting}
            focusedTurnId={focusedTutorTurnId}
            onAskQuestion={handleAskCourseQuestion}
            onOpenVideoCitation={handleOpenVideoCitation}
            onOpenFigureCitation={handleOpenFigureCitation}
            onSaveOpenQuestion={handleSaveTutorOpenQuestion}
            onBackToChart={() => setView(state.progress.lastStudyMode)}
            onOpenImport={() => setImportOpen(true)}
          />
        )}

        {currentView === 'chart-moments' && (
          <ChartMomentsView
            state={state}
            onImportChartMoment={handleImportChartMoment}
            onUpdateMomentRecord={handleUpdateMomentRecord}
            onSaveDisagreement={handleSaveMomentDisagreement}
            onOpenTeacherExample={(params) =>
              applyDeepLinkTarget(
                {
                  view: 'deep-study',
                  lectureNumber: params.lectureNumber,
                  cardId: params.cardId,
                  ruleId: params.ruleId,
                  recordingName: params.recordingName,
                  timestamp: params.timestamp,
                  fromApp: 'chart-moments',
                },
                'chart-moments',
              )
            }
            onAskTutorFromMoment={handleAskTutorFromMoment}
          />
        )}

        {currentView === 'live-marking' && (
          <Suspense fallback={<div role="status" className="p-4">Loading Live Marking…</div>}>
            <ChartWorkspace
              studyState={state}
              onJumpToRule={(ruleId) => {
                const targetRule = state.rules.find((r) => r.id === ruleId);
                if (!targetRule) return;
                const targetLec = state.lectures.find(
                  (l) => l.lectureNumber === targetRule.lectureNumber,
                );
                const firstCard = targetRule.relatedTopicCardId
                  ? targetLec?.topicCards.find((c) => c.id === targetRule.relatedTopicCardId)
                  : targetLec?.topicCards[0];
                setState((prev) => ({
                  ...prev,
                  progress: {
                    ...prev.progress,
                    lastView: 'deep-study',
                    lastLectureNumber: targetRule.lectureNumber,
                    lastRuleId: targetRule.id,
                    ...(firstCard ? { lastCardId: firstCard.id } : {}),
                  },
                }));
              }}
            />
          </Suspense>
        )}

        {currentView === 'market-sessions' && (
          <MarketSessionsView
            state={state}
            onPublishNewPack={() => handlePublishCoursePack()}
            onToggleDiffReviewed={handleToggleDiffReviewed}
            onAddSessionDiffs={handleAddSessionDiffs}
            onOpenImportFolder={() => setImportOpen(true)}
            onSimulateDeepLink={(qs) => {
              const target = parseTradyDeepLink(qs);
              if (target) applyDeepLinkTarget(target);
            }}
          />
        )}

        {currentView === 'open-questions' && (
          <OpenQuestionsView
            questions={state.openQuestions}
            onResolveQuestion={handleResolveQuestion}
            onJumpToClip={handleJumpToClipFromQuestion}
          />
        )}

        {currentView === 'search-glossary' && (
          <GlossarySearchView
            state={state}
            onOpenSearchResult={handleOpenSearchResult}
          />
        )}
      </main>

      {/* Modals */}
      <ChartLightbox
        open={lightboxState.open}
        onClose={() => setLightboxState({ open: false, mode: 'diagram' })}
        title={
          lightboxState.overrideTitle ??
          (lightboxState.mode === 'pdf'
            ? `${activeLecture.code} — Illustrated Quick Guide (PDF)`
            : activeCard?.title ?? activeLecture.title)
        }
        timestamp={
          lightboxState.overrideTimestamp ??
          (activeCard?.timestampVerified !== false && activeCard?.timestamp
            ? activeCard.timestamp
            : 'Timestamp unverified')
        }
        mode={lightboxState.mode}
        diagram={lightboxState.overrideImageUrl ? undefined : activeCard?.diagram}
        comparisonExamples={
          lightboxState.overrideImageUrl ? undefined : activeCard?.comparisonExamples
        }
        hasOriginalFrame={Boolean(
          activeLecture.assets.videoUrl?.startsWith('blob:') ||
            activeCard?.customImageUrl,
        )}
        originalFrameLabel={
          activeCard?.customImageName ?? activeLecture.assets.videoName
        }
        personalNote={
          state.progress.personalNotesByLecture[activeLecture.lectureNumber] ??
          ''
        }
        customImageUrl={lightboxState.overrideImageUrl ?? activeCard?.customImageUrl}
        customImageName={lightboxState.overrideImageName ?? activeCard?.customImageName}
        pdfUrl={lightboxState.overridePdfUrl ?? activeLecture.assets.pdfUrl}
        quizMasked={Boolean(activeQuiz && !quizRevealed)}
        markingMode={markingActive}
        markingRevealed={markingRevealed}
        isDemoFixture={
          effectiveMarkingCard
            ? isDemonstrationFixtureCard(
                activeLecture,
                effectiveMarkingCard,
                markingSurfaceMode,
              )
            : false
        }
      />

      <CodebookExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        rules={state.rules}
        state={state}
        onPublishCoursePack={(opts) => handlePublishCoursePack(opts)}
      />

      <FolderImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultLectureNumber={activeLecture.lectureNumber}
        defaultTarget={importDefaultTarget}
        onConfirmImport={handleConfirmFolderImport}
      />
    </div>
  );
}
