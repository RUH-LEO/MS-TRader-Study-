import { VERIFIED_LECTURE_METADATA } from '../data/courseSeed';
import type {
  ApprovedRuleSnapshot,
  ClassifiedFolderImport,
  CodebookExportDocument,
  EvidenceStatus,
  FileRecognitionStatus,
  ImportedAssetSummary,
  LectureRecord,
  OpenQuestion,
  RecordingAsset,
  RuleReviewState,
  SearchResultItem,
  StudyDeskState,
  StudyIndexCardInput,
  StudyIndexDocument,
  StudyRule,
  TeachingMoment,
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

export function extractLectureNumberFromNames(names: string[]): number | null {
  for (const raw of names) {
    const match = raw.match(/(?:lecture|lec|l)\s*[-_ ]*0*(\d{1,2})(?!\d)/i);
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (num >= 1 && num <= 18) return num;
    }
  }
  return null;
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
  const lower = cleaned.toLowerCase();
  if (!lower || lower.length < 3) return true;
  return /^(mobile|video|guide|illustrated quick guide|quick guide|detailed study notes|study notes|notes|translation|working draft|translation working draft|draft|recording|lecture\s*\d*)$/i.test(
    lower,
  );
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
      if (candidate && !/^pending$/i.test(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export function extractLectureTitleFromFilenames(files: File[]): string | null {
  for (const file of files) {
    const rel = getRelativePath(file);
    const segments = rel.split('/').filter(Boolean);
    for (const seg of [file.name, ...segments.slice(0, -1)]) {
      const cleaned = cleanTitleCandidate(seg);
      if (!isGenericAssetFilename(cleaned)) {
        return cleaned;
      }
    }
  }
  return null;
}

export function classifyImportedFiles(files: File[]): ClassifiedFolderImport {
  const videoFiles: File[] = [];
  let pdfFile: File | null = null;
  const topicImageFiles: File[] = [];
  let detailedNotesFile: File | null = null;
  let translationDraftFile: File | null = null;
  let studyIndexFile: File | null = null;
  const unrecognizedFiles: File[] = [];

  const candidateNames: string[] = [];
  const validFiles = files.filter((f) => !isIgnoredSystemFile(f));

  for (const file of validFiles) {
    const relPath = getRelativePath(file);
    candidateNames.push(relPath);
    const lower = file.name.toLowerCase();

    if (
      lower.endsWith('.mp4') ||
      lower.endsWith('.webm') ||
      lower.endsWith('.mov') ||
      lower.endsWith('.m4v')
    ) {
      videoFiles.push(file);
      continue;
    }

    if (lower.endsWith('.pdf')) {
      if (!pdfFile) pdfFile = file;
      continue;
    }

    if (
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp')
    ) {
      topicImageFiles.push(file);
      continue;
    }

    if (lower.endsWith('.json')) {
      const isIgnoredConfigJson =
        /^(?:package|package-lock|tsconfig|eslint|prettier|vite)/i.test(lower);
      if (!isIgnoredConfigJson) {
        if (lower === 'index.json') {
          studyIndexFile = file;
        } else if (
          !studyIndexFile &&
          (lower.includes('index') ||
            lower.includes('study') ||
            lower.includes('lecture'))
        ) {
          studyIndexFile = file;
        } else {
          unrecognizedFiles.push(file);
        }
      } else {
        unrecognizedFiles.push(file);
      }
      continue;
    }

    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      if (
        lower.includes('translat') ||
        lower.includes('transcript') ||
        lower.includes('draft') ||
        lower.includes('urdu')
      ) {
        if (!translationDraftFile) {
          translationDraftFile = file;
        } else if (!detailedNotesFile) {
          detailedNotesFile = file;
        }
      } else if (
        lower.includes('note') ||
        lower.includes('study') ||
        lower.includes('detail') ||
        lower.includes('rule')
      ) {
        if (!detailedNotesFile) {
          detailedNotesFile = file;
        } else if (!translationDraftFile) {
          translationDraftFile = file;
        }
      } else if (!detailedNotesFile) {
        detailedNotesFile = file;
      } else if (!translationDraftFile) {
        translationDraftFile = file;
      } else {
        unrecognizedFiles.push(file);
      }
      continue;
    }

    unrecognizedFiles.push(file);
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

  const detectedLectureNumber = extractLectureNumberFromNames(candidateNames);
  const detectedLectureTitle = extractLectureTitleFromFilenames(validFiles);

  return {
    detectedLectureNumber,
    detectedLectureTitle,
    videoFile: videoFiles[0] ?? null,
    videoFiles,
    pdfFile,
    topicImageFiles,
    detailedNotesFile,
    translationDraftFile,
    studyIndexFile,
    unrecognizedFiles,
  };
}

export function parseTranslationDraftLines(rawText: string): TranslationLine[] {
  const lines = rawText.split(/\r?\n/);
  const parsed: TranslationLine[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(
      /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?(?:\s*[—–\-:|]|\s+)\s*(.+)$/,
    );
    if (match) {
      parsed.push({
        timestamp: match[1],
        text: match[2].trim(),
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

function resolveRecordingNameFromItem(item: Record<string, unknown>): string | undefined {
  const keys = ['recordingName', 'recording', 'videoFile', 'videoName', 'part'] as const;
  for (const k of keys) {
    const v = item[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

export function parseStudyIndexJson(rawText: string): StudyIndexDocument | null {
  if (!rawText.trim()) return null;
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    const rawCards = Array.isArray(parsed.topicCards)
      ? parsed.topicCards
      : Array.isArray(parsed.cards)
        ? parsed.cards
        : null;
    if (!rawCards) return null;

    const topicCards: StudyIndexCardInput[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const item = rawCards[i] as Record<string, unknown>;
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
      const title =
        typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '';
      const resolvedSeconds = extractFirstSecondsCandidate(item);
      const rawTsStr = extractFirstTimestampStringCandidate(item);
      const resolvedTs = resolveIndexTimestamp(rawTsStr, resolvedSeconds);
      if (!id || !title) continue;

      const resolvedEndTimestamp = resolveIndexTimestamp(
        item.endTimestamp,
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

      const cardRecordingName = resolveRecordingNameFromItem(item);

      const rawMoments = Array.isArray(item.moments)
        ? item.moments
            .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
            .map((m) => {
              const mSec = extractFirstSecondsCandidate(m);
              const mTs = resolveIndexTimestamp(
                extractFirstTimestampStringCandidate(m),
                mSec,
              );
              const mRec = resolveRecordingNameFromItem(m);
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
            const mRec = resolveRecordingNameFromItem(m);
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
            const recName = resolveRecordingNameFromItem(r);
            return {
              ...r,
              ...(ruleTs ? { timestamp: ruleTs } : {}),
              ...(recName ? { recordingName: recName } : {}),
            };
          }) as StudyIndexDocument['rules'])
      : undefined;

    const recordings = Array.isArray(parsed.recordings)
      ? parsed.recordings
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
          .map((r) => ({
            ...(typeof r.id === 'string' ? { id: r.id } : {}),
            name: typeof r.name === 'string' ? r.name.trim() : '',
            ...(typeof r.durationSeconds === 'number'
              ? { durationSeconds: r.durationSeconds }
              : {}),
            ...(typeof r.durationLabel === 'string'
              ? { durationLabel: r.durationLabel }
              : {}),
          }))
          .filter((r) => Boolean(r.name))
      : undefined;

    return {
      ...(lectureNumber ? { lectureNumber } : {}),
      ...(typeof parsed.lectureCode === 'string'
        ? { lectureCode: parsed.lectureCode }
        : {}),
      ...(typeof parsed.title === 'string' && parsed.title.trim()
        ? { title: parsed.title.trim() }
        : {}),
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

    const mergedImages =
      payload.topicImages.length > 0 ? payload.topicImages : lec.assets.topicImages;

    const nextNotes = payload.detailedNotes?.text ?? lec.detailedNotesRaw;
    const nextTranslationLines = payload.translationDraft?.text
      ? parseTranslationDraftLines(payload.translationDraft.text)
      : lec.translationLines;

    const nextStudyIndexName =
      payload.studyIndex?.name ?? lec.assets.studyIndexName;
    const nextStudyIndexRaw =
      payload.studyIndex?.text ?? lec.assets.studyIndexRaw;
    const parsedStudyIndex = nextStudyIndexRaw
      ? parseStudyIndexJson(nextStudyIndexRaw)
      : null;

    const incomingRecordings: RecordingAsset[] | undefined =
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
          : undefined;

    const nextRecordings = incomingRecordings ?? lec.assets.recordings;
    const primaryRec = nextRecordings?.[0];

    const nextAssets: ImportedAssetSummary = {
      videoName: payload.video?.name ?? primaryRec?.name ?? lec.assets.videoName,
      videoUrl: payload.video?.url ?? primaryRec?.url ?? lec.assets.videoUrl,
      ...(nextRecordings && nextRecordings.length > 0
        ? { recordings: nextRecordings }
        : {}),
      pdfName: payload.pdf?.name ?? lec.assets.pdfName,
      pdfUrl: payload.pdf?.url ?? lec.assets.pdfUrl,
      topicImages: mergedImages,
      detailedNotesName: payload.detailedNotes?.name ?? lec.assets.detailedNotesName,
      translationDraftName:
        payload.translationDraft?.name ?? lec.assets.translationDraftName,
      ...(nextStudyIndexName ? { studyIndexName: nextStudyIndexName } : {}),
      ...(nextStudyIndexRaw ? { studyIndexRaw: nextStudyIndexRaw } : {}),
      importedAt: new Date().toISOString(),
      sourceLabel: payload.sourceLabel,
    };
    nextAssets.recognition = buildFileRecognitionStatus(nextAssets);

    const notesTitle = nextNotes
      ? extractLectureTitleFromNotes(nextNotes, targetLectureNumber)
      : null;
    const verifiedTitle =
      parsedStudyIndex?.title ??
      notesTitle ??
      payload.detectedLectureTitle ??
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

    const nextCards = parseNotesIntoTopicCards(
      targetLectureNumber,
      nextNotes,
      mergedImages,
      lec.topicCards,
      nextTranslationLines,
      targetLectureNumber === 3 && lec.topicCards.length > 0 && !parsedStudyIndex,
      parsedStudyIndex,
      nextRecordings ?? [],
    );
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
    if (nextRecordings && nextRecordings.length > 1) {
      subtitleParts.push(`${nextRecordings.length} MP4s loaded`);
    } else if (nextAssets.videoName) {
      subtitleParts.push('MP4 loaded');
    }
    if (nextCards.length > 0) subtitleParts.push(`${nextCards.length} topics`);
    if (mergedImages.length > 0) {
      subtitleParts.push(`${mergedImages.length} JPGs`);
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
        topicImages: lec.assets.topicImages.filter(
          (img) => !img.url.startsWith('blob:'),
        ),
      },
      topicCards: lec.topicCards.map((card) => ({
        ...card,
        customImageUrl: card.customImageUrl?.startsWith('blob:')
          ? undefined
          : card.customImageUrl,
      })),
    })),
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
                  // Preserve updated course accuracy on L03-C03 unless user edited the linked rule
                  diagram: matchSeed.diagram,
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

    return {
      lectures: mergedLectures,
      rules: mergedRules,
      openQuestions: mergedQuestions,
      glossary: seed.glossary,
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
