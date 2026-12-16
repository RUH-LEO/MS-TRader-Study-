import {
  DEFAULT_REFERENCE_COLLECTIONS,
  LECTURE_15_FIB_OPEN_QUESTION,
  VERIFIED_LECTURE_METADATA,
} from '../data/courseSeed';
import type {
  ApprovedRuleSnapshot,
  CandidateTextFileEntry,
  ClassifiedFolderImport,
  CodebookExportDocument,
  EvidenceStatus,
  FileRecognitionStatus,
  ImportedAssetSummary,
  ImportedFileAuditEntry,
  ImportReloadVerification,
  LectureRecord,
  OpenQuestion,
  RecordingAsset,
  ReferenceCollectionFileRecord,
  ReferenceCollectionId,
  ReferenceCollectionRecord,
  RuleReviewState,
  SearchResultItem,
  StudyDeskState,
  StudyIndexCardInput,
  StudyIndexDocument,
  StudyRule,
  TeachingMoment,
  TextImportRoleChoice,
  TopicCard,
  TranslationLine,
} from '../types/study';

export function parseTimestampSeconds(ts: string): number {
  const trimmed = ts.trim();
  if (!trimmed) return 0;
  const firstPart = trimmed.split(/(?:\bto\b|[-–—])/i)[0]?.trim() ?? '';
  const parts = firstPart.split(':').map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function evidenceStatusLabel(status: EvidenceStatus): string {
  switch (status) {
    case 'teacher-stated':
      return 'Teacher-stated';
    case 'our-interpretation':
      return 'Our interpretation';
    case 'unresolved':
      return 'Unresolved';
  }
}

export function reviewStateLabel(state: RuleReviewState): string {
  switch (state) {
    case 'draft':
      return 'Draft';
    case 'in-review':
      return 'In review';
    case 'approved':
      return 'Approved';
  }
}

function getRelativePath(file: File): string {
  return (
    (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
    file.name
  );
}

function isIgnoredSystemFile(file: File): boolean {
  const rel = getRelativePath(file).toLowerCase();
  const base = file.name.toLowerCase();
  return (
    base === '.ds_store' ||
    base === 'thumbs.db' ||
    base.startsWith('._') ||
    rel.includes('__macosx/')
  );
}

export function isContactSheetFilename(name: string, relPath = ''): boolean {
  const hay = `${name} ${relPath}`.toLowerCase();
  return /contact[\s_-]*sheet|thumb(?:nail)?s?[\s_-]*(?:sheet|grid)|sprite[\s_-]*sheet|preview[\s_-]*grid|overview[\s_-]*sheet|montage|collage|\bsheet[\s_-]*\d+/i.test(
    hay,
  );
}

export function isNonTitleAssetString(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length < 3) return true;
  if (isContactSheetFilename(cleaned)) return true;
  if (/\.(?:jpg|jpeg|png|webp|gif|svg|mp4|webm|mov|m4v|pdf|json|txt|md|srt|vtt)$/i.test(cleaned)) {
    return true;
  }
  const lower = cleaned.toLowerCase();
  return /^(?:mobile|video|guide|illustrated quick guide|quick guide|detailed study notes|study notes|notes|translation|working draft|translation working draft|translation draft|draft|recording|recording review|recording review - translation draft|transcript|unverified transcript|media index|study index|index|topic pictures|pictures|images|downloads|lecture\s*\d*|lec\s*\d+|l\d{1,2}|part\s*\d+|rec\s*\d+|clip\s*\d+|seg(?:ment)?\s*\d+)$/i.test(
    lower,
  );
}

export function extractLectureNumberFromNames(names: string[]): number | null {
  for (const raw of names) {
    const match = raw.match(/(?:lecture|lec|l)\s*[-_ ]*0*(\d{1,2})(?!\d)/i);
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (num >= 1 && num <= 18) return num;
    }
  }
  if (names.some((raw) => /\bfib[\s_-]*photo/i.test(raw))) {
    return 15;
  }
  return null;
}

export function detectReferenceCollectionTarget(
  names: string[],
): 'lecture' | ReferenceCollectionId {
  const joined = names.join(' ');
  const hasExplicitLecture = /(?:lecture|lec)\s*[-_ ]*0*\d{1,2}\b/i.test(joined);
  for (const raw of names) {
    const topFolder = raw.split('/')[0] ?? raw;
    if (/plan[\s_-]*z/i.test(topFolder)) {
      return 'plan-z';
    }
    if (
      /shared[\s_-]*course|shared[\s_-]*ref|course[\s_-]*ref/i.test(topFolder)
    ) {
      return 'shared-course';
    }
  }
  if (!hasExplicitLecture) {
    if (/\bplan[\s_-]*z\b/i.test(joined)) return 'plan-z';
    if (
      /\bshared[\s_-]*course[\s_-]*ref|\bsbt[\s_-]*handout|\bshared[\s_-]*ref/i.test(
        joined,
      )
    ) {
      return 'shared-course';
    }
  }
  return 'lecture';
}

function cleanTitleCandidate(raw: string): string {
  return raw
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/_[0-9a-f]{6,10}$/i, '')
    .replace(/^(?:lecture|lec|l)\s*[-_ ]*0*\d{1,2}\s*[-_|—–:]*\s*/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericAssetFilename(cleaned: string): boolean {
  return isNonTitleAssetString(cleaned);
}

export function extractLectureTitleFromNotes(
  notesText: string,
  lectureNumber?: number | null,
): string | null {
  const lines = notesText.split(/\r?\n/).slice(0, 8);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(
      /^(?:lecture|lec)\s*0*(\d{1,2})\s*[|—–:-]\s*(.+)$/i,
    );
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (lectureNumber && num !== lectureNumber) continue;
      const candidate = match[2].trim();
      if (
        candidate &&
        !/^pending$/i.test(candidate) &&
        !isNonTitleAssetString(candidate)
      ) {
        return candidate;
      }
    }
  }
  return null;
}

export function extractLectureTitleFromFilenames(files: File[]): string | null {
  // 1. Prefer meaningful parent folder names first (never asset image/transcript filenames)
  for (const file of files) {
    const rel = getRelativePath(file);
    const segments = rel.split('/').filter(Boolean);
    for (const seg of segments.slice(0, -1)) {
      const cleaned = cleanTitleCandidate(seg);
      if (!isGenericAssetFilename(cleaned)) {
        return cleaned;
      }
    }
  }

  // 2. Fallback to descriptive video or PDF filenames only (never JPG/PNG contact sheets, JSON, or TXT drafts)
  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (
      /\.(?:jpg|jpeg|png|webp|gif|svg|json|txt|md|srt|vtt)$/i.test(lower) ||
      isContactSheetFilename(file.name, getRelativePath(file))
    ) {
      continue;
    }
    const strippedPart = cleanTitleCandidate(file.name)
      .replace(/[-_ ]*(?:part|rec|clip)\s*\d+\b/gi, '')
      .replace(/[-_ ]*mobile\b/gi, '')
      .trim();
    if (!isGenericAssetFilename(strippedPart)) {
      return strippedPart;
    }
  }
  return null;
}

function scoreTranscriptCandidatePriority(fileName: string): number {
  const lower = fileName.toLowerCase();
  let score = 0;
  if (lower.includes('combined')) score += 100;
  if (lower.includes('english draft') || lower.includes('english_draft')) score += 60;
  if (lower.includes('transcript')) score += 50;
  if (lower.includes('recording review')) score += 45;
  if (lower.includes('translation') || lower.includes('translat')) score += 35;
  if (lower.includes('urdu')) score += 25;
  if (lower.includes('draft')) score += 15;
  if (lower.includes('detailed') || lower.includes('study note')) score -= 60;
  return score;
}

function scoreNotesCandidatePriority(fileName: string): number {
  const lower = fileName.toLowerCase();
  let score = 0;
  if (lower.includes('detailed') && lower.includes('note')) score += 100;
  if (lower.includes('study note')) score += 80;
  if (lower.includes('note')) score += 50;
  if (lower.includes('summary') || lower.includes('rule')) score += 30;
  if (lower.includes('translat') || lower.includes('transcript') || lower.includes('draft')) {
    score -= 50;
  }
  return score;
}

function isPrimaryTranscriptFilename(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    lower.includes('translat') ||
    lower.includes('transcript') ||
    lower.includes('draft') ||
    lower.includes('urdu') ||
    lower.includes('recording review')
  );
}

function isNotesFilename(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    lower.includes('note') ||
    lower.includes('study') ||
    lower.includes('detail') ||
    lower.includes('rule') ||
    lower.includes('summary')
  );
}

function resolveTextFileCandidates(
  entries: Array<{ file: File; relPath: string }>,
  roleOverrides?: Record<string, TextImportRoleChoice>,
): {
  candidateTextFiles: CandidateTextFileEntry[];
  detailedNotesFile: File | null;
  translationDraftFile: File | null;
  textAuditEntries: ImportedFileAuditEntry[];
} {
  if (entries.length === 0) {
    return {
      candidateTextFiles: [],
      detailedNotesFile: null,
      translationDraftFile: null,
      textAuditEntries: [],
    };
  }

  let detailedNotesFile: File | null = null;
  let translationDraftFile: File | null = null;
  const assignedMap = new Map<string, { role: TextImportRoleChoice; reason: string }>();

  if (roleOverrides && Object.keys(roleOverrides).length > 0) {
    let chosenTranscriptKey: string | null = null;
    let chosenNotesKey: string | null = null;

    for (const item of entries) {
      const key = item.relPath || item.file.name;
      const requested = roleOverrides[key] ?? roleOverrides[item.file.name] ?? 'skip';
      if (requested === 'transcript' && !chosenTranscriptKey) {
        chosenTranscriptKey = key;
        translationDraftFile = item.file;
        assignedMap.set(key, {
          role: 'transcript',
          reason: 'Selected by operator as Primary Transcript (working draft).',
        });
      } else if (requested === 'notes' && !chosenNotesKey) {
        chosenNotesKey = key;
        detailedNotesFile = item.file;
        assignedMap.set(key, {
          role: 'notes',
          reason: 'Selected by operator as Detailed Study Notes.',
        });
      } else if (requested === 'transcript' && chosenTranscriptKey) {
        assignedMap.set(key, {
          role: 'skip',
          reason: `Skipped because another file already holds the Primary Transcript role.`,
        });
      } else if (requested === 'notes' && chosenNotesKey) {
        assignedMap.set(key, {
          role: 'skip',
          reason: `Skipped because another file already holds the Detailed Study Notes role.`,
        });
      } else {
        assignedMap.set(key, {
          role: 'skip',
          reason: 'Skipped by operator selection.',
        });
      }
    }
  } else {
    // Automatic assignment: keep Detailed Study Notes separate from Primary Transcript,
    // and mark extra draft/note files as 'skip' so multiple transcripts can be chosen explicitly.
    const sortedByNotes = [...entries].sort(
      (a, b) => scoreNotesCandidatePriority(b.file.name) - scoreNotesCandidatePriority(a.file.name),
    );
    const explicitNotes = sortedByNotes.find(
      (e) => isNotesFilename(e.file.name) && !isPrimaryTranscriptFilename(e.file.name),
    );
    const notesChoice =
      explicitNotes ??
      sortedByNotes.find((e) => !isPrimaryTranscriptFilename(e.file.name));

    if (notesChoice) {
      detailedNotesFile = notesChoice.file;
      assignedMap.set(notesChoice.relPath || notesChoice.file.name, {
        role: 'notes',
        reason: isNotesFilename(notesChoice.file.name)
          ? 'Recognized as structured lecture Detailed Study Notes.'
          : 'Recognized as lecture study notes text.',
      });
    }

    const remainingForTranscript = entries
      .filter((e) => e.file !== detailedNotesFile)
      .sort(
        (a, b) =>
          scoreTranscriptCandidatePriority(b.file.name) -
          scoreTranscriptCandidatePriority(a.file.name),
      );

    const transcriptChoice =
      remainingForTranscript.find((e) => isPrimaryTranscriptFilename(e.file.name)) ??
      remainingForTranscript[0];

    if (transcriptChoice) {
      translationDraftFile = transcriptChoice.file;
      assignedMap.set(transcriptChoice.relPath || transcriptChoice.file.name, {
        role: 'transcript',
        reason:
          transcriptChoice.file.name.toLowerCase().includes('combined')
            ? 'Recognized as Primary Combined English Transcript (preserves Part headings & Whisper timestamps; unverified draft).'
            : isPrimaryTranscriptFilename(transcriptChoice.file.name)
              ? 'Recognized as Primary Transcript (unverified translated draft).'
              : 'Assigned as Primary Transcript.',
      });
    }

    for (const item of entries) {
      const key = item.relPath || item.file.name;
      if (assignedMap.has(key)) continue;
      if (translationDraftFile) {
        assignedMap.set(key, {
          role: 'skip',
          reason: `Skipped automatically because "${translationDraftFile.name}" was selected as Primary Transcript. Use the text-role chooser if you want this file as Transcript or Study Notes.`,
        });
      } else {
        assignedMap.set(key, {
          role: 'skip',
          reason: 'Skipped extra text file (use the text-role chooser to assign it).',
        });
      }
    }
  }

  const candidateTextFiles: CandidateTextFileEntry[] = entries.map((item) => {
    const key = item.relPath || item.file.name;
    const assigned = assignedMap.get(key) ?? {
      role: 'skip' as TextImportRoleChoice,
      reason: 'Skipped.',
    };
    return {
      file: item.file,
      fileName: item.file.name,
      relativePath: item.relPath,
      assignedRole: assigned.role,
      autoReason: assigned.reason,
    };
  });

  const textAuditEntries: ImportedFileAuditEntry[] = candidateTextFiles.map((c) => ({
    fileName: c.fileName,
    relativePath: c.relativePath,
    disposition: c.assignedRole === 'skip' ? 'skipped' : 'recognized',
    assignedRole:
      c.assignedRole === 'transcript'
        ? 'Primary Transcript (unverified draft)'
        : c.assignedRole === 'notes'
          ? 'Detailed Study Notes'
          : 'Skipped text file',
    reason: c.autoReason,
  }));

  return {
    candidateTextFiles,
    detailedNotesFile,
    translationDraftFile,
    textAuditEntries,
  };
}

export function reclassifyImportedTextFiles(
  classified: ClassifiedFolderImport,
  roleOverrides: Record<string, TextImportRoleChoice>,
): ClassifiedFolderImport {
  const candidates = classified.candidateTextFiles ?? [];
  if (candidates.length === 0) return classified;

  const {
    candidateTextFiles,
    detailedNotesFile,
    translationDraftFile,
    textAuditEntries,
  } = resolveTextFileCandidates(
    candidates.map((c) => ({ file: c.file, relPath: c.relativePath })),
    roleOverrides,
  );

  const textFileSet = new Set(candidates.map((c) => c.relativePath));
  const nonTextAudit = classified.fileAudit.filter(
    (entry) => !textFileSet.has(entry.relativePath),
  );

  return {
    ...classified,
    detailedNotesFile,
    translationDraftFile,
    candidateTextFiles,
    fileAudit: [...nonTextAudit, ...textAuditEntries],
  };
}

export function classifyImportedFiles(
  files: File[],
  forcedTarget?: 'lecture' | ReferenceCollectionId,
): ClassifiedFolderImport {
  const videoFiles: File[] = [];
  let pdfFile: File | null = null;
  const pdfFiles: File[] = [];
  const topicImageFiles: File[] = [];
  const contactSheetFiles: File[] = [];
  let studyIndexFile: File | null = null;
  const textCandidateEntries: Array<{ file: File; relPath: string }> = [];
  const unsupportedSubtitleFiles: NonNullable<
    ClassifiedFolderImport['unsupportedSubtitleFiles']
  > = [];
  const unrecognizedFiles: File[] = [];
  const fileAudit: ImportedFileAuditEntry[] = [];

  const candidateNames: string[] = [];
  const validFiles: File[] = [];

  for (const file of files) {
    const relPath = getRelativePath(file);
    if (isIgnoredSystemFile(file)) {
      fileAudit.push({
        fileName: file.name,
        relativePath: relPath,
        disposition: 'ignored',
        assignedRole: 'System metadata',
        reason: 'Ignored macOS/Windows system metadata file automatically.',
      });
      continue;
    }
    validFiles.push(file);
    candidateNames.push(relPath);
  }

  const targetCollection =
    forcedTarget ?? detectReferenceCollectionTarget(candidateNames);
  const isReferenceCollection =
    targetCollection === 'plan-z' || targetCollection === 'shared-course';

  for (const file of validFiles) {
    const relPath = getRelativePath(file);
    const lower = file.name.toLowerCase();

    if (
      lower.endsWith('.mp4') ||
      lower.endsWith('.webm') ||
      lower.endsWith('.mov') ||
      lower.endsWith('.m4v')
    ) {
      if (isReferenceCollection) {
        unrecognizedFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'skipped',
          assignedRole: 'Video in reference folder',
          reason:
            'Skipped video file inside a reference-set import; import videos inside a Lecture 01–18 folder instead.',
        });
      } else {
        videoFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'recognized',
          assignedRole: 'Video recording',
          reason: 'Recognized as lecture video recording.',
        });
      }
      continue;
    }

    if (lower.endsWith('.pdf')) {
      if (isReferenceCollection || !pdfFile) {
        if (!pdfFile) pdfFile = file;
        pdfFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'recognized',
          assignedRole: isReferenceCollection
            ? 'Reference PDF / handout'
            : 'Illustrated PDF guide',
          reason: isReferenceCollection
            ? 'Recognized as PDF handout / reference sheet.'
            : 'Recognized as illustrated lecture PDF guide.',
        });
      } else {
        unrecognizedFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'rejected',
          assignedRole: 'Duplicate PDF (not loaded)',
          reason: `Rejected because "${pdfFile.name}" was already assigned as the PDF guide for this lecture.`,
        });
      }
      continue;
    }

    if (
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp')
    ) {
      const isFibPhoto = /\bfib[\s_-]*photo/i.test(`${file.name} ${relPath}`);
      if (!isReferenceCollection && !isFibPhoto && isContactSheetFilename(file.name, relPath)) {
        contactSheetFiles.push(file);
        unrecognizedFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'rejected',
          assignedRole: 'Contact sheet / overview grid (excluded)',
          reason:
            'Rejected from topic picture cards and lecture title detection because filename is a contact sheet / thumbnail grid rather than an individual topic diagram.',
        });
      } else {
        topicImageFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'recognized',
          assignedRole: isReferenceCollection
            ? 'Reference screenshot / visual card'
            : isFibPhoto
              ? 'Lecture 15 Fib reference frame'
              : 'Topic picture frame',
          reason: isReferenceCollection
            ? 'Recognized as reference screenshot / visual question card.'
            : isFibPhoto
              ? 'Recognized as Lecture 15 Fibonacci reference frame (saved locally in browser).'
              : 'Recognized as an individual topic diagram / frame image.',
        });
      }
      continue;
    }

    if (lower.endsWith('.json')) {
      if (isReferenceCollection) {
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'recognized',
          assignedRole: 'Reference manifest JSON',
          reason: 'Recognized as reference set JSON file.',
        });
        continue;
      }
      const isIgnoredConfigJson =
        /^(?:package|package-lock|tsconfig|eslint|prettier|vite)/i.test(lower);
      const looksLikeIndex =
        lower === 'index.json' ||
        lower === 'media-index.json' ||
        lower === 'media_index.json' ||
        lower.includes('index') ||
        lower.includes('media') ||
        lower.includes('study') ||
        lower.includes('lecture') ||
        lower.includes('catalog') ||
        lower.includes('manifest');

      if (isIgnoredConfigJson) {
        unrecognizedFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'rejected',
          assignedRole: 'Workspace config JSON',
          reason: 'Rejected because filename matches workspace build configuration rather than a lecture index.',
        });
      } else if (looksLikeIndex) {
        const isPrimaryName =
          lower === 'index.json' ||
          lower === 'media-index.json' ||
          lower === 'media_index.json';
        if (!studyIndexFile) {
          studyIndexFile = file;
          fileAudit.push({
            fileName: file.name,
            relativePath: relPath,
            disposition: 'recognized',
            assignedRole: 'Study / media index JSON',
            reason: 'Recognized as lecture study / media index file (pending JSON schema validation).',
          });
        } else if (
          isPrimaryName &&
          studyIndexFile.name.toLowerCase() !== 'index.json'
        ) {
          const prevName = studyIndexFile.name;
          const prevAudit = fileAudit.find(
            (a) => a.fileName === prevName && a.disposition === 'recognized',
          );
          if (prevAudit) {
            prevAudit.disposition = 'rejected';
            prevAudit.assignedRole = 'Superseded JSON file';
            prevAudit.reason = `Rejected because "${file.name}" takes precedence as primary lecture index.`;
          }
          unrecognizedFiles.push(studyIndexFile);
          studyIndexFile = file;
          fileAudit.push({
            fileName: file.name,
            relativePath: relPath,
            disposition: 'recognized',
            assignedRole: 'Study / media index JSON',
            reason: 'Recognized as primary lecture study / media index file.',
          });
        } else {
          unrecognizedFiles.push(file);
          fileAudit.push({
            fileName: file.name,
            relativePath: relPath,
            disposition: 'rejected',
            assignedRole: 'Extra index JSON (not loaded)',
            reason: `Rejected because "${studyIndexFile.name}" was already assigned as the lecture index.`,
          });
        }
      } else {
        unrecognizedFiles.push(file);
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'rejected',
          assignedRole: 'Unrecognized JSON',
          reason:
            'Rejected because JSON filename does not indicate a study or media index (expected index.json, media-index.json, or *study*/*.lecture*.json).',
        });
      }
      continue;
    }

    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      if (isReferenceCollection) {
        textCandidateEntries.push({ file, relPath });
        fileAudit.push({
          fileName: file.name,
          relativePath: relPath,
          disposition: 'recognized',
          assignedRole: 'Reference text / notes',
          reason: 'Recognized as reference text sheet or notes.',
        });
      } else {
        textCandidateEntries.push({ file, relPath });
      }
      continue;
    }

    if (lower.endsWith('.srt') || lower.endsWith('.vtt')) {
      const ext = lower.slice(lower.lastIndexOf('.'));
      const subReason = `Unsupported subtitle file (${ext}): MS Study Desk does not parse ${ext} files directly. Choose the matching .txt English transcript (for example "English draft.txt" or "Combined English transcript.txt").`;
      unrecognizedFiles.push(file);
      unsupportedSubtitleFiles.push({
        name: file.name,
        relativePath: relPath,
        ext,
        reason: subReason,
      });
      fileAudit.push({
        fileName: file.name,
        relativePath: relPath,
        disposition: 'rejected',
        assignedRole: `Unsupported subtitle (${ext})`,
        reason: subReason,
      });
      continue;
    }

    unrecognizedFiles.push(file);
    const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '(none)';
    fileAudit.push({
      fileName: file.name,
      relativePath: relPath,
      disposition: 'rejected',
      assignedRole: `Unsupported file (${ext})`,
      reason: `Rejected: unsupported file extension (${ext}) for import.`,
    });
  }

  let detailedNotesFile: File | null = null;
  let translationDraftFile: File | null = null;
  let candidateTextFiles: CandidateTextFileEntry[] = [];

  if (!isReferenceCollection && textCandidateEntries.length > 0) {
    const resolved = resolveTextFileCandidates(textCandidateEntries);
    candidateTextFiles = resolved.candidateTextFiles;
    detailedNotesFile = resolved.detailedNotesFile;
    translationDraftFile = resolved.translationDraftFile;
    fileAudit.push(...resolved.textAuditEntries);
  } else if (isReferenceCollection && textCandidateEntries.length > 0) {
    candidateTextFiles = textCandidateEntries.map((item) => ({
      file: item.file,
      fileName: item.file.name,
      relativePath: item.relPath,
      assignedRole: 'notes',
      autoReason: 'Reference text document.',
    }));
  }

  videoFiles.sort((a, b) =>
    getRelativePath(a).localeCompare(getRelativePath(b), undefined, {
      numeric: true,
      sensitivity: 'base',
    }),
  );

  topicImageFiles.sort((a, b) =>
    getRelativePath(a).localeCompare(getRelativePath(b), undefined, {
      numeric: true,
      sensitivity: 'base',
    }),
  );

  const detectedLectureNumber = isReferenceCollection
    ? null
    : extractLectureNumberFromNames(candidateNames);
  const detectedLectureTitle = isReferenceCollection
    ? null
    : extractLectureTitleFromFilenames(validFiles) ??
      (detectedLectureNumber
        ? VERIFIED_LECTURE_METADATA[detectedLectureNumber]?.title ?? null
        : null);

  return {
    targetCollection,
    detectedLectureNumber,
    detectedLectureTitle,
    videoFile: videoFiles[0] ?? null,
    videoFiles,
    pdfFile,
    ...(pdfFiles.length > 0 ? { pdfFiles } : {}),
    topicImageFiles,
    ...(contactSheetFiles.length > 0 ? { contactSheetFiles } : {}),
    detailedNotesFile,
    translationDraftFile,
    studyIndexFile,
    ...(candidateTextFiles.length > 0 ? { candidateTextFiles } : {}),
    ...(unsupportedSubtitleFiles.length > 0 ? { unsupportedSubtitleFiles } : {}),
    unrecognizedFiles,
    fileAudit,
  };
}

export function validateClassifiedStudyIndex(
  classified: ClassifiedFolderImport,
  rawJson: string | null,
): ClassifiedFolderImport {
  if (!classified.studyIndexFile) return classified;
  const idxFile = classified.studyIndexFile;
  const relPath = getRelativePath(idxFile);

  let rejectReason: string | null = null;
  let parsedDoc: StudyIndexDocument | null = null;

  if (!rawJson || !rawJson.trim()) {
    rejectReason = 'Rejected: index JSON file is empty.';
  } else {
    try {
      JSON.parse(rawJson);
      parsedDoc = parseStudyIndexJson(rawJson);
      if (!parsedDoc) {
        rejectReason =
          'Rejected: JSON does not contain recognizable topicCards/cards or recordings/parts/segments media-index entries.';
      }
    } catch {
      rejectReason = 'Rejected: malformed JSON syntax — could not parse index file.';
    }
  }

  if (rejectReason || !parsedDoc) {
    const nextAudit = classified.fileAudit.map((entry) =>
      entry.fileName === idxFile.name && entry.relativePath === relPath
        ? {
            ...entry,
            disposition: 'rejected' as const,
            assignedRole: 'Invalid / unsupported JSON index',
            reason: rejectReason ?? 'Rejected: unrecognized index schema.',
          }
        : entry,
    );
    const nextUnrecognized = classified.unrecognizedFiles.some(
      (f) => f.name === idxFile.name,
    )
      ? classified.unrecognizedFiles
      : [...classified.unrecognizedFiles, idxFile];
    return {
      ...classified,
      studyIndexFile: null,
      unrecognizedFiles: nextUnrecognized,
      fileAudit: nextAudit,
    };
  }

  const nextAudit = classified.fileAudit.map((entry) =>
    entry.fileName === idxFile.name && entry.relativePath === relPath
      ? {
          ...entry,
          disposition: 'recognized' as const,
          assignedRole:
            parsedDoc.recordings && parsedDoc.recordings.length > 0
              ? 'Study & media index JSON'
              : 'Study index JSON',
          reason: `Validated ${parsedDoc.topicCards.length} topic/segment entry(ies)${
            parsedDoc.recordings && parsedDoc.recordings.length > 0
              ? ` across ${parsedDoc.recordings.length} recording part(s)`
              : ''
          }.`,
        }
      : entry,
  );

  const cleanDocTitle =
    parsedDoc.title && !isNonTitleAssetString(parsedDoc.title)
      ? parsedDoc.title
      : null;

  return {
    ...classified,
    detectedLectureNumber:
      classified.detectedLectureNumber ?? parsedDoc.lectureNumber ?? null,
    detectedLectureTitle: cleanDocTitle ?? classified.detectedLectureTitle,
    fileAudit: nextAudit,
  };
}

function matchRecordingNameFromMarker(
  markerText: string,
  recordings: RecordingAsset[] = [],
): string | undefined {
  if (!markerText.trim()) return undefined;
  const lowerMarker = markerText.toLowerCase();

  // 1. Direct filename match inside marker text when recordings are loaded
  const byExact = recordings.find((r) =>
    lowerMarker.includes(r.name.toLowerCase()),
  );
  if (byExact) return byExact.name;

  // 2. Match explicit Part N / Recording N / REC-N against loaded recordings
  const partMatch = lowerMarker.match(
    /\b(?:part|recording|rec|clip|video|segment)\s*[-_#:.]?\s*0*(\d{1,2})\b/i,
  );
  if (partMatch && recordings.length > 0) {
    const partNum = Number.parseInt(partMatch[1], 10);
    const byPartName = recordings.find((r) =>
      new RegExp(`(?:part|rec|clip|p)\\s*[-_ ]*0*${partNum}(?!\\d)`, 'i').test(
        r.name,
      ),
    );
    if (byPartName) return byPartName.name;
    if (partNum >= 1 && partNum <= recordings.length) {
      return recordings[partNum - 1].name;
    }
  }

  // 3. Even when MP4s are not loaded yet, capture an explicit ".mp4/.mov/.webm" header line
  const mp4Match = markerText.match(/([^\s|\\/]+\.(?:mp4|mov|webm|m4v))\b/i);
  if (mp4Match) {
    return mp4Match[1].trim();
  }

  return undefined;
}

function extractPartLabelFromHeader(trimmed: string): string | undefined {
  const bracketPart = trimmed.match(/\[(?:part|recording|rec)\s*0*(\d{1,2})\]/i);
  if (bracketPart) {
    return `Part ${Number.parseInt(bracketPart[1], 10)}`;
  }
  const headingPart = trimmed.match(
    /^(?:#+|=+|-+|\()?\s*(?:part|recording)\s*0*(\d{1,2})\b/i,
  );
  if (headingPart && trimmed.length <= 120 && !/\d{1,2}:[0-5]\d\.\d{3}/.test(trimmed)) {
    return `Part ${Number.parseInt(headingPart[1], 10)}`;
  }
  return undefined;
}

function isWhisperPreambleLine(trimmed: string): boolean {
  if (/^Local Whisper\b/i.test(trimmed)) return true;
  if (/^Times (?:are|refer to)\b/i.test(trimmed)) return true;
  if (/^Video\s+\d{1,2}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,3})?\s*\|/i.test(trimmed)) return true;
  if (/^Urdu-English speech\b/i.test(trimmed)) return true;
  if (/^={3,}$|^-{3,}$/.test(trimmed)) return true;
  if (
    /^Lecture\s+0?\d{1,2}\s*(?:\||—|–|-)\s*/i.test(trimmed) &&
    !/\d{1,2}:[0-5]\d/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

export function parseTranslationDraftLines(
  rawText: string,
  recordings: RecordingAsset[] = [],
): TranslationLine[] {
  const lines = rawText.split(/\r?\n/);
  const parsed: TranslationLine[] = [];
  let currentRecordingName: string | undefined = undefined;
  let currentPartLabel: string | undefined = undefined;
  let pendingTimestamp: string | null = null;
  let pendingRecName: string | undefined = undefined;
  let pendingPartLabel: string | undefined = undefined;

  const detectSectionSwitch = (
    trimmed: string,
  ): { recordingName?: string; partLabel?: string } | null => {
    const partLabel = extractPartLabelFromHeader(trimmed);
    const matchedRec = matchRecordingNameFromMarker(trimmed, recordings);
    const isStandaloneRecFile = /\.(?:mp4|mov|webm|m4v)$/i.test(trimmed);
    const looksLikeHeading =
      Boolean(partLabel) ||
      isStandaloneRecFile ||
      (/^(?:#+|=+|-+|\[|\()?(?:part|recording|rec|video|section|clip)\b/i.test(
        trimmed,
      ) &&
        Boolean(matchedRec)) ||
      (recordings.some((r) => trimmed.toLowerCase() === r.name.toLowerCase())) ||
      (Boolean(matchedRec) && trimmed.length <= 96 && !/\d{1,2}:[0-5]\d/.test(trimmed));

    if (!looksLikeHeading) return null;
    return {
      ...(matchedRec ? { recordingName: matchedRec } : {}),
      ...(partLabel ? { partLabel } : {}),
    };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      pendingTimestamp = null;
      pendingRecName = undefined;
      pendingPartLabel = undefined;
      continue;
    }

    const sectionSwitch = detectSectionSwitch(trimmed);
    if (sectionSwitch) {
      if (sectionSwitch.partLabel) {
        currentPartLabel = sectionSwitch.partLabel;
      }
      if (sectionSwitch.recordingName) {
        currentRecordingName = sectionSwitch.recordingName;
      }
      pendingTimestamp = null;
      pendingRecName = currentRecordingName;
      pendingPartLabel = currentPartLabel;
      if (!/^\[\d{1,2}:[0-5]\d/.test(trimmed) && !/^\d{1,2}:[0-5]\d/.test(trimmed)) {
        continue;
      }
    }

    if (isWhisperPreambleLine(trimmed)) {
      continue;
    }

    // Strip optional leading bullet or "[Part N]" prefix while capturing part tag
    let working = trimmed.replace(/^[-*•]\s*/, '');
    let lineRec = currentRecordingName;
    let linePart = currentPartLabel;
    const prefixPartMatch = working.match(
      /^\[([^\]]*(?:part|recording|rec|\.mp4|\.mov|\.webm)[^\]]*)\]\s*(.+)$/i,
    );
    if (prefixPartMatch) {
      lineRec =
        matchRecordingNameFromMarker(prefixPartMatch[1], recordings) ?? lineRec;
      linePart =
        extractPartLabelFromHeader(`[${prefixPartMatch[1]}]`) ?? linePart;
      working = prefixPartMatch[2].trim();
    }

    const normalizeParsedTs = (rawTs: string): string =>
      /^00:([0-5]\d:[0-5]\d)$/.test(rawTs) ? rawTs.slice(3) : rawTs;

    // Standalone timestamp line (supports Whisper .mmm ranges like "[00:00:05.680 - 00:00:29.060]")
    const standaloneTs = working.match(
      /^[\[(]?(\d{1,2}:[0-5]\d(?::[0-5]\d)?)(?:\.\d{1,3})?(?:\s*[-–—]\s*\d{1,2}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,3})?)?[\])|:\s]*$/,
    );
    if (standaloneTs) {
      pendingTimestamp = normalizeParsedTs(standaloneTs[1]);
      pendingRecName = lineRec;
      pendingPartLabel = linePart;
      continue;
    }

    // Timestamped line: "[00:00:05.680 - 00:00:29.060] text", "01:15 text", "[01:15] text", "01:15 - 02:00 | text"
    const match = working.match(
      /^[\[(]?(\d{1,2}:[0-5]\d(?::[0-5]\d)?)(?:\.\d{1,3})?(?:\s*[-–—]\s*\d{1,2}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,3})?)?[\])]?(?:\s*[—–\-:|]|\s+)\s*(.+)$/,
    );
    if (match) {
      const text = match[2].trim();
      const inlineRec = matchRecordingNameFromMarker(working, recordings) ?? lineRec;
      if (text) {
        parsed.push({
          timestamp: normalizeParsedTs(match[1]),
          text,
          timestampVerified: true,
          ...(inlineRec ? { recordingName: inlineRec } : {}),
          ...(linePart ? { partLabel: linePart } : {}),
        });
      }
      pendingTimestamp = null;
      continue;
    }

    // Line immediately following a standalone timestamp line
    if (pendingTimestamp) {
      parsed.push({
        timestamp: pendingTimestamp,
        text: working,
        timestampVerified: true,
        ...(pendingRecName ? { recordingName: pendingRecName } : {}),
        ...(pendingPartLabel ? { partLabel: pendingPartLabel } : {}),
      });
      pendingTimestamp = null;
      continue;
    }
  }

  // Fallback for unverified transcripts that contain readable review lines without leading timestamps
  if (parsed.length === 0) {
    let fallbackRec: string | undefined = undefined;
    let fallbackPart: string | undefined = undefined;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || isWhisperPreambleLine(trimmed)) continue;
      if (
        /^(?:lecture|recording review|unverified transcript)\b/i.test(trimmed) &&
        trimmed.length < 72 &&
        !/[.?!]/.test(trimmed)
      ) {
        const headerRec = matchRecordingNameFromMarker(trimmed, recordings);
        const headerPart = extractPartLabelFromHeader(trimmed);
        if (headerRec) fallbackRec = headerRec;
        if (headerPart) fallbackPart = headerPart;
        continue;
      }
      const sectionSwitch = detectSectionSwitch(trimmed);
      if (sectionSwitch) {
        if (sectionSwitch.recordingName) fallbackRec = sectionSwitch.recordingName;
        if (sectionSwitch.partLabel) fallbackPart = sectionSwitch.partLabel;
        continue;
      }
      const inlineTs = trimmed.match(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/);
      parsed.push({
        timestamp: inlineTs ? inlineTs[1] : '',
        timestampVerified: Boolean(inlineTs),
        text: trimmed.replace(/^[-*•]\s*/, ''),
        ...(fallbackRec ? { recordingName: fallbackRec } : {}),
        ...(fallbackPart ? { partLabel: fallbackPart } : {}),
      });
    }
  }

  return parsed;
}

export interface ParsedTopicBlock {
  timestamp: string;
  endTimestamp?: string;
  title: string;
  body: string;
  prompt: string;
  moments: TeachingMoment[];
}

const HEADER_CLUSTER_REGEX =
  /^(?:#+\s*)?(\[?\d{1,2}:[0-5]\d(?::[0-5]\d)?\]?(?:\s*(?:\bto\b|\band\b|[-–—,&])\s*\[?\d{1,2}:[0-5]\d(?::[0-5]\d)?\]?)*)\s*(?:\||—|–|-|:)\s*(.+)$/i;

const BULLET_HEADER_CLUSTER_REGEX =
  /^[-*•]\s+(\[?\d{1,2}:[0-5]\d(?::[0-5]\d)?\]?(?:\s*(?:\bto\b|\band\b|[-–—,&])\s*\[?\d{1,2}:[0-5]\d(?::[0-5]\d)?\]?)*)\s*(?:\||—|–|-|:)\s*(.+)$/i;

function parseHeaderTimestampCluster(cluster: string): {
  timestamp: string;
  endTimestamp?: string;
  pairedTimestamps: string[];
} {
  const cleaned = cluster.trim();
  const rangeOnlyMatch = cleaned.match(
    /^\[?(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\]?\s*(?:\bto\b|[-–—])\s*\[?(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\]?$/i,
  );
  if (rangeOnlyMatch) {
    return {
      timestamp: rangeOnlyMatch[1],
      endTimestamp: rangeOnlyMatch[2],
      pairedTimestamps: [],
    };
  }

  const allTs = Array.from(
    cleaned.matchAll(/(\d{1,2}:[0-5]\d(?::[0-5]\d)?)/g),
  ).map((m) => m[1]);

  return {
    timestamp: allTs[0] ?? '00:00',
    pairedTimestamps: allTs.slice(1),
  };
}

function cleanHeadingTitle(raw: string): string {
  return raw
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function summarizeTitleFromText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const dashSplit = clean.split(/\s+[—–:]\s+/);
  if (dashSplit.length >= 2 && dashSplit[0].length <= 65) {
    return dashSplit[0].trim();
  }
  const sentence = clean.split(/(?<=[.!?])\s+/)[0] ?? clean;
  if (sentence.length <= 65) return sentence.replace(/[.!?]+$/, '');
  return `${sentence.slice(0, 62).trim()}…`;
}

function extractSubMomentsFromBodyLines(
  bodyLines: string[],
  parentStartTimestamp: string,
  parentEndTimestamp?: string,
  pairedTimestamps: string[] = [],
  parentTitle = '',
): TeachingMoment[] {
  const startSec = parseTimestampSeconds(parentStartTimestamp);
  const endSec = parentEndTimestamp
    ? parseTimestampSeconds(parentEndTimestamp)
    : null;
  const seenSecs = new Set<number>([startSec]);
  if (endSec !== null) seenSecs.add(endSec);

  const momentsBySec = new Map<number, TeachingMoment>();

  // First register any paired timestamps from headings like "05:05 and 10:02 | Repetition and uncertainty"
  for (const pts of pairedTimestamps) {
    const pSec = parseTimestampSeconds(pts);
    if (seenSecs.has(pSec)) continue;
    seenSecs.add(pSec);
    momentsBySec.set(pSec, {
      id: `M-${pts}`,
      timestamp: pts,
      label: parentTitle || `Moment at ${pts}`,
      summary: parentTitle
        ? `${parentTitle} — second documented timestamp (${pts}).`
        : `Documented moment at ${pts}.`,
    });
  }

  for (const rawLine of bodyLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Check structured bullet moment: "- 31:40 — Position sizing check"
    const bulletMatch = trimmed.match(BULLET_HEADER_CLUSTER_REGEX);
    if (bulletMatch) {
      const cluster = parseHeaderTimestampCluster(bulletMatch[1]);
      const ts = cluster.timestamp;
      const sec = parseTimestampSeconds(ts);
      const tail = cleanHeadingTitle(bulletMatch[2]);
      if (!seenSecs.has(sec)) {
        seenSecs.add(sec);
        momentsBySec.set(sec, {
          id: `M-${ts}`,
          timestamp: ts,
          label: summarizeTitleFromText(tail),
          summary: tail,
        });
      } else if (momentsBySec.has(sec)) {
        momentsBySec.set(sec, {
          ...momentsBySec.get(sec)!,
          label: summarizeTitleFromText(tail),
          summary: tail,
        });
      }
      continue;
    }

    // 2. Check inline timestamps inside prose ("At 15:33 the instructor...", "compare at 22:28-22:58")
    const matches = Array.from(
      trimmed.matchAll(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/g),
    );
    if (matches.length === 0) continue;

    for (let idx = 0; idx < matches.length; idx++) {
      const ts = matches[idx][1];
      const sec = parseTimestampSeconds(ts);
      const cleanSummary = trimmed
        .replace(/^[-*•]\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (momentsBySec.has(sec)) {
        // Enrich paired-timestamp moment summary with prose context if available
        const existingMoment = momentsBySec.get(sec)!;
        if (existingMoment.summary?.includes('second documented timestamp')) {
          momentsBySec.set(sec, {
            ...existingMoment,
            summary: cleanSummary,
          });
        }
        continue;
      }

      if (seenSecs.has(sec)) continue;
      // If line contains "22:28-22:58", treat the start of the inline range as the moment and skip immediate end of that range
      const fullMatchEnd = (matches[idx].index ?? 0) + ts.length;
      const nextMatch = matches[idx + 1];
      if (
        nextMatch &&
        /^\s*(?:\bto\b|[-–—])\s*$/i.test(
          trimmed.slice(fullMatchEnd, nextMatch.index ?? fullMatchEnd),
        )
      ) {
        seenSecs.add(parseTimestampSeconds(nextMatch[1]));
      }
      seenSecs.add(sec);

      momentsBySec.set(sec, {
        id: `M-${ts}`,
        timestamp: ts,
        label: summarizeTitleFromText(cleanSummary),
        summary: cleanSummary,
      });
    }
  }

  return Array.from(momentsBySec.entries())
    .sort(([a], [b]) => a - b)
    .map(([, moment]) => moment);
}

export function parseNotesIntoTopicBlocks(
  rawNotes: string,
  translationLines: TranslationLine[] = [],
): ParsedTopicBlock[] {
  const rawLines = rawNotes
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim().length > 0);

  // If the file uses non-bulleted top-level headings, keep bulleted lines nested inside their parent block.
  // Only treat unindented bullet headings as top-level headings when no non-bulleted headings exist.
  const hasNonBulletHeaders = rawLines.some(
    (l) => !/^\s/.test(l) && HEADER_CLUSTER_REGEX.test(l.trim()),
  );

  const isTopLevelHeader = (rawLine: string): RegExpMatchArray | null => {
    const isIndented = /^\s/.test(rawLine);
    const trimmed = rawLine.trim();
    if (hasNonBulletHeaders) {
      return !isIndented ? trimmed.match(HEADER_CLUSTER_REGEX) : null;
    }
    return (
      trimmed.match(HEADER_CLUSTER_REGEX) ??
      (!isIndented ? trimmed.match(BULLET_HEADER_CLUSTER_REGEX) : null)
    );
  };

  const topicBlocks: ParsedTopicBlock[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const headerMatch = isTopLevelHeader(rawLines[i]);
    if (headerMatch) {
      const { timestamp, endTimestamp, pairedTimestamps } =
        parseHeaderTimestampCluster(headerMatch[1]);
      const rawTail = cleanHeadingTitle(headerMatch[2]);
      const bodyParts: string[] = [];
      let j = i + 1;
      while (
        j < rawLines.length &&
        !isTopLevelHeader(rawLines[j]) &&
        !/^RULE NOTEBOOK/i.test(rawLines[j].trim())
      ) {
        bodyParts.push(rawLines[j]);
        j++;
      }

      const trimmedBodyParts = bodyParts.map((b) => b.trim()).filter(Boolean);

      // Support single-line "18:59 — Retail sentiment: ..." or multi-line blocks
      let title = rawTail;
      let body = trimmedBodyParts[0] ?? '';
      if (!body && rawTail.includes(':')) {
        const colonIdx = rawTail.indexOf(':');
        const left = rawTail.slice(0, colonIdx).trim();
        const right = rawTail.slice(colonIdx + 1).trim();
        if (left.length >= 3 && left.length <= 64 && right.length > 0) {
          title = left;
          body = right;
        }
      }
      if (!body && rawTail.length > 72) {
        title = summarizeTitleFromText(rawTail);
        body = rawTail;
      }

      const moments = extractSubMomentsFromBodyLines(
        bodyParts,
        timestamp,
        endTimestamp,
        pairedTimestamps,
        title,
      );

      topicBlocks.push({
        timestamp,
        ...(endTimestamp ? { endTimestamp } : {}),
        title,
        body: body || rawTail,
        prompt:
          trimmedBodyParts[1] ??
          `Pause at ${timestamp} and check what is visible on the candle chart before advancing.`,
        moments,
      });
      i = j - 1;
    }
  }

  // Also scan prose lines for explicit inline timestamps (e.g. "At 28:11 the slide gives 1-2%...")
  // when not already captured by header blocks.
  if (topicBlocks.length === 0 && rawLines.length > 0) {
    const seenTs = new Set<string>();
    for (const rawLine of rawLines) {
      const line = rawLine.trim();
      const inlineMatches = line.matchAll(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/g);
      for (const m of inlineMatches) {
        const ts = m[1];
        if (seenTs.has(ts)) continue;
        seenTs.add(ts);
        topicBlocks.push({
          timestamp: ts,
          title: summarizeTitleFromText(line),
          body: line,
          prompt: `Pause at ${ts} and verify this point directly against the recording.`,
          moments: [],
        });
      }
    }
  }

  // Fallback to timestamped translation draft lines if study notes produced none
  if (topicBlocks.length === 0 && translationLines.length > 0) {
    const step =
      translationLines.length > 10 ? Math.ceil(translationLines.length / 8) : 1;
    for (let i = 0; i < translationLines.length; i += step) {
      const line = translationLines[i];
      topicBlocks.push({
        timestamp: line.timestamp,
        title: summarizeTitleFromText(line.text),
        body: line.text,
        prompt: `Verify working draft translation at ${line.timestamp} against the video frame.`,
        moments: [],
      });
    }
  }

  // Sort chronologically by timestamp while preserving relative order for ties
  topicBlocks.sort(
    (a, b) => parseTimestampSeconds(a.timestamp) - parseTimestampSeconds(b.timestamp),
  );

  return topicBlocks;
}

function matchesVerifiedKeywords(
  block: { title: string; body: string },
  keywords?: string[],
): boolean {
  if (!keywords || keywords.length === 0) return false;
  const hay = `${block.title} ${block.body}`.toLowerCase();
  return keywords.some((kw) => hay.includes(kw.toLowerCase()));
}

function findVerifiedLabelForTimestamp(
  lectureNumber: number,
  timestamp: string,
): string | null {
  const meta = VERIFIED_LECTURE_METADATA[lectureNumber];
  if (!meta) return null;
  const targetSec = parseTimestampSeconds(timestamp);

  const momentMatch = meta.moments?.find(
    (m) => Math.abs(parseTimestampSeconds(m.timestamp) - targetSec) <= 5,
  );
  if (momentMatch) return momentMatch.label;

  const topicMatch = meta.topics.find(
    (t) => Math.abs(parseTimestampSeconds(t.timestamp) - targetSec) <= 15,
  );
  return topicMatch ? topicMatch.title : null;
}

function mergeVerifiedMetadataIntoTopicBlocks(
  lectureNumber: number,
  parsedBlocks: ParsedTopicBlock[],
): ParsedTopicBlock[] {
  const meta = VERIFIED_LECTURE_METADATA[lectureNumber];
  if (!meta) return parsedBlocks;

  const merged = parsedBlocks.map((block) => {
    const blockSec = parseTimestampSeconds(block.timestamp);
    // A verified moment inside a range has its own label and timestamp.
    const matchingMetaTopic = meta.topics.find(
      (topic) => parseTimestampSeconds(topic.timestamp) === blockSec,
    );

    const updatedMoments = block.moments.map((m) => {
      const verifiedMomentLabel = findVerifiedLabelForTimestamp(
        lectureNumber,
        m.timestamp,
      );
      return verifiedMomentLabel ? { ...m, label: verifiedMomentLabel } : m;
    });

    if (!matchingMetaTopic) {
      return updatedMoments !== block.moments
        ? { ...block, moments: updatedMoments }
        : block;
    }

    // Preserve raw note title in body if it differs from the verified label and isn't already mentioned
    const rawTitleLower = block.title.toLowerCase();
    const verifiedTitleLower = matchingMetaTopic.title.toLowerCase();
    const nextBody =
      rawTitleLower !== verifiedTitleLower &&
      !block.body.toLowerCase().includes(rawTitleLower)
        ? `${block.title} — ${block.body}`
        : block.body;

    return {
      ...block,
      timestamp: matchingMetaTopic.timestamp,
      ...(matchingMetaTopic.endTimestamp && !block.endTimestamp
        ? { endTimestamp: matchingMetaTopic.endTimestamp }
        : {}),
      title: matchingMetaTopic.title,
      body: nextBody || matchingMetaTopic.summary,
      moments: updatedMoments,
    };
  });

  for (const metaTopic of meta.topics) {
    const metaSec = parseTimestampSeconds(metaTopic.timestamp);
    const alreadyCoveredByTimestamp = merged.some(
      (b) => Math.abs(parseTimestampSeconds(b.timestamp) - metaSec) <= 15,
    );
    const alreadyCoveredByRangeAndTopic = merged.some((b) => {
      if (!b.endTimestamp) return false;
      const startSec = parseTimestampSeconds(b.timestamp);
      const endSec = parseTimestampSeconds(b.endTimestamp);
      return (
        metaSec >= startSec &&
        metaSec <= endSec &&
        matchesVerifiedKeywords(b, metaTopic.keywords)
      );
    });

    if (!alreadyCoveredByTimestamp && !alreadyCoveredByRangeAndTopic) {
      merged.push({
        timestamp: metaTopic.timestamp,
        ...(metaTopic.endTimestamp ? { endTimestamp: metaTopic.endTimestamp } : {}),
        title: metaTopic.title,
        body: metaTopic.summary,
        prompt: `Pause at ${metaTopic.timestamp} and verify "${metaTopic.title}" directly against the recording.`,
        moments: [],
      });
    }
  }

  merged.sort(
    (a, b) => parseTimestampSeconds(a.timestamp) - parseTimestampSeconds(b.timestamp),
  );

  return merged;
}

export function buildLectureMoments(
  lectureNumber: number,
  cards: TopicCard[],
): TeachingMoment[] {
  const meta = VERIFIED_LECTURE_METADATA[lectureNumber];
  const bySecond = new Map<number, TeachingMoment>();

  // 1. Curated verified moments for this lecture
  for (const m of meta?.moments ?? []) {
    const sec = parseTimestampSeconds(m.timestamp);
    if (!bySecond.has(sec)) {
      bySecond.set(sec, {
        id: `L${String(lectureNumber).padStart(2, '0')}-M-${m.timestamp}`,
        timestamp: m.timestamp,
        label: m.label,
        summary: m.summary,
      });
    }
  }

  // 2. Separately documented moments inside each topic card (preferring verified labels if present)
  for (const card of cards) {
    for (const m of card.moments ?? []) {
      const sec = parseTimestampSeconds(m.timestamp);
      const verifiedLabel = findVerifiedLabelForTimestamp(
        lectureNumber,
        m.timestamp,
      );
      if (!bySecond.has(sec)) {
        bySecond.set(sec, {
          ...m,
          label: verifiedLabel ?? m.label,
          parentTopicId: card.id,
        });
      } else {
        const existing = bySecond.get(sec)!;
        if (!existing.parentTopicId) {
          existing.parentTopicId = card.id;
        }
      }
    }
  }

  return Array.from(bySecond.values()).sort(
    (a, b) => parseTimestampSeconds(a.timestamp) - parseTimestampSeconds(b.timestamp),
  );
}

function allocateSequentialId(prefix: string, used: Set<string>): string {
  let n = 1;
  while (used.has(`${prefix}${String(n).padStart(2, '0')}`)) {
    n++;
  }
  const id = `${prefix}${String(n).padStart(2, '0')}`;
  used.add(id);
  return id;
}

function normalizeImageRefPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .toLowerCase();
}

function getPathBasename(normalizedPath: string): string {
  const parts = normalizedPath.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? normalizedPath;
}

export function matchTopicImageForCard(
  card: { imagePath?: string; customImageName?: string },
  idx: number,
  topicImages: Array<{ name: string; url: string; path?: string }>,
): { name: string; url: string; path?: string } | undefined {
  if (topicImages.length === 0) return undefined;
  const rawRef = card.imagePath?.trim() || card.customImageName?.trim();
  if (rawRef) {
    const normRef = normalizeImageRefPath(rawRef);
    const refBase = getPathBasename(normRef);

    // 1. Prefer exact normalized relative path or suffix path match
    const pathMatch = topicImages.find((img) => {
      const imgPath = normalizeImageRefPath(img.path || img.name);
      return (
        imgPath === normRef ||
        imgPath.endsWith(`/${normRef}`) ||
        normRef.endsWith(`/${imgPath}`)
      );
    });
    if (pathMatch) return pathMatch;

    // 2. Fallback to exact filename (basename) match
    const baseMatch = topicImages.find((img) => {
      const imgBase = getPathBasename(normalizeImageRefPath(img.path || img.name));
      return imgBase === refBase || img.name.toLowerCase() === refBase;
    });
    if (baseMatch) return baseMatch;

    // When an explicit imagePath was requested, do not mismatch a different card's JPG by index
    if (card.imagePath?.trim()) {
      return undefined;
    }
  }
  return topicImages[idx];
}

function parseFiniteSeconds(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return val;
  }
  if (typeof val === 'string' && /^\d+(?:\.\d+)?$/.test(val.trim())) {
    const parsed = Number.parseFloat(val.trim());
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

function isValidFormattedTimestamp(ts: string): boolean {
  return /^\d{1,2}:[0-5]\d(?::[0-5]\d)?$/.test(ts.trim());
}

function extractFirstSecondsCandidate(item: Record<string, unknown>): number | undefined {
  const keys = [
    'seconds',
    'startSeconds',
    'timeSeconds',
    'timestampSeconds',
    'offsetSeconds',
    'videoSeconds',
    'frameSeconds',
  ] as const;
  for (const key of keys) {
    const parsed = parseFiniteSeconds(item[key]);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function extractFirstTimestampStringCandidate(
  item: Record<string, unknown>,
): string | undefined {
  const keys = ['timestamp', 'time', 'startTime', 'mmss'] as const;
  for (const key of keys) {
    const val = item[key];
    if (typeof val === 'string' && isValidFormattedTimestamp(val)) {
      return val.trim();
    }
  }
  return undefined;
}

function resolveIndexTimestamp(
  rawTimestamp: unknown,
  rawSeconds: unknown,
  fallbackSeconds?: unknown,
): string | undefined {
  const numSec =
    parseFiniteSeconds(rawSeconds) ?? parseFiniteSeconds(fallbackSeconds);
  const strTs =
    typeof rawTimestamp === 'string' && isValidFormattedTimestamp(rawTimestamp)
      ? rawTimestamp.trim()
      : undefined;

  if (numSec !== undefined && numSec > 0) {
    if (!strTs || parseTimestampSeconds(strTs) === 0) {
      return formatTimestamp(Math.round(numSec));
    }
  }

  if (strTs) {
    return strTs;
  }

  if (numSec !== undefined) {
    return formatTimestamp(Math.round(numSec));
  }

  return undefined;
}

function resolveRecordingNameFromItem(
  item: Record<string, unknown>,
  recordings: Array<{ id?: string; name: string }> = [],
): string | undefined {
  const keys = [
    'recordingName',
    'recording',
    'videoFile',
    'videoName',
    'fileName',
    'filename',
    'file',
    'part',
  ] as const;
  for (const k of keys) {
    const v = item[k];
    if (typeof v === 'string' && v.trim()) {
      const trimmed = v.trim();
      const matched =
        recordings.find((r) => r.name.toLowerCase() === trimmed.toLowerCase()) ??
        recordings.find((r) => r.id?.toLowerCase() === trimmed.toLowerCase());
      return matched?.name ?? trimmed;
    }
    if (typeof v === 'number' && Number.isFinite(v) && v >= 1) {
      const idx = Math.floor(v) - 1;
      if (recordings[idx]) return recordings[idx].name;
    }
  }
  const partIdxVal = item.partIndex ?? item.recordingIndex;
  if (typeof partIdxVal === 'number' && Number.isFinite(partIdxVal) && partIdxVal >= 1) {
    const rec = recordings[Math.floor(partIdxVal) - 1];
    if (rec) return rec.name;
  }
  return undefined;
}

function parseMediaIndexRecordingList(
  parsed: Record<string, unknown>,
): Array<{
  id?: string;
  name: string;
  durationSeconds?: number;
  durationLabel?: string;
  rawItem: Record<string, unknown>;
}> {
  const rawArr = Array.isArray(parsed.recordings)
    ? parsed.recordings
    : Array.isArray(parsed.parts)
      ? parsed.parts
      : Array.isArray(parsed.videos)
        ? parsed.videos
        : Array.isArray(parsed.files)
          ? parsed.files
          : Array.isArray(parsed.media)
            ? parsed.media
            : [];
  const results: Array<{
    id?: string;
    name: string;
    durationSeconds?: number;
    durationLabel?: string;
    rawItem: Record<string, unknown>;
  }> = [];
  for (const entry of rawArr) {
    if (typeof entry === 'string' && entry.trim()) {
      results.push({ name: entry.trim(), rawItem: { name: entry.trim() } });
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const rawName =
      (typeof r.name === 'string' && r.name.trim()) ||
      (typeof r.fileName === 'string' && r.fileName.trim()) ||
      (typeof r.filename === 'string' && r.filename.trim()) ||
      (typeof r.file === 'string' && r.file.trim()) ||
      (typeof r.path === 'string' && r.path.split('/').pop()?.trim()) ||
      '';
    if (!rawName) continue;
    const durSec =
      parseFiniteSeconds(r.durationSeconds) ??
      parseFiniteSeconds(r.duration_seconds) ??
      parseFiniteSeconds(r.lengthSeconds);
    const durLabel =
      (typeof r.durationLabel === 'string' && r.durationLabel.trim()) ||
      (typeof r.duration === 'string' && isValidFormattedTimestamp(r.duration)
        ? r.duration.trim()
        : durSec !== undefined
          ? formatTimestamp(Math.round(durSec))
          : undefined);
    results.push({
      ...(typeof r.id === 'string' && r.id.trim() ? { id: r.id.trim() } : {}),
      name: rawName,
      ...(durSec !== undefined ? { durationSeconds: durSec } : {}),
      ...(durLabel ? { durationLabel: durLabel } : {}),
      rawItem: r,
    });
  }
  return results;
}

export function parseStudyIndexJson(rawText: string): StudyIndexDocument | null {
  if (!rawText.trim()) return null;
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    const mediaRecItems = parseMediaIndexRecordingList(parsed);
    const recordings =
      mediaRecItems.length > 0
        ? mediaRecItems.map(({ id, name, durationSeconds, durationLabel }) => ({
            ...(id ? { id } : {}),
            name,
            ...(durationSeconds !== undefined ? { durationSeconds } : {}),
            ...(durationLabel ? { durationLabel } : {}),
          }))
        : undefined;

    let rawCards: Array<Record<string, unknown>> | null = Array.isArray(parsed.topicCards)
      ? (parsed.topicCards as Array<Record<string, unknown>>)
      : Array.isArray(parsed.cards)
        ? (parsed.cards as Array<Record<string, unknown>>)
        : null;

    // Support media-index schemas without explicit topicCards (e.g. segments, chapters, entries, items, timeline, per-recording nested segments)
    if (!rawCards || rawCards.length === 0) {
      const synthesized: Array<Record<string, unknown>> = [];

      const nestedKeys = ['segments', 'chapters', 'topics', 'moments', 'timestamps', 'entries', 'events', 'markers'] as const;
      for (let rIdx = 0; rIdx < mediaRecItems.length; rIdx++) {
        const recItem = mediaRecItems[rIdx];
        let addedForRec = false;
        for (const k of nestedKeys) {
          const arr = recItem.rawItem[k];
          if (Array.isArray(arr) && arr.length > 0) {
            arr.forEach((seg, sIdx) => {
              if (!seg || typeof seg !== 'object') return;
              const segObj = seg as Record<string, unknown>;
              synthesized.push({
                id:
                  (typeof segObj.id === 'string' && segObj.id.trim()) ||
                  `SEG-P${rIdx + 1}-${String(sIdx + 1).padStart(2, '0')}`,
                title:
                  (typeof segObj.title === 'string' && segObj.title.trim()) ||
                  (typeof segObj.label === 'string' && segObj.label.trim()) ||
                  (typeof segObj.topic === 'string' && segObj.topic.trim()) ||
                  (typeof segObj.name === 'string' && segObj.name.trim()) ||
                  `${recItem.name} — Segment ${sIdx + 1}`,
                recordingName: recItem.name,
                ...segObj,
              });
              addedForRec = true;
            });
          }
        }
        if (!addedForRec) {
          // Allow part-level media-index entry (if no top-level segments exist later)
          synthesized.push({
            id: recItem.id || `PART-${String(rIdx + 1).padStart(2, '0')}`,
            title:
              (typeof recItem.rawItem.title === 'string' &&
                recItem.rawItem.title.trim() &&
                !isNonTitleAssetString(recItem.rawItem.title))
                ? recItem.rawItem.title.trim()
                : `Recording Part ${rIdx + 1}: ${recItem.name}`,
            recordingName: recItem.name,
            seconds: parseFiniteSeconds(recItem.rawItem.startSeconds) ?? 0,
            ...(recItem.durationLabel ? { endTimestamp: recItem.durationLabel } : {}),
            ...(typeof recItem.rawItem.summary === 'string'
              ? { summary: recItem.rawItem.summary }
              : recItem.durationLabel
                ? { summary: `Recording segment ${recItem.name} (${recItem.durationLabel}).` }
                : { summary: `Recording segment ${recItem.name}.` }),
            _partFallback: true,
          });
        }
      }

      const topSegmentKeys = ['segments', 'chapters', 'entries', 'items', 'timeline', 'timestamps', 'topics'] as const;
      const topSegments: Array<Record<string, unknown>> = [];
      for (const key of topSegmentKeys) {
        const arr = parsed[key];
        if (Array.isArray(arr) && arr.length > 0) {
          arr.forEach((entry, eIdx) => {
            if (!entry || typeof entry !== 'object') return;
            const obj = entry as Record<string, unknown>;
            const recName = resolveRecordingNameFromItem(obj, recordings ?? []);
            topSegments.push({
              id:
                (typeof obj.id === 'string' && obj.id.trim()) ||
                `IDX-${String(eIdx + 1).padStart(2, '0')}`,
              title:
                (typeof obj.title === 'string' && obj.title.trim()) ||
                (typeof obj.label === 'string' && obj.label.trim()) ||
                (typeof obj.topic === 'string' && obj.topic.trim()) ||
                (typeof obj.name === 'string' && obj.name.trim()) ||
                `Segment ${eIdx + 1}`,
              ...(recName ? { recordingName: recName } : {}),
              ...obj,
            });
          });
          break;
        }
      }

      if (topSegments.length > 0) {
        // Prefer explicit top-level segments over generic part-only fallbacks
        const nonFallback = synthesized.filter((s) => !s._partFallback);
        rawCards = nonFallback.length > 0 ? [...nonFallback, ...topSegments] : topSegments;
      } else if (synthesized.length > 0) {
        rawCards = synthesized;
      }
    }

    if (!rawCards) return null;

    const topicCards: StudyIndexCardInput[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const item = rawCards[i];
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
      const title =
        (typeof item.title === 'string' && item.title.trim()) ||
        (typeof item.label === 'string' && item.label.trim()) ||
        '';
      const resolvedSeconds = extractFirstSecondsCandidate(item);
      const rawTsStr = extractFirstTimestampStringCandidate(item);
      const resolvedTs = resolveIndexTimestamp(rawTsStr, resolvedSeconds);
      if (!id || !title) continue;

      const resolvedEndTimestamp = resolveIndexTimestamp(
        item.endTimestamp ?? item.endTime ?? item.end,
        item.endSeconds,
      );
      const resolvedWatchExampleTimestamp = resolveIndexTimestamp(
        item.watchExampleTimestamp,
        item.watchExampleSeconds,
      );

      // Cross-check Watch Example timestamp when card timestamp is absent or ambiguous 00:00 without seconds===0
      let effectiveTs = resolvedTs ?? '';
      let timestampVerified = Boolean(resolvedTs);
      if (
        (!effectiveTs ||
          (parseTimestampSeconds(effectiveTs) === 0 && resolvedSeconds === undefined)) &&
        resolvedWatchExampleTimestamp &&
        parseTimestampSeconds(resolvedWatchExampleTimestamp) > 0
      ) {
        effectiveTs = resolvedWatchExampleTimestamp;
        timestampVerified = true;
      }
      if (item.timestampVerified === false) {
        timestampVerified = false;
      }

      const rawImagePath =
        (typeof item.imagePath === 'string' && item.imagePath) ||
        (typeof item.image === 'string' && item.image) ||
        (typeof item.picturePath === 'string' && item.picturePath) ||
        (typeof item.imageFile === 'string' && item.imageFile) ||
        undefined;

      const shortExplanation =
        (typeof item.shortExplanation === 'string' && item.shortExplanation) ||
        (typeof item.summary === 'string' && item.summary) ||
        (typeof item.plainMeaning === 'string' && item.plainMeaning) ||
        (typeof item.description === 'string' && item.description) ||
        undefined;

      const cardRecordingName = resolveRecordingNameFromItem(item, recordings ?? []);

      const rawMoments = Array.isArray(item.moments)
        ? item.moments
            .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
            .map((m) => {
              const mSec = extractFirstSecondsCandidate(m);
              const mTs = resolveIndexTimestamp(
                extractFirstTimestampStringCandidate(m),
                mSec,
              );
              const mRec = resolveRecordingNameFromItem(m, recordings ?? []) ?? cardRecordingName;
              return {
                ...(typeof m.id === 'string' ? { id: m.id } : {}),
                timestamp: mTs ?? '',
                timestampVerified: Boolean(mTs),
                ...(mSec !== undefined ? { seconds: mSec } : {}),
                ...(mRec ? { recordingName: mRec } : {}),
                label: typeof m.label === 'string' ? m.label : '',
                ...(typeof m.summary === 'string' ? { summary: m.summary } : {}),
              };
            })
            .filter((m) => m.label.trim().length > 0 && Boolean(m.timestamp))
        : undefined;

      topicCards.push({
        id,
        title,
        timestamp: effectiveTs,
        timestampVerified,
        ...(resolvedSeconds !== undefined ? { seconds: resolvedSeconds } : {}),
        ...(cardRecordingName ? { recordingName: cardRecordingName } : {}),
        ...(resolvedEndTimestamp ? { endTimestamp: resolvedEndTimestamp } : {}),
        ...(resolvedWatchExampleTimestamp
          ? { watchExampleTimestamp: resolvedWatchExampleTimestamp }
          : {}),
        ...(rawImagePath ? { imagePath: rawImagePath.trim() } : {}),
        ...(shortExplanation ? { shortExplanation: shortExplanation.trim() } : {}),
        ...(typeof item.replayCheckPrompt === 'string'
          ? { replayCheckPrompt: item.replayCheckPrompt.trim() }
          : {}),
        ...(typeof item.visibleNow === 'string'
          ? { visibleNow: item.visibleNow.trim() }
          : {}),
        ...(typeof item.waitingFor === 'string'
          ? { waitingFor: item.waitingFor.trim() }
          : {}),
        ...(typeof item.invalidation === 'string'
          ? { invalidation: item.invalidation.trim() }
          : {}),
        ...(typeof item.linkedRuleId === 'string' && item.linkedRuleId.trim()
          ? { linkedRuleId: item.linkedRuleId.trim() }
          : {}),
        ...(rawMoments && rawMoments.length > 0 ? { moments: rawMoments } : {}),
        ...(item.quiz && typeof item.quiz === 'object'
          ? { quiz: item.quiz as StudyIndexCardInput['quiz'] }
          : {}),
      });
    }

    if (topicCards.length === 0) return null;

    let lectureNumber =
      typeof parsed.lectureNumber === 'number' &&
      Number.isFinite(parsed.lectureNumber)
        ? parsed.lectureNumber
        : undefined;
    if (!lectureNumber && typeof parsed.lectureCode === 'string') {
      const m = parsed.lectureCode.match(/(\d{1,2})/);
      if (m) lectureNumber = Number.parseInt(m[1], 10);
    }

    const topMoments = Array.isArray(parsed.moments)
      ? parsed.moments
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => {
            const mSec = extractFirstSecondsCandidate(m);
            const mTs = resolveIndexTimestamp(
              extractFirstTimestampStringCandidate(m),
              mSec,
            );
            const mRec = resolveRecordingNameFromItem(m, recordings ?? []);
            return {
              ...(typeof m.id === 'string' ? { id: m.id } : {}),
              timestamp: mTs ?? '',
              timestampVerified: Boolean(mTs),
              ...(mSec !== undefined ? { seconds: mSec } : {}),
              ...(mRec ? { recordingName: mRec } : {}),
              label: typeof m.label === 'string' ? m.label : '',
              ...(typeof m.summary === 'string' ? { summary: m.summary } : {}),
              ...(typeof m.parentTopicId === 'string'
                ? { parentTopicId: m.parentTopicId }
                : {}),
            };
          })
          .filter((m) => m.label.trim().length > 0 && Boolean(m.timestamp))
      : undefined;

    const rawRules = Array.isArray(parsed.rules)
      ? (parsed.rules
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
          .map((r) => {
            const ruleTs = resolveIndexTimestamp(
              extractFirstTimestampStringCandidate(r),
              extractFirstSecondsCandidate(r),
            );
            const recName = resolveRecordingNameFromItem(r, recordings ?? []);
            return {
              ...r,
              ...(ruleTs ? { timestamp: ruleTs } : {}),
              ...(recName ? { recordingName: recName } : {}),
            };
          }) as StudyIndexDocument['rules'])
      : undefined;

    const rawIndexTitle =
      (typeof parsed.title === 'string' && parsed.title.trim()) ||
      (typeof parsed.lectureTitle === 'string' && parsed.lectureTitle.trim()) ||
      '';
    const cleanTitle =
      rawIndexTitle && !isNonTitleAssetString(rawIndexTitle)
        ? rawIndexTitle
        : undefined;

    return {
      ...(lectureNumber ? { lectureNumber } : {}),
      ...(typeof parsed.lectureCode === 'string'
        ? { lectureCode: parsed.lectureCode }
        : {}),
      ...(cleanTitle ? { title: cleanTitle } : {}),
      ...(typeof parsed.subtitle === 'string' && parsed.subtitle.trim()
        ? { subtitle: parsed.subtitle.trim() }
        : {}),
      ...(typeof parsed.durationSeconds === 'number'
        ? { durationSeconds: parsed.durationSeconds }
        : {}),
      ...(typeof parsed.durationLabel === 'string'
        ? { durationLabel: parsed.durationLabel }
        : {}),
      ...(recordings && recordings.length > 0 ? { recordings } : {}),
      topicCards,
      ...(topMoments && topMoments.length > 0 ? { moments: topMoments } : {}),
      ...(rawRules && rawRules.length > 0 ? { rules: rawRules } : {}),
    };
  } catch {
    return null;
  }
}

function normalizeMatchWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function findMatchingNotesTimestampForCard(
  idxCard: StudyIndexCardInput,
  noteBlocks: ParsedTopicBlock[],
): string | undefined {
  if (noteBlocks.length === 0) return undefined;
  const cardTitleLower = idxCard.title.toLowerCase().trim();
  const exact = noteBlocks.find((b) => b.title.toLowerCase().trim() === cardTitleLower);
  if (exact && exact.timestamp) return exact.timestamp;

  const cardWords = new Set(normalizeMatchWords(idxCard.title));
  if (cardWords.size === 0) return undefined;
  let bestBlock: ParsedTopicBlock | undefined;
  let bestScore = 0;
  for (const block of noteBlocks) {
    const bWords = normalizeMatchWords(block.title);
    const overlap = bWords.filter((w) => cardWords.has(w)).length;
    const score = overlap / Math.max(cardWords.size, bWords.length, 1);
    if (overlap >= 2 && score > bestScore && score >= 0.5) {
      bestScore = score;
      bestBlock = block;
    }
  }
  return bestBlock?.timestamp;
}

function buildTopicCardsFromStudyIndex(
  lectureNumber: number,
  studyIndex: StudyIndexDocument,
  topicImages: Array<{ name: string; url: string; path?: string }>,
  existingCards: TopicCard[],
  rawNotes = '',
  translationLines: TranslationLine[] = [],
  recordings: RecordingAsset[] = [],
): TopicCard[] {
  const padLec = String(lectureNumber).padStart(2, '0');
  const existingById = new Map(existingCards.map((c) => [c.id, c]));
  const total = studyIndex.topicCards.length;
  const noteBlocks = rawNotes.trim()
    ? parseNotesIntoTopicBlocks(rawNotes, translationLines)
    : [];

  return studyIndex.topicCards.map((idxCard, idx) => {
    const existing = existingById.get(idxCard.id);
    const matchedImg = matchTopicImageForCard(
      { imagePath: idxCard.imagePath, customImageName: existing?.customImageName },
      idx,
      topicImages,
    );

    // Cross-check card timestamp vs numeric seconds vs matching notes heading before falling back
    let effectiveTimestamp = idxCard.timestamp;
    let timestampVerified = idxCard.timestampVerified ?? Boolean(idxCard.timestamp);
    const hasExplicitZeroSeconds = idxCard.seconds === 0;
    const notesMatchTs = findMatchingNotesTimestampForCard(idxCard, noteBlocks);
    const notesMatchSec = notesMatchTs ? parseTimestampSeconds(notesMatchTs) : undefined;
    const watchSec = idxCard.watchExampleTimestamp
      ? parseTimestampSeconds(idxCard.watchExampleTimestamp)
      : undefined;

    const isUnbackedZero =
      effectiveTimestamp === '00:00' &&
      !hasExplicitZeroSeconds &&
      ((notesMatchSec !== undefined && notesMatchSec > 0) ||
        (watchSec !== undefined && watchSec > 0));

    if (!effectiveTimestamp || isUnbackedZero) {
      if (notesMatchTs && (notesMatchSec! > 0 || !effectiveTimestamp)) {
        effectiveTimestamp = notesMatchTs;
        timestampVerified = true;
      } else if (
        idxCard.watchExampleTimestamp &&
        (watchSec! > 0 || !effectiveTimestamp)
      ) {
        effectiveTimestamp = idxCard.watchExampleTimestamp;
        timestampVerified = true;
      } else if (!effectiveTimestamp && idxCard.moments?.[0]?.timestamp) {
        effectiveTimestamp = idxCard.moments[0].timestamp;
        timestampVerified = true;
      }
    }

    // If timestamp is genuinely missing, keep empty + timestampVerified=false (never synthesize 00:00)
    if (!effectiveTimestamp) {
      timestampVerified = false;
    }

    const linkedRuleId =
      idxCard.linkedRuleId ||
      existing?.linkedRuleId ||
      `L${padLec}-R${String(idx + 1).padStart(2, '0')}`;
    const displayTs = timestampVerified && effectiveTimestamp ? effectiveTimestamp : 'Timestamp unverified';
    const existingShortIsZeroPlaceholder =
      existing?.shortExplanation?.endsWith('(00:00).') &&
      effectiveTimestamp !== '00:00';
    const shortExplanation =
      idxCard.shortExplanation ||
      (!existingShortIsZeroPlaceholder ? existing?.shortExplanation : undefined) ||
      `${idxCard.title} (${displayTs}).`;

    const watchTs = timestampVerified
      ? idxCard.watchExampleTimestamp ?? (effectiveTimestamp || undefined)
      : idxCard.watchExampleTimestamp;

    const existingPromptIsZeroPlaceholder =
      existing?.replayCheckPrompt?.startsWith('Pause at 00:00 ') &&
      effectiveTimestamp !== '00:00';

    const resolvedRecordingName =
      idxCard.recordingName ?? existing?.recordingName ?? recordings[0]?.name;

    const initialMoments: TeachingMoment[] = (idxCard.moments ?? []).map(
      (m, mIdx) => ({
        id: m.id ?? `${idxCard.id}-M${String(mIdx + 1).padStart(2, '0')}`,
        timestamp: m.timestamp,
        timestampVerified: m.timestampVerified ?? Boolean(m.timestamp),
        ...(m.recordingName || resolvedRecordingName
          ? { recordingName: m.recordingName ?? resolvedRecordingName }
          : {}),
        label: m.label,
        ...(m.summary ? { summary: m.summary } : {}),
        parentTopicId: idxCard.id,
      }),
    );

    const updatedSubtitle = `Lecture ${padLec} · ${displayTs}${
      timestampVerified && idxCard.endTimestamp ? `–${idxCard.endTimestamp}` : ''
    }`;

    return {
      id: idxCard.id,
      lectureNumber,
      indexNumber: idx + 1,
      totalInLecture: total,
      title: idxCard.title,
      timestamp: effectiveTimestamp,
      timestampVerified,
      ...(resolvedRecordingName ? { recordingName: resolvedRecordingName } : {}),
      ...(idxCard.endTimestamp ? { endTimestamp: idxCard.endTimestamp } : {}),
      ...(watchTs ? { watchExampleTimestamp: watchTs } : {}),
      shortExplanation,
      replayCheckPrompt:
        idxCard.replayCheckPrompt ||
        (!existingPromptIsZeroPlaceholder
          ? existing?.replayCheckPrompt
          : undefined) ||
        (timestampVerified
          ? `Pause at ${effectiveTimestamp} and verify "${idxCard.title}" against the chart and recording.`
          : `Inspect "${idxCard.title}" against the recording (timestamp unverified).`),
      visibleNow:
        idxCard.visibleNow ||
        (!existingShortIsZeroPlaceholder ? existing?.visibleNow : undefined) ||
        shortExplanation,
      waitingFor:
        idxCard.waitingFor ||
        existing?.waitingFor ||
        'Verify this observation against the recording before drafting a codebook rule.',
      invalidation:
        idxCard.invalidation ||
        existing?.invalidation ||
        'Document any invalidation or opposite boundary condition from the recording.',
      linkedRuleId,
      diagram: existing?.diagram
        ? {
            ...existing.diagram,
            title: idxCard.title,
            subtitle:
              existing.diagram.timeframeLabel === 'Study Index Picture Card'
                ? updatedSubtitle
                : existing.diagram.subtitle,
          }
        : {
            id: `diag-l${lectureNumber}-${idxCard.id.toLowerCase()}`,
            title: idxCard.title,
            subtitle: updatedSubtitle,
            timeframeLabel: 'Study Index Picture Card',
            candles: [],
            levels: [],
            annotations: [],
          },
      ...(idxCard.imagePath ? { imagePath: idxCard.imagePath } : {}),
      customImageUrl: matchedImg?.url,
      customImageName: matchedImg?.name,
      ...(initialMoments.length > 0 ? { moments: initialMoments } : {}),
      quiz: idxCard.quiz ?? existing?.quiz,
    };
  });
}

function findOwningCardIndexForMoment(
  cards: TopicCard[],
  momentSec: number,
): number {
  if (cards.length === 0) return -1;
  // 1. Check cards with explicit endTimestamp range
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (!c.endTimestamp) continue;
    const start = parseTimestampSeconds(c.timestamp);
    const end = parseTimestampSeconds(c.endTimestamp);
    if (momentSec >= start && momentSec <= end) {
      return i;
    }
  }
  // 2. Otherwise attach to nearest preceding card
  let bestIdx = 0;
  let bestStart = -1;
  for (let i = 0; i < cards.length; i++) {
    const start = parseTimestampSeconds(cards[i].timestamp);
    if (start <= momentSec && start >= bestStart) {
      bestStart = start;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function attachExtraTxtMomentsToStudyIndexCards(
  lectureNumber: number,
  cards: TopicCard[],
  rawNotes: string,
  translationLines: TranslationLine[],
  indexTopMoments: StudyIndexDocument['moments'] = [],
): TopicCard[] {
  if (cards.length === 0) return cards;

  const cardStartSecs = new Set(
    cards
      .filter((c) => c.timestampVerified !== false && Boolean(c.timestamp))
      .map((c) => parseTimestampSeconds(c.timestamp)),
  );
  const extraBySec = new Map<
    number,
    { timestamp: string; label: string; summary?: string; parentTopicId?: string }
  >();

  const registerExtra = (
    ts: string,
    label: string,
    summary?: string,
    parentTopicId?: string,
  ) => {
    if (!ts.trim()) return;
    const sec = parseTimestampSeconds(ts);
    if (cardStartSecs.has(sec)) return;
    if (!extraBySec.has(sec)) {
      extraBySec.set(sec, {
        timestamp: ts,
        label: label.trim() || `Study moment (${ts})`,
        ...(summary ? { summary: summary.trim() } : {}),
        ...(parentTopicId ? { parentTopicId } : {}),
      });
    }
  };

  // 1. Any explicit top-level moments declared in index.json
  for (const m of indexTopMoments) {
    if (m.timestamp) {
      registerExtra(m.timestamp, m.label, m.summary, m.parentTopicId);
    }
  }

  // 2. Headings, paired timestamps, sub-bullets, and inline timestamps from Detailed study notes
  if (rawNotes.trim()) {
    const parsedBlocks = parseNotesIntoTopicBlocks(rawNotes, []);
    for (const block of parsedBlocks) {
      registerExtra(block.timestamp, block.title, block.body);
      for (const m of block.moments) {
        registerExtra(m.timestamp, m.label, m.summary);
      }
    }

    // Also inspect lines inside any RULE NOTEBOOK / trailing section that parseNotesIntoTopicBlocks stops before
    const lines = rawNotes.split(/\r?\n/);
    let inTrailingSection = false;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^RULE NOTEBOOK/i.test(trimmed)) {
        inTrailingSection = true;
        continue;
      }
      if (!inTrailingSection) continue;
      const matches = Array.from(
        trimmed.matchAll(/\b(\d{1,2}:[0-5]\d(?::[0-5]\d)?)\b/g),
      );
      if (matches.length === 0) continue;
      const cleanSummary = trimmed.replace(/^[-*•]\s*/, '').replace(/\s+/g, ' ').trim();
      for (let i = 0; i < matches.length; i++) {
        const ts = matches[i][1];
        registerExtra(ts, summarizeTitleFromText(cleanSummary), cleanSummary);
        const fullEnd = (matches[i].index ?? 0) + ts.length;
        const nextMatch = matches[i + 1];
        if (
          nextMatch &&
          /^\s*(?:\bto\b|[-–—])\s*$/i.test(
            trimmed.slice(fullEnd, nextMatch.index ?? fullEnd),
          )
        ) {
          // Skip immediate end of a range like 15:05-15:33 unless separate
          continue;
        }
      }
    }
  }

  // 3. Extra timestamps from concise Translation working draft files (avoid flooding raw Whisper transcripts or ±10s card-lead-in lines)
  if (translationLines.length > 0 && translationLines.length <= 25) {
    for (const line of translationLines) {
      const sec = parseTimestampSeconds(line.timestamp);
      const nearCard = cards.some(
        (c) => Math.abs(parseTimestampSeconds(c.timestamp) - sec) <= 10,
      );
      if (nearCard) continue;
      registerExtra(
        line.timestamp,
        summarizeTitleFromText(line.text),
        line.text,
      );
    }
  }

  if (extraBySec.size === 0) return cards;

  const perCardMoments = new Map<number, TeachingMoment[]>(
    cards.map((c, idx) => [idx, [...(c.moments ?? [])]]),
  );

  const sortedExtra = Array.from(extraBySec.entries()).sort(([a], [b]) => a - b);
  for (const [sec, moment] of sortedExtra) {
    let targetCardIdx = -1;
    if (moment.parentTopicId) {
      targetCardIdx = cards.findIndex((c) => c.id === moment.parentTopicId);
    }
    if (targetCardIdx < 0) {
      targetCardIdx = findOwningCardIndexForMoment(cards, sec);
    }
    if (targetCardIdx < 0) continue;

    const targetList = perCardMoments.get(targetCardIdx) ?? [];
    if (targetList.some((m) => parseTimestampSeconds(m.timestamp) === sec)) {
      continue;
    }
    const parentCard = cards[targetCardIdx];
    targetList.push({
      id: `${parentCard.id}-M-${moment.timestamp}`,
      timestamp: moment.timestamp,
      label: moment.label,
      ...(moment.summary ? { summary: moment.summary } : {}),
      parentTopicId: parentCard.id,
    });
    perCardMoments.set(targetCardIdx, targetList);
  }

  return cards.map((card, idx) => {
    const list = (perCardMoments.get(idx) ?? []).sort(
      (a, b) => parseTimestampSeconds(a.timestamp) - parseTimestampSeconds(b.timestamp),
    );
    const normalizedList = list.map((m, mIdx) => ({
      ...m,
      id: `${card.id}-M${String(mIdx + 1).padStart(2, '0')}`,
      parentTopicId: card.id,
    }));
    const nextCard: TopicCard = { ...card };
    if (normalizedList.length > 0) {
      nextCard.moments = normalizedList;
    } else {
      delete nextCard.moments;
    }
    return nextCard;
  });
}

const PASSAGE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'then',
  'what', 'will', 'have', 'has', 'had', 'your', 'you', 'they', 'them', 'their',
  'about', 'here', 'there', 'also', 'only', 'just', 'like', 'very', 'much',
  'some', 'more', 'most', 'onto', 'each', 'every', 'does', 'done', 'been',
  'being', 'were', 'was', 'are', 'is', 'which', 'where', 'while', 'after',
  'before', 'during', 'since', 'until', 'because', 'going', 'look', 'looking',
  'watch', 'show', 'shows', 'explain', 'explains', 'teacher', 'instructor',
  'example', 'slide', 'rule', 'lecture', 'video', 'verify', 'observation',
  'document', 'condition', 'against', 'recording', 'drafting', 'codebook',
  'invalidation', 'opposite', 'boundary', 'can', 'not', 'how', 'why', 'who',
  'all', 'one', 'two', 'now', 'see', 'let', 'say', 'says', 'make', 'makes',
  'made', 'take', 'takes', 'mean', 'means', 'called', 'need', 'needs', 'must',
  'than', 'between', 'under', 'over', 'above', 'below',
]);

// Hyper-generic trading nouns that alone (without a subject-specific term) should not count as sufficient evidence
const GENERIC_TRADING_WORDS = new Set([
  'market', 'chart', 'price', 'trade', 'trading', 'trader', 'traders',
]);

function stemRuleToken(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
    return word.slice(0, -1);
  }
  return word;
}

function tokenizeSemanticTerms(text: string): {
  specificStems: Set<string>;
  allStems: Set<string>;
  numericTokens: Set<string>;
} {
  const cleaned = text
    .replace(/Inspect recording at \d{1,2}:\d{2}(?::\d{2})? to verify observable candle or rule condition\./gi, '')
    .replace(/Verify this observation against the recording before drafting a codebook rule\./gi, '')
    .replace(/Document any invalidation or opposite boundary condition from the recording\./gi, '')
    .replace(/[–—]/g, '-')
    .toLowerCase();

  const numericTokens = new Set<string>();
  for (const m of cleaned.matchAll(/\b\d+(?:[:.-]\d+)?%?/g)) {
    const val = m[0];
    // Skip raw mm:ss timestamps unless it looks like a risk:reward ratio (e.g. 1:2)
    if (/^\d{1,2}:\d{2}$/.test(val)) {
      const [left, right] = val.split(':').map((n) => Number.parseInt(n, 10));
      if (left <= 10 && right <= 10 && right > 0) {
        numericTokens.add(val);
      }
      continue;
    }
    numericTokens.add(val);
  }

  const allStems = new Set<string>();
  const specificStems = new Set<string>();
  for (const m of cleaned.matchAll(/[a-z]{3,}/g)) {
    const word = m[0];
    if (PASSAGE_STOP_WORDS.has(word)) continue;
    const stem = stemRuleToken(word);
    if (PASSAGE_STOP_WORDS.has(stem)) continue;
    allStems.add(stem);
    if (!GENERIC_TRADING_WORDS.has(word) && !GENERIC_TRADING_WORDS.has(stem)) {
      specificStems.add(stem);
    }
  }

  return { specificStems, allStems, numericTokens };
}

export function extractTranslationPassageForTimestamp(
  translationLines: TranslationLine[],
  targetSec: number,
  nextCardSec?: number,
): string {
  if (translationLines.length === 0) return '';

  const minSec = Math.max(0, targetSec - 15);
  const maxSec =
    nextCardSec !== undefined && nextCardSec > targetSec
      ? Math.min(nextCardSec - 1, targetSec + 50)
      : targetSec + 50;

  const candidates = translationLines
    .map((line) => ({
      line,
      sec: parseTimestampSeconds(line.timestamp),
    }))
    .filter(({ sec }) => sec >= minSec && sec <= maxSec)
    .sort((a, b) => a.sec - b.sec);

  if (candidates.length === 0) return '';

  let anchorIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const dist = Math.abs(candidates[i].sec - targetSec);
    if (dist < bestDist) {
      bestDist = dist;
      anchorIdx = i;
    }
  }
  if (bestDist > 25) return '';

  // Expand contiguously from anchor across nearby lines (<= 15s gap) up to 6 lines
  let left = anchorIdx;
  let right = anchorIdx;
  while (left > 0 && candidates[left].sec - candidates[left - 1].sec <= 15 && right - left + 1 < 6) {
    left--;
  }
  while (
    right + 1 < candidates.length &&
    candidates[right + 1].sec - candidates[right].sec <= 15 &&
    right - left + 1 < 6
  ) {
    right++;
  }

  return candidates
    .slice(left, right + 1)
    .map((c) => c.line.text.trim())
    .filter(Boolean)
    .join(' ');
}

export function doesTranslationPassageSupportRule(
  passageText: string,
  ruleInfo: {
    title: string;
    plainMeaning: string;
    observableCondition?: string;
  },
): boolean {
  const trimmedPassage = passageText.trim();
  if (!trimmedPassage) return false;

  const titleTerms = tokenizeSemanticTerms(ruleInfo.title);
  const ruleTerms = tokenizeSemanticTerms(
    [ruleInfo.title, ruleInfo.plainMeaning, ruleInfo.observableCondition ?? ''].join(' '),
  );
  const passageTerms = tokenizeSemanticTerms(trimmedPassage);

  let specificMatches = 0;
  for (const stem of ruleTerms.specificStems) {
    if (passageTerms.allStems.has(stem)) specificMatches++;
  }

  let titleSpecificMatches = 0;
  for (const stem of titleTerms.specificStems) {
    if (passageTerms.allStems.has(stem)) titleSpecificMatches++;
  }

  let numericMatches = 0;
  for (const num of ruleTerms.numericTokens) {
    if (passageTerms.numericTokens.has(num)) numericMatches++;
  }

  const totalStrongMatches = specificMatches + numericMatches;
  if (totalStrongMatches >= 2) {
    return true;
  }

  // Handle concise single-concept rules (e.g. title + meaning only contain 1-2 specific terms total)
  if (
    ruleTerms.specificStems.size > 0 &&
    ruleTerms.specificStems.size <= 2 &&
    titleSpecificMatches >= 1 &&
    passageTerms.allStems.size >= 3
  ) {
    return true;
  }

  return false;
}

export function parseNotesIntoTopicCards(
  lectureNumber: number,
  rawNotes: string,
  topicImages: Array<{ name: string; url: string; path?: string }>,
  existingCards: TopicCard[],
  translationLines: TranslationLine[] = [],
  preserveExistingSeedCards = false,
  studyIndex: StudyIndexDocument | null = null,
  recordings: RecordingAsset[] = [],
): TopicCard[] {
  if (preserveExistingSeedCards && existingCards.length > 0) {
    return existingCards.map((card, idx) => {
      const img = matchTopicImageForCard(card, idx, topicImages);
      return img
        ? { ...card, customImageUrl: img.url, customImageName: img.name }
        : card;
    });
  }

  if (studyIndex && studyIndex.topicCards.length > 0) {
    const baseCards = buildTopicCardsFromStudyIndex(
      lectureNumber,
      studyIndex,
      topicImages,
      existingCards,
      rawNotes,
      translationLines,
      recordings,
    );
    return attachExtraTxtMomentsToStudyIndexCards(
      lectureNumber,
      baseCards,
      rawNotes,
      translationLines,
      studyIndex.moments ?? [],
    );
  }

  const parsedBlocks = parseNotesIntoTopicBlocks(rawNotes, translationLines);
  const topicBlocks = mergeVerifiedMetadataIntoTopicBlocks(
    lectureNumber,
    parsedBlocks,
  );
  const topLevelStartSecs = new Set(
    topicBlocks.map((b) => parseTimestampSeconds(b.timestamp)),
  );

  if (topicBlocks.length > 0) {
    const padLec = String(lectureNumber).padStart(2, '0');
    const matchedExistingByIdx = new Map<number, TopicCard>();
    const usedExistingCardIds = new Set<string>();
    const usedCardIds = new Set<string>();
    const usedRuleIds = new Set<string>();

    topicBlocks.forEach((block, idx) => {
      const blockSec = parseTimestampSeconds(block.timestamp);
      const existing =
        existingCards.find(
          (c) =>
            !usedExistingCardIds.has(c.id) &&
            Math.abs(parseTimestampSeconds(c.timestamp) - blockSec) <= 15,
        ) ??
        existingCards.find(
          (c) =>
            !usedExistingCardIds.has(c.id) &&
            c.title.toLowerCase() === block.title.toLowerCase() &&
            Math.abs(parseTimestampSeconds(c.timestamp) - blockSec) <= 30,
        );
      if (existing) {
        matchedExistingByIdx.set(idx, existing);
        usedExistingCardIds.add(existing.id);
        usedCardIds.add(existing.id);
        if (existing.linkedRuleId) usedRuleIds.add(existing.linkedRuleId);
      }
    });

    return topicBlocks.map((block, idx) => {
      const existing = matchedExistingByIdx.get(idx);
      const img = matchTopicImageForCard(
        { imagePath: existing?.imagePath, customImageName: existing?.customImageName },
        idx,
        topicImages,
      );
      const blockSec = parseTimestampSeconds(block.timestamp);

      const cardId =
        existing?.id ?? allocateSequentialId(`L${padLec}-C`, usedCardIds);
      const linkedRuleId =
        existing?.linkedRuleId ?? allocateSequentialId(`L${padLec}-R`, usedRuleIds);

      // Filter sub-moments so we do not echo other top-level topic start timestamps unless explicitly inside a range
      const cardMoments: TeachingMoment[] = block.moments
        .filter((m) => {
          const sec = parseTimestampSeconds(m.timestamp);
          if (sec === blockSec) return false;
          if (block.endTimestamp && sec === parseTimestampSeconds(block.endTimestamp)) {
            return false;
          }
          // If it's another top-level topic's exact start and this block is NOT a range enclosing it, avoid double-listing
          if (!block.endTimestamp && topLevelStartSecs.has(sec)) return false;
          return true;
        })
        .map((m, mIdx) => {
          const verifiedLabel = findVerifiedLabelForTimestamp(
            lectureNumber,
            m.timestamp,
          );
          return {
            ...m,
            label: verifiedLabel ?? m.label,
            id: `${cardId}-M${String(mIdx + 1).padStart(2, '0')}`,
            parentTopicId: cardId,
          };
        });

      return {
        id: cardId,
        lectureNumber,
        indexNumber: idx + 1,
        totalInLecture: topicBlocks.length,
        title: block.title,
        timestamp: block.timestamp,
        ...(block.endTimestamp ? { endTimestamp: block.endTimestamp } : {}),
        watchExampleTimestamp: block.timestamp,
        shortExplanation: block.body,
        replayCheckPrompt: block.prompt,
        visibleNow: block.body,
        waitingFor:
          'Verify this observation against the recording before drafting a codebook rule.',
        invalidation:
          'Document any invalidation or opposite boundary condition from the recording.',
        linkedRuleId,
        diagram: {
          id: `diag-l${lectureNumber}-${idx + 1}`,
          title: block.title,
          subtitle: `Lecture ${padLec} · ${block.timestamp}${
            block.endTimestamp ? `–${block.endTimestamp}` : ''
          }`,
          timeframeLabel: 'Timestamped Study Topic',
          candles: [],
          levels: [],
          annotations: [],
        },
        customImageUrl: img?.url,
        customImageName: img?.name,
        ...(cardMoments.length > 0 ? { moments: cardMoments } : {}),
        quiz: existing?.quiz,
      };
    });
  }

  if (topicImages.length > 0) {
    return topicImages.map((img, idx) => ({
      id: `L${String(lectureNumber).padStart(2, '0')}-C${String(idx + 1).padStart(2, '0')}`,
      lectureNumber,
      indexNumber: idx + 1,
      totalInLecture: topicImages.length,
      title: img.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
      timestamp: '',
      timestampVerified: false,
      ...(recordings[0]?.name ? { recordingName: recordings[0].name } : {}),
      shortExplanation: 'Imported local topic image for study review.',
      replayCheckPrompt: 'Inspect the chart diagram and match it to its lecture timestamp.',
      visibleNow: 'Imported local diagram image ready for inspection.',
      waitingFor: 'Link this image to a lecture timestamp and rule in Deep Study.',
      invalidation: 'Document invalidation condition before approving for codebook.',
      linkedRuleId: `L${String(lectureNumber).padStart(2, '0')}-R${String(idx + 1).padStart(2, '0')}`,
      diagram: {
        id: `diag-l${lectureNumber}-img-${idx + 1}`,
        title: img.name,
        subtitle: 'Imported topic image · Timestamp unverified',
        timeframeLabel: 'Local JPG',
        candles: [],
        levels: [],
        annotations: [],
      },
      customImageUrl: img.url,
      customImageName: img.name,
    }));
  }

  return existingCards;
}

export function buildDraftRulesFromImportedTopics(
  lectureNumber: number,
  cards: TopicCard[],
  rawNotes: string,
  translationLines: TranslationLine[],
  studyIndexRules?: StudyIndexDocument['rules'],
): StudyRule[] {
  const padLec = String(lectureNumber).padStart(2, '0');

  if (cards.length > 0) {
    const sortedCardSecs = cards
      .filter((c) => c.timestampVerified !== false && Boolean(c.timestamp))
      .map((c) => parseTimestampSeconds(c.timestamp))
      .sort((a, b) => a - b);

    return cards.map((card, idx) => {
      const ruleId =
        card.linkedRuleId || `L${padLec}-R${String(idx + 1).padStart(2, '0')}`;
      const hasVerifiedTs = card.timestampVerified !== false && Boolean(card.timestamp);
      const indexRule = studyIndexRules?.find(
        (r) =>
          (r.id && r.id === ruleId) ||
          (r.relatedTopicCardId && r.relatedTopicCardId === card.id) ||
          (hasVerifiedTs &&
            r.timestamp &&
            parseTimestampSeconds(r.timestamp) ===
              parseTimestampSeconds(card.timestamp)),
      );

      const cardSec = hasVerifiedTs ? parseTimestampSeconds(card.timestamp) : -1;
      const nextCardSec = cardSec >= 0 ? sortedCardSecs.find((s) => s > cardSec) : undefined;
      const plainMeaning =
        indexRule?.plainMeaning?.trim() || card.shortExplanation;
      const isRiskRule =
        /risk|1[\s–-]+2%|1:2/i.test(card.title) ||
        /risk|1[\s–-]+2%|1:2/i.test(plainMeaning);
      const observableCondition =
        indexRule?.observableCondition?.trim() ||
        (isRiskRule
          ? plainMeaning
          : hasVerifiedTs
            ? `Inspect recording at ${card.timestamp} to verify observable candle or rule condition.`
            : 'Timestamp unverified — inspect recording to verify observable candle or rule condition.');
      const invalidation =
        indexRule?.invalidation?.trim() ||
        (isRiskRule
          ? 'Do not risk more than 1–2% per trade or accept trades below 1:2 risk/reward.'
          : card.invalidation);

      const candidatePassage =
        hasVerifiedTs && cardSec >= 0
          ? extractTranslationPassageForTimestamp(
              translationLines,
              cardSec,
              nextCardSec,
            )
          : '';
      const passageSupports = doesTranslationPassageSupportRule(candidatePassage, {
        title: indexRule?.title?.trim() || card.title,
        plainMeaning,
        observableCondition,
      });

      return {
        id: ruleId,
        lectureNumber,
        timestamp: card.timestamp,
        timestampVerified: hasVerifiedTs,
        ...(indexRule?.recordingName || card.recordingName
          ? { recordingName: indexRule?.recordingName ?? card.recordingName }
          : {}),
        title: indexRule?.title?.trim() || card.title,
        plainMeaning,
        observableCondition,
        invalidation,
        evidenceStatus: indexRule?.evidenceStatus ?? 'our-interpretation',
        reviewState: 'draft',
        version: 1,
        teacherStatement: passageSupports ? candidatePassage : '',
        teacherStatementSource: 'translated-paraphrase',
        quotationVerified: false,
        aiInterpretation:
          indexRule?.aiInterpretation?.trim() ||
          'Extracted as a working draft from imported study files. Verify against the MP4 before approving.',
        approvedWording: '',
        approvedForCodebook: false,
        relatedTopicCardId: card.id,
      };
    });
  }

  if (rawNotes.trim() || translationLines.length > 0) {
    const firstTs = translationLines[0]?.timestamp ?? '';
    const hasFirstTs = Boolean(firstTs);
    const firstLine =
      translationLines[0]?.text ??
      rawNotes.split(/\r?\n/).find((l) => l.trim()) ??
      'Imported lecture notes';
    const ruleTitle = summarizeTitleFromText(firstLine);
    const firstTransText = translationLines[0]?.text ?? '';
    const supports =
      firstTransText.length > 0 &&
      doesTranslationPassageSupportRule(firstTransText, {
        title: ruleTitle,
        plainMeaning: firstLine,
      });
    return [
      {
        id: `L${padLec}-R01`,
        lectureNumber,
        timestamp: firstTs,
        timestampVerified: hasFirstTs,
        title: ruleTitle,
        plainMeaning: firstLine,
        observableCondition:
          'Inspect recording and specify the observable chart condition.',
        invalidation:
          'Specify invalidation or cancellation condition from the recording.',
        evidenceStatus: 'our-interpretation',
        reviewState: 'draft',
        version: 1,
        teacherStatement: supports ? firstTransText : '',
        teacherStatementSource: 'translated-paraphrase',
        quotationVerified: false,
        aiInterpretation:
          'Draft working entry from imported text files. Review against video before approval.',
        approvedWording: '',
        approvedForCodebook: false,
      },
    ];
  }

  return [];
}

function buildFileRecognitionStatus(assets: ImportedAssetSummary): FileRecognitionStatus {
  return {
    video: assets.videoUrl || assets.videoName ? 'present' : 'missing',
    detailedNotes: assets.detailedNotesName ? 'present' : 'missing',
    translationDraft: assets.translationDraftName ? 'present' : 'missing',
    topicImages:
      assets.topicImages.length > 0 ? 'present' : 'missing-optional',
    pdfGuide:
      assets.pdfUrl || assets.pdfName ? 'present' : 'missing-optional',
    ...(assets.studyIndexName
      ? { studyIndex: 'present' as const }
      : { studyIndex: 'missing-optional' as const }),
  };
}

function isUserTouchedOrApprovedRule(rule: StudyRule): boolean {
  return Boolean(
    rule.userEditedAt || rule.approvedSnapshot || rule.approvedForCodebook,
  );
}

function mergeRulesOnImport(
  existingLectureRules: StudyRule[],
  draftRules: StudyRule[],
  preferStableIds = false,
): StudyRule[] {
  const usedExistingIds = new Set<string>();

  const merged: StudyRule[] = draftRules.map((draft) => {
    const draftSec = parseTimestampSeconds(draft.timestamp);
    // Prefer timestamp match first for TXT-parsed lectures so inserting an earlier topic never misbinds an existing sequential ID.
    // For study index.json imports, stable explicit IDs or matching timestamps both preserve rules reliably.
    const matchByTime = existingLectureRules.find(
      (r) =>
        !usedExistingIds.has(r.id) &&
        Math.abs(parseTimestampSeconds(r.timestamp) - draftSec) <= 15,
    );
    const matchById = existingLectureRules.find(
      (r) =>
        !usedExistingIds.has(r.id) &&
        r.id === draft.id &&
        (preferStableIds ||
          Math.abs(parseTimestampSeconds(r.timestamp) - draftSec) <= 15 ||
          r.timestamp === '00:00'),
    );
    const existing = preferStableIds
      ? matchById ?? matchByTime
      : matchByTime ?? matchById;

    if (existing && isUserTouchedOrApprovedRule(existing)) {
      usedExistingIds.add(existing.id);
      const upgradeFromZero =
        existing.timestamp === '00:00' && draft.timestamp !== '00:00';
      return {
        ...existing,
        ...(upgradeFromZero
          ? {
              timestamp: draft.timestamp,
              observableCondition: /^Inspect recording at 00:00 to verify/i.test(
                existing.observableCondition,
              )
                ? draft.observableCondition
                : existing.observableCondition,
              teacherStatement:
                !existing.teacherStatement.trim() &&
                !existing.quotationVerified &&
                draft.teacherStatement.trim()
                  ? draft.teacherStatement
                  : existing.teacherStatement,
            }
          : {}),
        relatedTopicCardId: draft.relatedTopicCardId ?? existing.relatedTopicCardId,
      };
    }

    if (existing) {
      usedExistingIds.add(existing.id);
    }
    return draft;
  });

  // Preserve any extra user-edited/approved rules for this lecture that did not match a draft
  for (const existing of existingLectureRules) {
    if (usedExistingIds.has(existing.id)) continue;
    if (isUserTouchedOrApprovedRule(existing)) {
      merged.push(existing);
    }
  }

  return merged;
}

function mergeNamedAssets<T extends { name: string }>(
  existing: T[],
  incoming: T[],
): T[] {
  if (incoming.length === 0) return existing;
  const byLowerName = new Map<string, T>();
  for (const item of existing) {
    byLowerName.set(item.name.toLowerCase(), item);
  }
  for (const item of incoming) {
    byLowerName.set(item.name.toLowerCase(), item);
  }
  return Array.from(byLowerName.values());
}

function mergeExpectedNameList(
  existing: string[] | undefined,
  incoming: string[],
): string[] | undefined {
  const merged = Array.from(
    new Map(
      [...(existing ?? []), ...incoming].map((name) => [name.toLowerCase(), name]),
    ).values(),
  );
  return merged.length > 0 ? merged : undefined;
}

function enhanceLecture15TopicCardsAndImages(
  cards: TopicCard[],
  topicImages: Array<{ name: string; url: string; path?: string }>,
): TopicCard[] {
  const fibPhotos = topicImages.filter((img) => /fib[\s_-]*photo/i.test(img.name));
  if (fibPhotos.length === 0 && cards.length === 0) return cards;

  const fibPhoto7 =
    fibPhotos.find((img) => /0?7\b/.test(img.name)) ?? fibPhotos[fibPhotos.length - 1];

  const hasRawImagePlaceholderCards =
    cards.length > 0 && cards.every((c) => c.timestampVerified === false && !c.timestamp);

  let workingCards = cards;
  if (hasRawImagePlaceholderCards || cards.length === 0) {
    const meta15 = VERIFIED_LECTURE_METADATA[15];
    if (meta15) {
      workingCards = meta15.topics.map((topic, idx) => {
        const cardId = `L15-C${String(idx + 1).padStart(2, '0')}`;
        const matchedFib =
          topic.timestamp === '33:01' || topic.timestamp === '27:40'
            ? fibPhoto7 ?? fibPhotos[idx]
            : fibPhotos[idx];
        return {
          id: cardId,
          lectureNumber: 15,
          indexNumber: idx + 1,
          totalInLecture: meta15.topics.length,
          title: topic.title,
          timestamp: topic.timestamp,
          timestampVerified: true,
          ...(topic.endTimestamp ? { endTimestamp: topic.endTimestamp } : {}),
          watchExampleTimestamp: topic.timestamp,
          shortExplanation: topic.summary,
          replayCheckPrompt: `Pause at ${topic.timestamp} and verify "${topic.title}" against the Lecture 15 recording and Fib reference photos.`,
          visibleNow: topic.summary,
          waitingFor:
            topic.timestamp === '27:40' || topic.timestamp === '33:01'
              ? 'Keep Three-Click ABC Trend-Based Extension (27:40) strictly separate from Two-Click Beyond-Point-3 Projection (33:01–34:38); confirm unresolved TP1/TP2 priority and Plan Z C→D / D→E rules in L15-Q01.'
              : 'Verify retracement depth ratios against the Lecture 15 chart before approving.',
          invalidation:
            'Do not blend three-click ABC extension ratios with two-click Point 3 projections without explicit teacher confirmation.',
          linkedRuleId: `L15-R${String(idx + 1).padStart(2, '0')}`,
          diagram: {
            id: `diag-l15-${idx + 1}`,
            title: topic.title,
            subtitle: `Lecture 15 · ${topic.timestamp}${topic.endTimestamp ? `–${topic.endTimestamp}` : ''}`,
            timeframeLabel: 'Lecture 15 Fibonacci Frame',
            candles: [],
            levels: [],
            annotations: [],
          },
          ...(matchedFib
            ? { customImageUrl: matchedFib.url, customImageName: matchedFib.name }
            : {}),
        };
      });
    }
  } else if (fibPhoto7) {
    workingCards = cards.map((card) => {
      if (card.customImageUrl) return card;
      if (
        card.timestamp === '33:01' ||
        card.timestamp === '27:40' ||
        /projection|three-click|two-click|abc\s+extension/i.test(card.title)
      ) {
        return {
          ...card,
          customImageUrl: fibPhoto7.url,
          customImageName: fibPhoto7.name,
        };
      }
      return card;
    });
  }

  return workingCards.map((c, idx) => ({
    ...c,
    indexNumber: idx + 1,
    totalInLecture: workingCards.length,
  }));
}

export function applyImportedFolderToLecture(
  state: StudyDeskState,
  targetLectureNumber: number,
  payload: {
    sourceLabel: string;
    detectedLectureTitle?: string | null;
    video?: { name: string; url: string };
    recordings?: RecordingAsset[];
    pdf?: { name: string; url: string };
    topicImages: Array<{ name: string; url: string; path?: string }>;
    detailedNotes?: { name: string; text: string };
    translationDraft?: { name: string; text: string };
    studyIndex?: { name: string; text: string };
    fileAudit?: ImportedFileAuditEntry[];
  },
): StudyDeskState {
  const existingLectureRules = state.rules.filter(
    (r) => r.lectureNumber === targetLectureNumber,
  );
  const preserveCuratedLecture03Rules =
    targetLectureNumber === 3 &&
    existingLectureRules.length > 0 &&
    !payload.studyIndex;
  let nextLectureRules = existingLectureRules;

  const updatedLectures = state.lectures.map((lec) => {
    if (lec.lectureNumber !== targetLectureNumber) return lec;

    const mergedImages = mergeNamedAssets(lec.assets.topicImages, payload.topicImages).sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: 'base',
        }),
    );

    const incomingRecordings: RecordingAsset[] =
      payload.recordings && payload.recordings.length > 0
        ? payload.recordings
        : payload.video
          ? [
              {
                id: `L${String(targetLectureNumber).padStart(2, '0')}-REC-1`,
                name: payload.video.name,
                url: payload.video.url,
              },
            ]
          : [];

    const nextRecordings = mergeNamedAssets(
      lec.assets.recordings ?? [],
      incomingRecordings,
    ).map((rec, idx) => ({
      ...rec,
      id: rec.id || `L${String(targetLectureNumber).padStart(2, '0')}-REC-${idx + 1}`,
    }));
    const primaryRec = nextRecordings[0];

    const nextNotes = payload.detailedNotes?.text ?? lec.detailedNotesRaw;
    const nextTranslationRaw =
      payload.translationDraft?.text ?? lec.assets.translationDraftRaw ?? '';
    const nextTranslationLines = payload.translationDraft?.text
      ? parseTranslationDraftLines(payload.translationDraft.text, nextRecordings)
      : lec.translationLines;

    const nextStudyIndexName =
      payload.studyIndex?.name ?? lec.assets.studyIndexName;
    const nextStudyIndexRaw =
      payload.studyIndex?.text ?? lec.assets.studyIndexRaw;
    const parsedStudyIndex = nextStudyIndexRaw
      ? parseStudyIndexJson(nextStudyIndexRaw)
      : null;

    const expectedVideoNames = mergeExpectedNameList(
      lec.assets.expectedVideoNames,
      nextRecordings.map((r) => r.name),
    );
    const expectedImageNames = mergeExpectedNameList(
      lec.assets.expectedImageNames,
      mergedImages.map((img) => img.name),
    );
    const expectedPdfName = payload.pdf?.name ?? lec.assets.pdfName ?? lec.assets.expectedPdfName;

    const verifiedVideoCount = nextRecordings.filter((r) => Boolean(r.url)).length;
    const verifiedImageCount = mergedImages.filter((img) => Boolean(img.url)).length;
    const verifiedPdf = Boolean(payload.pdf?.url ?? lec.assets.pdfUrl);
    const missingFiles: string[] = [];
    for (const v of nextRecordings) {
      if (!v.url) missingFiles.push(v.name);
    }
    for (const img of mergedImages) {
      if (!img.url) missingFiles.push(img.name);
    }
    if (expectedPdfName && !verifiedPdf) {
      missingFiles.push(expectedPdfName);
    }

    const reloadVerification: ImportReloadVerification = {
      checkedAt: new Date().toISOString(),
      allSavedFilesOpenable: missingFiles.length === 0,
      verifiedVideoCount,
      expectedVideoCount: expectedVideoNames?.length ?? nextRecordings.length,
      verifiedImageCount,
      expectedImageCount: expectedImageNames?.length ?? mergedImages.length,
      verifiedPdf,
      expectedPdf: Boolean(expectedPdfName),
      missingFiles,
      note:
        missingFiles.length === 0
          ? 'All saved lecture media and text files are openable in this browser session.'
          : `${missingFiles.length} previously saved file(s) could not be reopened from browser storage.`,
    };

    const nextAssets: ImportedAssetSummary = {
      videoName: primaryRec?.name ?? payload.video?.name ?? lec.assets.videoName,
      videoUrl: primaryRec?.url ?? payload.video?.url ?? lec.assets.videoUrl,
      ...(nextRecordings.length > 0 ? { recordings: nextRecordings } : {}),
      pdfName: payload.pdf?.name ?? lec.assets.pdfName,
      pdfUrl: payload.pdf?.url ?? lec.assets.pdfUrl,
      topicImages: mergedImages,
      detailedNotesName: payload.detailedNotes?.name ?? lec.assets.detailedNotesName,
      translationDraftName:
        payload.translationDraft?.name ?? lec.assets.translationDraftName,
      ...(nextTranslationRaw ? { translationDraftRaw: nextTranslationRaw } : {}),
      translationDraftVerified: false,
      ...(nextStudyIndexName ? { studyIndexName: nextStudyIndexName } : {}),
      ...(nextStudyIndexRaw ? { studyIndexRaw: nextStudyIndexRaw } : {}),
      ...(expectedVideoNames ? { expectedVideoNames } : {}),
      ...(expectedImageNames ? { expectedImageNames } : {}),
      ...(expectedPdfName ? { expectedPdfName } : {}),
      reloadVerification,
      ...(payload.fileAudit
        ? { fileAudit: payload.fileAudit }
        : lec.assets.fileAudit
          ? { fileAudit: lec.assets.fileAudit }
          : {}),
      importedAt: new Date().toISOString(),
      sourceLabel: payload.sourceLabel,
    };
    nextAssets.recognition = buildFileRecognitionStatus(nextAssets);

    const notesTitle = nextNotes
      ? extractLectureTitleFromNotes(nextNotes, targetLectureNumber)
      : null;
    const transcriptHeaderTitle = nextTranslationRaw
      ? extractLectureTitleFromNotes(nextTranslationRaw, targetLectureNumber)
      : null;
    const metaTitle = VERIFIED_LECTURE_METADATA[targetLectureNumber]?.title ?? null;
    const verifiedTitle =
      parsedStudyIndex?.title ??
      notesTitle ??
      transcriptHeaderTitle ??
      payload.detectedLectureTitle ??
      metaTitle ??
      (lec.titleVerified ? lec.title : null);

    const hasPlayableMedia = Boolean(
      nextAssets.videoUrl || (nextAssets.recordings && nextAssets.recordings.length > 0),
    );
    const hasStudyText =
      Boolean(nextNotes.trim()) ||
      nextTranslationLines.length > 0 ||
      Boolean(parsedStudyIndex);
    const nextStatus =
      hasPlayableMedia || hasStudyText || mergedImages.length > 0
        ? ('imported' as const)
        : lec.status;

    let nextCards = parseNotesIntoTopicCards(
      targetLectureNumber,
      nextNotes,
      mergedImages,
      lec.topicCards,
      nextTranslationLines,
      targetLectureNumber === 3 && lec.topicCards.length > 0 && !parsedStudyIndex,
      parsedStudyIndex,
      nextRecordings,
    );
    if (targetLectureNumber === 15) {
      nextCards = enhanceLecture15TopicCardsAndImages(nextCards, mergedImages);
    }

    const nextMoments = parsedStudyIndex
      ? nextCards
          .flatMap((c) => c.moments ?? [])
          .sort(
            (a, b) =>
              parseTimestampSeconds(a.timestamp) -
              parseTimestampSeconds(b.timestamp),
          )
      : buildLectureMoments(targetLectureNumber, nextCards);

    if (!preserveCuratedLecture03Rules) {
      const draftRules = buildDraftRulesFromImportedTopics(
        targetLectureNumber,
        nextCards,
        nextNotes,
        nextTranslationLines,
        parsedStudyIndex?.rules,
      );
      if (draftRules.length > 0) {
        nextLectureRules = mergeRulesOnImport(
          existingLectureRules,
          draftRules,
          Boolean(parsedStudyIndex),
        );
      }
    }

    const subtitleParts: string[] = [];
    if (nextRecordings.length > 1) {
      subtitleParts.push(`${nextRecordings.length} MP4s loaded`);
    } else if (nextAssets.videoName) {
      subtitleParts.push('MP4 loaded');
    }
    if (nextCards.length > 0) subtitleParts.push(`${nextCards.length} topics`);
    if (mergedImages.length > 0) {
      subtitleParts.push(`${mergedImages.length} images`);
    } else if (nextStatus === 'imported') {
      subtitleParts.push('No topic JPGs (optional)');
    }

    return {
      ...lec,
      title: verifiedTitle ?? lec.title,
      titleVerified: Boolean(verifiedTitle),
      subtitle:
        parsedStudyIndex?.subtitle ??
        (subtitleParts.length > 0 ? subtitleParts.join(' · ') : lec.subtitle),
      ...(parsedStudyIndex?.durationSeconds !== undefined
        ? { durationSeconds: parsedStudyIndex.durationSeconds }
        : {}),
      ...(parsedStudyIndex?.durationLabel
        ? { durationLabel: parsedStudyIndex.durationLabel }
        : {}),
      status: nextStatus,
      assets: nextAssets,
      detailedNotesRaw: nextNotes,
      translationLines: nextTranslationLines,
      topicCards: nextCards,
      moments: nextMoments,
    };
  });

  const nextRules = preserveCuratedLecture03Rules
    ? state.rules
    : [
        ...state.rules.filter((r) => r.lectureNumber !== targetLectureNumber),
        ...nextLectureRules,
      ];

  let nextOpenQuestions = state.openQuestions;
  if (
    targetLectureNumber === 15 &&
    !state.openQuestions.some((q) => q.id === LECTURE_15_FIB_OPEN_QUESTION.id)
  ) {
    nextOpenQuestions = [...state.openQuestions, LECTURE_15_FIB_OPEN_QUESTION];
  }

  const targetLecture = updatedLectures.find(
    (l) => l.lectureNumber === targetLectureNumber,
  );
  const firstCardId = targetLecture?.topicCards[0]?.id ?? '';
  const firstRule = nextRules.find((r) => r.lectureNumber === targetLectureNumber);
  const firstRecordingName =
    targetLecture?.assets.recordings?.[0]?.name ??
    targetLecture?.assets.videoName;

  return {
    ...state,
    lectures: updatedLectures,
    rules: nextRules,
    openQuestions: nextOpenQuestions,
    progress: {
      ...state.progress,
      lastLectureNumber: targetLectureNumber,
      lastCardId: firstCardId,
      lastRuleId: firstRule?.id ?? '',
      lastVideoSeconds: 0,
      ...(firstRecordingName ? { lastRecordingName: firstRecordingName } : {}),
    },
  };
}

export function applyImportedReferenceCollection(
  state: StudyDeskState,
  collectionId: ReferenceCollectionId,
  payload: {
    sourceLabel: string;
    files: ReferenceCollectionFileRecord[];
    fileAudit: ImportedFileAuditEntry[];
  },
): StudyDeskState {
  const baseCollections =
    state.referenceCollections && state.referenceCollections.length > 0
      ? state.referenceCollections
      : DEFAULT_REFERENCE_COLLECTIONS.map((c) => ({
          ...c,
          files: c.files.map((f) => ({ ...f })),
          fileAudit: [...c.fileAudit],
        }));

  const updatedCollections = baseCollections.map((col) => {
    if (col.id !== collectionId) return col;
    const byName = new Map<string, ReferenceCollectionFileRecord>();
    for (const f of col.files) {
      byName.set(f.name.toLowerCase(), f);
    }
    for (const f of payload.files) {
      byName.set(f.name.toLowerCase(), f);
    }
    const mergedFiles = Array.from(byName.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    );
    return {
      ...col,
      importedAt: new Date().toISOString(),
      sourceLabel: payload.sourceLabel,
      files: mergedFiles,
      fileAudit: payload.fileAudit,
    };
  });

  return {
    ...state,
    referenceCollections: updatedCollections,
  };
}

export function verifyLectureMediaAfterReload(
  lec: LectureRecord,
  hydratedMedia?: {
    video?: { name: string; url: string };
    recordings: Array<{ id: string; name: string; url: string; relativePath?: string }>;
    pdf?: { name: string; url: string };
    topicImages: Array<{ name: string; url: string; path?: string }>;
  },
): LectureRecord {
  if (lec.status !== 'imported' && !hydratedMedia) return lec;

  const isBundledUrl = (u?: string) => Boolean(u && u.startsWith('/'));

  const nextImages =
    hydratedMedia && hydratedMedia.topicImages.length > 0
      ? mergeNamedAssets(lec.assets.topicImages, hydratedMedia.topicImages)
      : lec.assets.topicImages;

  const nextRecordings =
    hydratedMedia && hydratedMedia.recordings.length > 0
      ? hydratedMedia.recordings.map((r, idx) => {
          const existing = lec.assets.recordings?.find(
            (er) => er.name.toLowerCase() === r.name.toLowerCase(),
          );
          return {
            id: existing?.id ?? `L${String(lec.lectureNumber).padStart(2, '0')}-REC-${idx + 1}`,
            name: r.name,
            url: r.url,
            relativePath: r.relativePath,
            durationSeconds: existing?.durationSeconds,
            durationLabel: existing?.durationLabel,
          };
        })
      : lec.assets.recordings;

  const primaryRec = nextRecordings?.[0];
  const nextVideoUrl =
    primaryRec?.url ||
    hydratedMedia?.video?.url ||
    (isBundledUrl(lec.assets.videoUrl) ? lec.assets.videoUrl : undefined);
  const nextPdfUrl =
    hydratedMedia?.pdf?.url ||
    (isBundledUrl(lec.assets.pdfUrl) ? lec.assets.pdfUrl : undefined);

  const expectedVideoNames =
    lec.assets.expectedVideoNames ??
    (nextRecordings?.map((r) => r.name) ??
      (lec.assets.videoName ? [lec.assets.videoName] : []));
  const expectedImageNames =
    lec.assets.expectedImageNames ?? nextImages.map((img) => img.name);
  const expectedPdfName = lec.assets.expectedPdfName ?? lec.assets.pdfName;

  const openableVideoSet = new Set(
    (nextRecordings ?? [])
      .filter((r) => Boolean(r.url))
      .map((r) => r.name.toLowerCase()),
  );
  if (nextVideoUrl && lec.assets.videoName) {
    openableVideoSet.add(lec.assets.videoName.toLowerCase());
  }
  const openableImgSet = new Set(
    nextImages.filter((img) => Boolean(img.url)).map((img) => img.name.toLowerCase()),
  );

  const missingFiles: string[] = [];
  let verifiedVideoCount = 0;
  for (const name of expectedVideoNames) {
    if (openableVideoSet.has(name.toLowerCase())) {
      verifiedVideoCount++;
    } else {
      missingFiles.push(name);
    }
  }
  let verifiedImageCount = 0;
  for (const name of expectedImageNames) {
    if (openableImgSet.has(name.toLowerCase())) {
      verifiedImageCount++;
    } else {
      missingFiles.push(name);
    }
  }
  const verifiedPdf = expectedPdfName ? Boolean(nextPdfUrl) : false;
  if (expectedPdfName && !verifiedPdf) {
    missingFiles.push(expectedPdfName);
  }

  const nextTranslationLines =
    lec.translationLines.length === 0 && lec.assets.translationDraftRaw
      ? parseTranslationDraftLines(lec.assets.translationDraftRaw, nextRecordings ?? [])
      : lec.translationLines;

  let nextCards = lec.topicCards.map((card, idx) => {
    const img = matchTopicImageForCard(card, idx, nextImages);
    return img
      ? { ...card, customImageUrl: img.url, customImageName: img.name }
      : card;
  });
  if (lec.lectureNumber === 15) {
    nextCards = enhanceLecture15TopicCardsAndImages(nextCards, nextImages);
  }

  const nextAssets: ImportedAssetSummary = {
    ...lec.assets,
    videoName: primaryRec?.name ?? hydratedMedia?.video?.name ?? lec.assets.videoName,
    videoUrl: nextVideoUrl,
    ...(nextRecordings ? { recordings: nextRecordings } : {}),
    pdfName: hydratedMedia?.pdf?.name ?? lec.assets.pdfName,
    pdfUrl: nextPdfUrl,
    topicImages: nextImages,
    expectedVideoNames,
    expectedImageNames,
    ...(expectedPdfName ? { expectedPdfName } : {}),
    reloadVerification: {
      checkedAt: new Date().toISOString(),
      allSavedFilesOpenable: missingFiles.length === 0,
      verifiedVideoCount,
      expectedVideoCount: expectedVideoNames.length,
      verifiedImageCount,
      expectedImageCount: expectedImageNames.length,
      verifiedPdf,
      expectedPdf: Boolean(expectedPdfName),
      missingFiles,
      note:
        missingFiles.length === 0
          ? 'Reload check passed: all saved media blobs and text sources reopened cleanly.'
          : `Reload check: ${missingFiles.length} saved file(s) could not be reopened from browser IndexedDB (${missingFiles.join(', ')}).`,
    },
  };
  nextAssets.recognition = buildFileRecognitionStatus(nextAssets);

  return {
    ...lec,
    status:
      lec.status === 'imported' ||
      Boolean(nextVideoUrl) ||
      nextImages.length > 0 ||
      Boolean(lec.detailedNotesRaw.trim()) ||
      nextTranslationLines.length > 0
        ? ('imported' as const)
        : 'pending',
    assets: nextAssets,
    translationLines: nextTranslationLines,
    topicCards: nextCards,
  };
}

export function verifyReferenceCollectionsAfterReload(
  collections: ReferenceCollectionRecord[] | undefined,
  hydratedRefMedia: Map<
    ReferenceCollectionId,
    Array<{ name: string; relativePath: string; kind: 'image' | 'pdf'; url: string }>
  >,
): ReferenceCollectionRecord[] {
  const base =
    collections && collections.length > 0
      ? collections
      : DEFAULT_REFERENCE_COLLECTIONS.map((c) => ({
          ...c,
          files: c.files.map((f) => ({ ...f })),
          fileAudit: [...c.fileAudit],
        }));

  return base.map((col) => {
    const mediaList = hydratedRefMedia.get(col.id) ?? [];
    const byName = new Map(mediaList.map((m) => [m.name.toLowerCase(), m]));

    const nextFiles: ReferenceCollectionFileRecord[] = col.files.map((f) => {
      if (f.kind === 'text') {
        return {
          ...f,
          reopenStatus: f.textContent !== undefined ? 'text-saved' : 'missing-blob',
        };
      }
      if (f.url && f.url.startsWith('/assets/')) {
        return {
          ...f,
          reopenStatus: 'verified',
        };
      }
      const hydrated = byName.get(f.name.toLowerCase());
      if (hydrated) {
        return {
          ...f,
          url: hydrated.url,
          reopenStatus: 'verified',
        };
      }
      return {
        ...f,
        url: undefined,
        reopenStatus: 'missing-blob',
      };
    });

    const knownLower = new Set(nextFiles.map((f) => f.name.toLowerCase()));
    for (const m of mediaList) {
      if (!knownLower.has(m.name.toLowerCase())) {
        nextFiles.push({
          name: m.name,
          relativePath: m.relativePath,
          kind: m.kind,
          url: m.url,
          reopenStatus: 'verified',
        });
      }
    }

    return {
      ...col,
      files: nextFiles,
    };
  });
}

function makeApprovedSnapshot(
  rule: StudyRule,
  version: number,
  approvedAt: string,
): ApprovedRuleSnapshot {
  return {
    version,
    approvedWording: rule.approvedWording.trim(),
    observableCondition: rule.observableCondition.trim(),
    invalidation: rule.invalidation.trim(),
    sourceTimestamp: rule.timestamp,
    approvedAt,
    evidenceStatus: rule.evidenceStatus,
    ...(rule.extremeCandleRef ? { extremeCandleRef: rule.extremeCandleRef } : {}),
    ...(rule.confirmationCandleRef
      ? { confirmationCandleRef: rule.confirmationCandleRef }
      : {}),
  };
}

export function updateRuleInState(
  state: StudyDeskState,
  ruleId: string,
  patch: Partial<
    Pick<
      StudyRule,
      | 'title'
      | 'timestamp'
      | 'timestampVerified'
      | 'recordingName'
      | 'plainMeaning'
      | 'observableCondition'
      | 'invalidation'
      | 'evidenceStatus'
      | 'teacherStatement'
      | 'teacherStatementSource'
      | 'quotationVerified'
      | 'aiInterpretation'
      | 'approvedWording'
      | 'approvedForCodebook'
      | 'extremeCandleRef'
      | 'confirmationCandleRef'
    >
  >,
): StudyDeskState {
  const nowIso = new Date().toISOString();
  const nextRules = state.rules.map((rule) => {
    if (rule.id !== ruleId) return rule;

    const merged: StudyRule = {
      ...rule,
      ...patch,
      userEditedAt: nowIso,
    };

    if (patch.quotationVerified !== undefined) {
      merged.teacherStatementSource = patch.quotationVerified
        ? 'verified-quote'
        : 'translated-paraphrase';
    }

    const wordingOrCriteriaChanged =
      (patch.approvedWording !== undefined &&
        patch.approvedWording.trim() !== rule.approvedWording.trim()) ||
      (patch.observableCondition !== undefined &&
        patch.observableCondition.trim() !== rule.observableCondition.trim()) ||
      (patch.invalidation !== undefined &&
        patch.invalidation.trim() !== rule.invalidation.trim()) ||
      (patch.plainMeaning !== undefined &&
        patch.plainMeaning.trim() !== rule.plainMeaning.trim()) ||
      (patch.timestamp !== undefined &&
        patch.timestamp.trim() !== rule.timestamp.trim());

    // Unresolved items can never be approved for the codebook
    if (merged.evidenceStatus === 'unresolved') {
      merged.approvedForCodebook = false;
      merged.reviewState = rule.approvedSnapshot ? 'in-review' : 'draft';
      return merged;
    }

    const canBeApproved =
      Boolean(patch.approvedForCodebook) &&
      merged.approvedWording.trim().length > 0;

    if (canBeApproved) {
      const nextVersion =
        rule.approvedSnapshot && wordingOrCriteriaChanged
          ? rule.version + 1
          : rule.version || 1;
      merged.version = nextVersion;
      merged.reviewState = 'approved';
      merged.approvedForCodebook = true;
      merged.approvedAt = nowIso;
      merged.approvedSnapshot = makeApprovedSnapshot(merged, nextVersion, nowIso);
    } else if (patch.approvedForCodebook === false && !wordingOrCriteriaChanged) {
      // Explicit decision to keep / return to review (or draft if never approved)
      merged.approvedForCodebook = false;
      merged.reviewState = rule.approvedSnapshot ? 'in-review' : 'draft';
    } else if (rule.approvedSnapshot && wordingOrCriteriaChanged) {
      // Editing wording of an already-approved rule increments version and returns the new version to review,
      // while preserving the earlier explicitly approved snapshot until the new version is approved.
      merged.version = Math.max(rule.version + 1, rule.approvedSnapshot.version + 1);
      merged.reviewState = 'in-review';
      merged.approvedForCodebook = false;
    } else {
      merged.reviewState = rule.approvedSnapshot ? 'in-review' : 'draft';
      merged.approvedForCodebook = false;
    }

    return merged;
  });

  const editedRule = nextRules.find((r) => r.id === ruleId);
  if (!editedRule) {
    return { ...state, rules: nextRules };
  }

  const nextLectures = state.lectures.map((lec) => {
    if (lec.lectureNumber !== editedRule.lectureNumber) return lec;
    return {
      ...lec,
      topicCards: lec.topicCards.map((card) => {
        if (card.linkedRuleId !== ruleId) return card;
        const preferredSummary =
          editedRule.reviewState === 'approved' && editedRule.approvedWording.trim()
            ? editedRule.approvedWording
            : editedRule.plainMeaning;
        return {
          ...card,
          shortExplanation: preferredSummary,
          invalidation: editedRule.invalidation,
          timestamp: editedRule.timestamp,
        };
      }),
    };
  });

  return {
    ...state,
    lectures: nextLectures,
    rules: nextRules,
  };
}

export function approveRuleInState(
  state: StudyDeskState,
  ruleId: string,
): StudyDeskState {
  const target = state.rules.find((r) => r.id === ruleId);
  if (!target) return state;
  const candidateWording =
    target.approvedWording.trim() || target.plainMeaning.trim();
  return updateRuleInState(state, ruleId, {
    approvedWording: candidateWording,
    approvedForCodebook: true,
    evidenceStatus:
      target.evidenceStatus === 'unresolved'
        ? 'our-interpretation'
        : target.evidenceStatus,
  });
}

export function resolveOpenQuestionInState(
  state: StudyDeskState,
  questionId: string,
  resolutionWording: string,
  approveLinkedRule = false,
): StudyDeskState {
  const trimmed = resolutionWording.trim();
  const targetQuestion = state.openQuestions.find((q) => q.id === questionId);
  const nextQuestions: OpenQuestion[] = state.openQuestions.map((q) =>
    q.id === questionId
      ? {
          ...q,
          status: trimmed ? ('resolved' as const) : ('unresolved' as const),
          resolutionWording: trimmed,
        }
      : q,
  );

  let nextState: StudyDeskState = {
    ...state,
    openQuestions: nextQuestions,
  };

  if (targetQuestion?.linkedRuleId && trimmed) {
    nextState = updateRuleInState(nextState, targetQuestion.linkedRuleId, {
      approvedWording: trimmed,
      plainMeaning: trimmed,
      evidenceStatus: approveLinkedRule ? 'teacher-stated' : 'our-interpretation',
      approvedForCodebook: approveLinkedRule,
    });
  }

  return nextState;
}

export function buildApprovedCodebookExport(
  rules: StudyRule[],
  exportedAt = new Date().toISOString(),
): CodebookExportDocument {
  // Strictly export ONLY versions explicitly approved by the operator (approvedSnapshot).
  // Drafts and unapproved in-review edits are excluded; if an approved rule has a newer unapproved edit,
  // only the earlier explicitly approved snapshot version is exported.
  const approvedEntries = rules
    .filter(
      (rule) =>
        Boolean(rule.approvedSnapshot) &&
        rule.approvedSnapshot!.approvedWording.trim().length > 0 &&
        rule.approvedSnapshot!.evidenceStatus !== 'unresolved',
    )
    .map((rule) => {
      const snap = rule.approvedSnapshot!;
      return {
        id: rule.id,
        lectureNumber: rule.lectureNumber,
        timestamp: snap.sourceTimestamp,
        version: snap.version,
        approvedAt: snap.approvedAt,
        title: rule.title,
        approvedWording: snap.approvedWording,
        observableCondition: snap.observableCondition,
        invalidation: snap.invalidation,
        evidenceStatus: snap.evidenceStatus,
        ...(snap.extremeCandleRef
          ? { extremeCandleRef: snap.extremeCandleRef }
          : {}),
        ...(snap.confirmationCandleRef
          ? { confirmationCandleRef: snap.confirmationCandleRef }
          : {}),
      };
    });

  return {
    schemaVersion: '1.1.0',
    course: 'MS Trader — 18-Lecture Personal Automation Codebook',
    exportedAt,
    approvedRuleCount: approvedEntries.length,
    rules: approvedEntries,
  };
}

export function calculateStudyProgress(state: StudyDeskState): {
  importedLectureCount: number;
  totalLectureCount: number;
  pendingLectureCount: number;
  completedCardCount: number;
  totalCardCountInImported: number;
  completedQuizCount: number;
  totalQuizCountInImported: number;
  approvedRuleCount: number;
  inReviewRuleCount: number;
  draftRuleCount: number;
  totalRuleCount: number;
  unresolvedQuestionCount: number;
} {
  const importedLectures = state.lectures.filter((l) => l.status === 'imported');
  const totalCardCountInImported = importedLectures.reduce(
    (sum, lec) => sum + lec.topicCards.length,
    0,
  );
  const importedCardIds = new Set(
    importedLectures.flatMap((lec) => lec.topicCards.map((c) => c.id)),
  );
  const completedCardCount = state.progress.completedCardIds.filter((id) =>
    importedCardIds.has(id),
  ).length;

  const importedQuizIds = new Set(
    importedLectures.flatMap((lec) =>
      lec.topicCards.filter((c) => Boolean(c.quiz)).map((c) => c.quiz!.id),
    ),
  );
  const completedQuizCount = state.progress.completedQuizIds.filter((id) =>
    importedQuizIds.has(id),
  ).length;

  const approvedRuleCount = state.rules.filter((r) =>
    Boolean(r.approvedSnapshot),
  ).length;
  const inReviewRuleCount = state.rules.filter(
    (r) => r.reviewState === 'in-review',
  ).length;
  const draftRuleCount = state.rules.filter(
    (r) => r.reviewState === 'draft' && !r.approvedSnapshot,
  ).length;

  return {
    importedLectureCount: importedLectures.length,
    totalLectureCount: state.lectures.length,
    pendingLectureCount: state.lectures.length - importedLectures.length,
    completedCardCount,
    totalCardCountInImported,
    completedQuizCount,
    totalQuizCountInImported: importedQuizIds.size,
    approvedRuleCount,
    inReviewRuleCount,
    draftRuleCount,
    totalRuleCount: state.rules.length,
    unresolvedQuestionCount: state.openQuestions.filter(
      (q) => q.status === 'unresolved',
    ).length,
  };
}

/** Shared by direct card clicks and search. Never seek a missing part on another video. */
export function resolveStudyLink(state: Pick<StudyDeskState, 'lectures' | 'progress'>, link: SearchResultItem) {
  const lecture = state.lectures.find(l => l.lectureNumber === link.lectureNumber);
  if (!lecture) return null;
  const card = lecture.topicCards.find(c => c.id === link.targetCardId);
  const parts = lecture.assets.recordings ?? [];
  const same = link.lectureNumber === state.progress.lastLectureNumber;
  const first = parts[0]?.name ?? lecture.assets.videoName;
  const current = same && parts.some(r => r.name === state.progress.lastRecordingName) ? state.progress.lastRecordingName : first;
  const requested = link.recordingName || card?.recordingName;
  // A stale result must not apply its time to a newly assigned or ambiguous part.
  const staleCard = link.kind === 'card' && (!card || (card.recordingName && card.recordingName !== requested));
  const missing = staleCard || (requested
    ? parts.length ? parts.filter(r => r.name === requested).length !== 1 : requested !== first
    : parts.length > 1);
  const times = link.timestamp.trim().split(/(?:\bto\b|[-–—])/i).map(t => t.trim());
  const valid = times.length <= 2 && times.every(t => /^(?:\d+:)?\d+:[0-5]\d$/.test(t) &&
    (t.split(':').length < 3 || Number(t.split(':')[1]) < 60) && Number.isSafeInteger(parseTimestampSeconds(t)));
  const verified = link.timestampVerified !== false && (link.kind !== 'card' || card?.timestampVerified !== false);
  const start = parseTimestampSeconds(times[0]);
  const seconds = !missing && valid && verified && !['question','notes'].includes(link.kind) &&
    (link.kind === 'card' || link.timestampVerified === true || start > 0) ? start : null;
  // Selecting an unverified card can still open the explanation. Keep the current
  // player mounted, including its position, until a specific clip is requested.
  const recordingName = missing || (same && seconds === null) ? current : requested || current;
  return { seconds, recordingName, missing: Boolean(missing), resetPosition: !same || current !== recordingName,
    ruleId: link.targetRuleId ?? card?.linkedRuleId, cardId: card?.id };
}

export function searchStudyDesk(
  state: StudyDeskState,
  query: string,
  lectureFilter: number | 'all' = 'all',
): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results: SearchResultItem[] = [];
  const importedNums = new Set(
    state.lectures.filter((l) => l.status === 'imported').map((l) => l.lectureNumber),
  );

  for (const rule of state.rules) {
    if (lectureFilter !== 'all' && rule.lectureNumber !== lectureFilter) continue;
    const haystack = [
      rule.id,
      rule.title,
      rule.plainMeaning,
      rule.observableCondition,
      rule.invalidation,
      rule.teacherStatement,
      rule.approvedWording,
    ]
      .join(' ')
      .toLowerCase();
    if (haystack.includes(q)) {
      results.push({
        id: `rule-${rule.id}`,
        kind: 'rule',
        lectureNumber: rule.lectureNumber,
        timestamp: rule.timestamp,
        recordingName: rule.recordingName,
        timestampVerified: rule.timestampVerified,
        title: `${rule.id} · ${rule.title}`,
        snippet: rule.approvedWording || rule.plainMeaning,
        targetRuleId: rule.id,
        targetCardId: rule.relatedTopicCardId,
      });
    }
  }

  for (const lec of state.lectures) {
    if (lec.status !== 'imported') continue;
    if (lectureFilter !== 'all' && lec.lectureNumber !== lectureFilter) continue;

    for (const card of lec.topicCards) {
      const hay = [
        card.title,
        card.shortExplanation,
        card.recordingName,
        card.visibleNow,
        card.waitingFor,
        card.invalidation,
      ]
        .join(' ')
        .toLowerCase();
      if (hay.includes(q)) {
        results.push({
          id: `card-${card.id}`,
          kind: 'card',
          lectureNumber: lec.lectureNumber,
          timestamp: card.timestamp,
          recordingName: card.recordingName,
          timestampVerified: card.timestampVerified,
          title: `Topic ${card.indexNumber}/${card.totalInLecture} · ${card.title}`,
          snippet: card.shortExplanation,
          targetCardId: card.id,
          targetRuleId: card.linkedRuleId,
        });
      }
    }

    if (lec.detailedNotesRaw.toLowerCase().includes(q)) {
      const idx = lec.detailedNotesRaw.toLowerCase().indexOf(q);
      const start = Math.max(0, idx - 45);
      const end = Math.min(lec.detailedNotesRaw.length, idx + 115);
      results.push({
        id: `notes-L${lec.lectureNumber}`,
        kind: 'notes',
        lectureNumber: lec.lectureNumber,
        timestamp: '00:00',
        title: `L${String(lec.lectureNumber).padStart(2, '0')} Detailed Notes Match`,
        snippet: `…${lec.detailedNotesRaw.slice(start, end).trim()}…`,
      });
    }

    let draftMatches = 0;
    for (const line of lec.translationLines) {
      if (line.text.toLowerCase().includes(q)) {
        results.push({
          id: `draft-L${lec.lectureNumber}-${line.timestamp}-${draftMatches}`,
          kind: 'translation',
          lectureNumber: lec.lectureNumber,
          timestamp: line.timestamp,
          title: `Translated Paraphrase Draft (${line.timestamp})`,
          recordingName: line.recordingName,
          timestampVerified: line.timestampVerified,
          snippet: line.text,
        });
        draftMatches++;
        if (draftMatches >= 6) break;
      }
    }
  }

  for (const question of state.openQuestions) {
    if (lectureFilter !== 'all' && question.lectureNumber !== lectureFilter) continue;
    const hay = [question.title, question.question, question.whyItMatters]
      .join(' ')
      .toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `question-${question.id}`,
        kind: 'question',
        lectureNumber: question.lectureNumber,
        timestamp: question.timestamp,
        recordingName: question.recordingName,
        title: `Open Question · ${question.title}`,
        snippet: question.question,
        targetRuleId: question.linkedRuleId,
      });
    }
  }

  for (const term of state.glossary) {
    if (lectureFilter !== 'all' && term.lectureNumber !== lectureFilter) continue;
    if (!importedNums.has(term.lectureNumber) && lectureFilter !== 'all') {
      continue;
    }
    const hay = [term.term, term.definition, term.distinctionNote]
      .join(' ')
      .toLowerCase();
    if (hay.includes(q)) {
      results.push({
        id: `glossary-${term.id}`,
        kind: 'glossary',
        lectureNumber: term.lectureNumber,
        timestamp: term.timestamp,
        title: `Glossary · ${term.term}`,
        snippet: term.definition,
      });
    }
  }

  return results;
}

export function serializeStudyState(state: StudyDeskState): string {
  const sanitized: StudyDeskState = {
    ...state,
    lectures: state.lectures.map((lec) => ({
      ...lec,
      assets: {
        ...lec.assets,
        videoUrl: lec.assets.videoUrl?.startsWith('blob:')
          ? undefined
          : lec.assets.videoUrl,
        ...(lec.assets.recordings
          ? {
              recordings: lec.assets.recordings.map((rec) => ({
                ...rec,
                url: rec.url.startsWith('blob:') ? '' : rec.url,
              })),
            }
          : {}),
        pdfUrl: lec.assets.pdfUrl?.startsWith('blob:')
          ? undefined
          : lec.assets.pdfUrl,
        topicImages: lec.assets.topicImages.map((img) => ({
          ...img,
          url: img.url.startsWith('blob:') ? '' : img.url,
        })),
      },
      topicCards: lec.topicCards.map((card) => ({
        ...card,
        customImageUrl: card.customImageUrl?.startsWith('blob:')
          ? undefined
          : card.customImageUrl,
      })),
    })),
    referenceCollections: (state.referenceCollections ?? DEFAULT_REFERENCE_COLLECTIONS).map(
      (col) => ({
        ...col,
        files: col.files.map((f) => ({
          ...f,
          url: f.url?.startsWith('blob:') ? undefined : f.url,
        })),
      }),
    ),
    markingAttempts: (state.markingAttempts ?? []).map((attempt) => ({
      ...attempt,
      ...(attempt.teacherSnapshot?.referenceImageUrl?.startsWith('blob:')
        ? {
            teacherSnapshot: {
              ...attempt.teacherSnapshot,
              referenceImageUrl: undefined,
            },
          }
        : {}),
    })),
    tutorHistory: (state.tutorHistory ?? []).slice(-12).map((turn) => ({
      ...turn,
      citations: turn.citations.map((cit) => ({
        ...cit,
        ...(cit.figureUrl?.startsWith('blob:') ? { figureUrl: undefined } : {}),
        ...(cit.pdfUrl?.startsWith('blob:') ? { pdfUrl: undefined } : {}),
      })),
    })),
    coursePackHistory: (state.coursePackHistory ?? []).slice(0, 10),
    chartMoments: (state.chartMoments ?? []).slice(0, 20),
    teachingSessionDiffs: (state.teachingSessionDiffs ?? []).slice(0, 30),
  };
  return JSON.stringify(sanitized);
}

function isUntouchedAutoPlaceholderRule(rule: StudyRule): boolean {
  return (
    !rule.userEditedAt &&
    !rule.approvedAt &&
    !rule.approvedSnapshot &&
    /Auto-created placeholder from imported lecture folder/i.test(
      rule.aiInterpretation ?? '',
    )
  );
}

export function mergePersistedState(
  seed: StudyDeskState,
  rawJson: string | null,
): StudyDeskState {
  if (!rawJson) return seed;
  try {
    const parsed = JSON.parse(rawJson) as Partial<StudyDeskState>;
    if (!parsed || typeof parsed !== 'object') return seed;

    const savedLecturesMap = new Map(
      (parsed.lectures ?? []).map((l) => [l.lectureNumber, l]),
    );
    const savedRulesMap = new Map((parsed.rules ?? []).map((r) => [r.id, r]));
    const savedQuestionsMap = new Map(
      (parsed.openQuestions ?? []).map((q) => [q.id, q]),
    );

    const mergedLectures: LectureRecord[] = seed.lectures.map((seedLec) => {
      const saved = savedLecturesMap.get(seedLec.lectureNumber);
      if (!saved) return seedLec;

      // Never retain old invented titles for non-imported pending lectures
      const isImported = saved.status === 'imported';
      const title = isImported
        ? saved.titleVerified
          ? saved.title
          : seedLec.titleVerified
            ? seedLec.title
            : seedLec.title
        : seedLec.title;

      const mergedAssets: ImportedAssetSummary = {
        ...seedLec.assets,
        ...saved.assets,
        videoUrl: saved.assets?.videoUrl || seedLec.assets.videoUrl,
        pdfUrl: saved.assets?.pdfUrl || seedLec.assets.pdfUrl,
        topicImages:
          saved.assets?.topicImages && saved.assets.topicImages.length > 0
            ? saved.assets.topicImages
            : seedLec.assets.topicImages,
      };
      if (isImported) {
        mergedAssets.recognition = buildFileRecognitionStatus(mergedAssets);
      }

      const mergedCards: TopicCard[] =
        saved.topicCards && saved.topicCards.length > 0
          ? saved.topicCards.map((sc) => {
              const matchSeed = seedLec.topicCards.find((c) => c.id === sc.id);
              if (matchSeed && !saved.assets?.studyIndexName) {
                const hasLegacyFixturePrice =
                  /\b112\.0\b|\b118\.0\b/.test(sc.visibleNow ?? '') ||
                  /\b112\.0\b|\b118\.0\b/.test(sc.waitingFor ?? '');
                return {
                  ...matchSeed,
                  ...sc,
                  ...(hasLegacyFixturePrice
                    ? {
                        visibleNow: matchSeed.visibleNow,
                        waitingFor: matchSeed.waitingFor,
                      }
                    : {}),
                  // Preserve updated course accuracy on L03-C03..C05 unless user edited the linked rule
                  diagram: matchSeed.diagram,
                  comparisonExamples: matchSeed.comparisonExamples,
                  quiz: matchSeed.quiz,
                  watchExampleTimestamp:
                    sc.watchExampleTimestamp ?? matchSeed.watchExampleTimestamp,
                };
              }
              // Scrub legacy injected fallback "15:33" on non-L03 cards if the card timestamp wasn't 15:33
              return {
                ...sc,
                watchExampleTimestamp:
                  sc.lectureNumber !== 3 &&
                  sc.watchExampleTimestamp === '15:33' &&
                  sc.timestamp !== '15:33'
                    ? sc.timestamp
                    : sc.watchExampleTimestamp,
              };
            })
          : seedLec.topicCards;

      return {
        ...seedLec,
        status: saved.status ?? seedLec.status,
        title,
        titleVerified: Boolean(
          saved.titleVerified || seedLec.titleVerified,
        ),
        subtitle: isImported ? saved.subtitle || seedLec.subtitle : seedLec.subtitle,
        durationSeconds: saved.durationSeconds ?? seedLec.durationSeconds,
        durationLabel: saved.durationLabel ?? seedLec.durationLabel,
        detailedNotesRaw: saved.detailedNotesRaw || seedLec.detailedNotesRaw,
        translationLines:
          saved.translationLines && saved.translationLines.length > 0
            ? saved.translationLines
            : seedLec.translationLines,
        assets: mergedAssets,
        topicCards: mergedCards,
        moments:
          saved.moments && saved.moments.length > 0
            ? saved.moments
            : saved.assets?.studyIndexName
              ? mergedCards.flatMap((c) => c.moments ?? [])
              : seedLec.moments ?? buildLectureMoments(seedLec.lectureNumber, mergedCards),
      };
    });

    const mergedRules: StudyRule[] = seed.rules.map((sr) => {
      const saved = savedRulesMap.get(sr.id);
      if (!saved) return sr;

      // Scrub legacy unedited demo pre-approvals from v1 seed
      const wasLegacySeedApproval =
        saved.approvedForCodebook &&
        !saved.userEditedAt &&
        !saved.approvedAt &&
        !saved.approvedSnapshot;

      if (wasLegacySeedApproval) {
        return {
          ...sr,
          reviewState: 'draft',
          approvedForCodebook: false,
          approvedWording: '',
          approvedSnapshot: undefined,
        };
      }

      // Migrate genuine user approvals from v1 storage that lack approvedSnapshot
      let approvedSnapshot = saved.approvedSnapshot;
      let reviewState: RuleReviewState = saved.reviewState ?? 'draft';
      if (
        !approvedSnapshot &&
        saved.approvedForCodebook &&
        saved.userEditedAt &&
        saved.approvedWording?.trim() &&
        saved.evidenceStatus !== 'unresolved'
      ) {
        const ver = saved.version ?? 1;
        const ts = saved.approvedAt ?? saved.userEditedAt;
        approvedSnapshot = {
          version: ver,
          approvedWording: saved.approvedWording.trim(),
          observableCondition:
            saved.observableCondition ?? sr.observableCondition,
          invalidation: saved.invalidation ?? sr.invalidation,
          sourceTimestamp: saved.timestamp ?? sr.timestamp,
          approvedAt: ts,
          evidenceStatus: saved.evidenceStatus ?? sr.evidenceStatus,
        };
        reviewState = 'approved';
      }

      return {
        ...sr,
        ...saved,
        // Keep updated course accuracy on unedited seed rules
        ...(saved.userEditedAt ? {} : { plainMeaning: sr.plainMeaning, invalidation: sr.invalidation }),
        version: saved.version ?? 1,
        reviewState,
        teacherStatementSource:
          saved.quotationVerified
            ? 'verified-quote'
            : saved.teacherStatementSource ?? sr.teacherStatementSource,
        approvedSnapshot,
      };
    });

    for (const savedRule of parsed.rules ?? []) {
      if (seed.rules.some((sr) => sr.id === savedRule.id)) continue;
      if (isUntouchedAutoPlaceholderRule(savedRule)) continue;

      let approvedSnapshot = savedRule.approvedSnapshot;
      let reviewState: RuleReviewState = savedRule.reviewState ?? 'draft';
      if (
        !approvedSnapshot &&
        savedRule.approvedForCodebook &&
        savedRule.approvedWording?.trim()
      ) {
        const ts =
          savedRule.approvedAt ??
          savedRule.userEditedAt ??
          new Date().toISOString();
        approvedSnapshot = {
          version: savedRule.version ?? 1,
          approvedWording: savedRule.approvedWording.trim(),
          observableCondition: savedRule.observableCondition,
          invalidation: savedRule.invalidation,
          sourceTimestamp: savedRule.timestamp,
          approvedAt: ts,
          evidenceStatus: savedRule.evidenceStatus,
        };
        reviewState = 'approved';
      }

      mergedRules.push({
        ...savedRule,
        version: savedRule.version ?? 1,
        reviewState,
        teacherStatementSource:
          savedRule.quotationVerified ? 'verified-quote' : 'translated-paraphrase',
        approvedSnapshot,
      });
    }

    const seedQuestionIds = new Set(seed.openQuestions.map((sq) => sq.id));
    const mergedQuestions: OpenQuestion[] = [
      ...seed.openQuestions.map((sq) => {
        const saved = savedQuestionsMap.get(sq.id);
        return saved ? { ...sq, ...saved, comparison: sq.comparison } : sq;
      }),
      ...(parsed.openQuestions ?? []).filter((q) => !seedQuestionIds.has(q.id)),
    ];

    const mergedReferenceCollections: ReferenceCollectionRecord[] = (
      seed.referenceCollections ?? DEFAULT_REFERENCE_COLLECTIONS
    ).map((seedCol) => {
      const savedCol = (parsed.referenceCollections ?? []).find(
        (c) => c.id === seedCol.id,
      );
      if (!savedCol) return seedCol;
      const savedFiles = Array.isArray(savedCol.files) ? savedCol.files : [];
      const mergedByName = new Map<string, ReferenceCollectionFileRecord>();
      for (const sf of seedCol.files) {
        mergedByName.set(sf.name.toLowerCase(), sf);
      }
      for (const f of savedFiles) {
        const key = f.name.toLowerCase();
        const seedMatch = mergedByName.get(key);
        mergedByName.set(
          key,
          seedMatch && f.kind !== 'text' && !f.url && seedMatch.url
            ? { ...f, url: seedMatch.url, reopenStatus: 'verified' }
            : f,
        );
      }
      return {
        ...seedCol,
        ...savedCol,
        importedAt: savedCol.importedAt || seedCol.importedAt,
        sourceLabel:
          savedFiles.length > 0 ? savedCol.sourceLabel : seedCol.sourceLabel,
        files: Array.from(mergedByName.values()),
        fileAudit: Array.isArray(savedCol.fileAudit) ? savedCol.fileAudit : [],
      };
    });

    return {
      lectures: mergedLectures,
      rules: mergedRules,
      openQuestions: mergedQuestions,
      glossary: seed.glossary,
      referenceCollections: mergedReferenceCollections,
      progress: {
        ...seed.progress,
        ...(parsed.progress ?? {}),
      },
      markingAttempts: Array.isArray(parsed.markingAttempts)
        ? parsed.markingAttempts
        : [],
      tutorHistory: Array.isArray(parsed.tutorHistory)
        ? parsed.tutorHistory
        : [],
      coursePackHistory: Array.isArray(parsed.coursePackHistory)
        ? parsed.coursePackHistory
        : [],
      chartMoments: Array.isArray(parsed.chartMoments)
        ? parsed.chartMoments
        : [],
      teachingSessionDiffs: Array.isArray(parsed.teachingSessionDiffs)
        ? parsed.teachingSessionDiffs
        : [],
    };
  } catch {
    return seed;
  }
}
