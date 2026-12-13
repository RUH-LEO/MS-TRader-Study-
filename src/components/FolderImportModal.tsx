import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  FolderInput,
  HardDrive,
  MinusCircle,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ClassifiedFolderImport,
  ReferenceCollectionId,
  TextImportRoleChoice,
} from '../types/study';
import {
  classifyImportedFiles,
  reclassifyImportedTextFiles,
  validateClassifiedStudyIndex,
} from '../utils/studyLogic';

export type ImportTargetMode = 'lecture' | ReferenceCollectionId;

interface FolderImportModalProps {
  open: boolean;
  onClose: () => void;
  defaultLectureNumber: number;
  defaultTarget?: ImportTargetMode;
  onConfirmImport: (
    targetLectureNumber: number,
    classified: ClassifiedFolderImport,
  ) => Promise<void>;
}

export function FolderImportModal({
  open,
  onClose,
  defaultLectureNumber,
  defaultTarget = 'lecture',
  onConfirmImport,
}: FolderImportModalProps) {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [targetMode, setTargetMode] = useState<ImportTargetMode>(defaultTarget);
  const [classified, setClassified] = useState<ClassifiedFolderImport | null>(null);
  const [targetLecture, setTargetLecture] = useState<number>(defaultLectureNumber);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (open && !classified) {
      setTargetLecture(defaultLectureNumber);
      setTargetMode(defaultTarget);
    }
  }, [open, defaultLectureNumber, defaultTarget, classified]);

  if (!open) return null;

  const resetAndClose = () => {
    setSelectedFiles([]);
    setClassified(null);
    onClose();
  };

  const runClassification = async (
    files: File[],
    forcedTarget?: ImportTargetMode,
  ) => {
    let result = classifyImportedFiles(files, forcedTarget);
    if (result.studyIndexFile) {
      try {
        const rawJson = await result.studyIndexFile.text();
        result = validateClassifiedStudyIndex(result, rawJson);
      } catch {
        result = validateClassifiedStudyIndex(result, null);
      }
    }
    setClassified(result);
    if (result.targetCollection === 'plan-z' || result.targetCollection === 'shared-course') {
      setTargetMode(result.targetCollection);
    } else {
      setTargetMode('lecture');
      if (result.detectedLectureNumber) {
        setTargetLecture(result.detectedLectureNumber);
      }
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setSelectedFiles(files);
    await runClassification(files, targetMode === 'lecture' ? undefined : targetMode);
  };

  const handleChangeTargetMode = async (nextMode: ImportTargetMode) => {
    setTargetMode(nextMode);
    if (selectedFiles.length > 0) {
      await runClassification(selectedFiles, nextMode);
    }
  };

  const handleTextRoleChange = (fileKey: string, nextRole: TextImportRoleChoice) => {
    if (!classified || !classified.candidateTextFiles) return;
    const overrides: Record<string, TextImportRoleChoice> = {};
    for (const entry of classified.candidateTextFiles) {
      const key = entry.relativePath || entry.fileName;
      if (key === fileKey || entry.fileName === fileKey) {
        overrides[key] = nextRole;
      } else if (
        nextRole !== 'skip' &&
        entry.assignedRole === nextRole
      ) {
        // Free the previous holder when operator explicitly assigns transcript or notes to another file
        overrides[key] = 'skip';
      } else {
        overrides[key] = entry.assignedRole;
      }
    }
    setClassified(reclassifyImportedTextFiles(classified, overrides));
  };

  const handleApply = async () => {
    if (!classified) return;
    setImporting(true);
    try {
      await onConfirmImport(targetLecture, classified);
      setSelectedFiles([]);
      setClassified(null);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  const recognizedEntries =
    classified?.fileAudit.filter((a) => a.disposition === 'recognized') ?? [];
  const skippedEntries =
    classified?.fileAudit.filter((a) => a.disposition === 'skipped') ?? [];
  const rejectedEntries =
    classified?.fileAudit.filter((a) => a.disposition === 'rejected') ?? [];

  const isReferenceTarget =
    (classified?.targetCollection ?? targetMode) === 'plan-z' ||
    (classified?.targetCollection ?? targetMode) === 'shared-course';
  const activeCollectionId: ReferenceCollectionId | null =
    (classified?.targetCollection ?? targetMode) === 'plan-z'
      ? 'plan-z'
      : (classified?.targetCollection ?? targetMode) === 'shared-course'
        ? 'shared-course'
        : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal-deep/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import Lecture Folder or Reference Set"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-ivory-line bg-surface shadow-xl">
        <div className="flex items-center justify-between border-b border-ivory-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-teal">
              <HardDrive className="h-4 w-4" />
              <span>Local Device Only · Saved Offline in Browser</span>
            </div>
            <h2 className="mt-1 font-display text-xl font-semibold text-ink">
              Import Lecture Folder, Transcripts, or Reference Set
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded border border-ivory-line p-1.5 text-ink-muted hover:bg-ivory-muted hover:text-ink"
            aria-label="Close import modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <p className="text-sm leading-relaxed text-ink-muted">
            Select a lecture folder (or individual files) for Lectures 01–18, or import directly into{' '}
            <span className="font-semibold text-ink">Plan Z References</span> or{' '}
            <span className="font-semibold text-ink">Shared Course References</span>. Existing imports, notes, and rule approvals are preserved without duplicates.
          </p>

          {/* Hidden native inputs */}
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            data-testid="import-folder-input"
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />
          <input
            ref={filesInputRef}
            type="file"
            multiple
            accept=".mp4,.webm,.mov,.m4v,.pdf,.jpg,.jpeg,.png,.webp,.txt,.md,.json,.srt,.vtt"
            data-testid="import-files-input"
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-teal bg-teal-soft/35 p-4 text-center transition-colors hover:bg-teal-soft/60"
            >
              <FolderInput className="h-6 w-6 text-teal" />
              <span className="text-sm font-semibold text-ink">
                Choose Folder
              </span>
              <span className="text-xs text-ink-muted">
                Reads MP4, .txt transcripts/notes, Fib/topic JPGs, PDFs &amp; Reference sets
              </span>
            </button>

            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-ivory-line bg-ivory p-4 text-center transition-colors hover:bg-ivory-muted"
            >
              <FileUp className="h-6 w-6 text-ink" />
              <span className="text-sm font-semibold text-ink">
                Select Individual Files
              </span>
              <span className="text-xs text-ink-muted">
                Supports combined or multi-.txt transcripts, Fib photos, PDFs &amp; subtitle checks
              </span>
            </button>
          </div>

          {/* Import Destination Selector */}
          <div className="rounded border border-ivory-line bg-ivory p-3.5 space-y-3">
            <div>
              <span className="block text-xs font-semibold text-ink">
                Import destination:
              </span>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {(
                  [
                    { id: 'lecture', label: 'Lecture 01–18' },
                    { id: 'plan-z', label: 'Plan Z References' },
                    { id: 'shared-course', label: 'Shared Course References' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleChangeTargetMode(opt.id)}
                    className={`rounded border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      targetMode === opt.id
                        ? 'border-teal bg-teal text-accent-fg'
                        : 'border-ivory-line bg-surface text-ink hover:border-teal'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {!isReferenceTarget && (
              <div>
                <label
                  htmlFor="import-target-lecture"
                  className="block text-xs font-semibold text-ink"
                >
                  Assign imported files to lecture:
                </label>
                <select
                  id="import-target-lecture"
                  value={targetLecture}
                  onChange={(e) => setTargetLecture(Number(e.target.value))}
                  className="mt-1.5 w-full rounded border border-ivory-line bg-surface px-3 py-2 text-sm text-ink focus:border-teal focus:outline-none"
                >
                  {Array.from({ length: 18 }, (_, i) => i + 1).map((num) => (
                    <option key={num} value={num}>
                      Lecture {String(num).padStart(2, '0')}
                      {classified?.detectedLectureNumber === num
                        ? ' (Detected from folder/file name)'
                        : ''}
                    </option>
                  ))}
                </select>
                {classified?.detectedLectureTitle && (
                  <p className="mt-1.5 text-xs text-ink-muted">
                    Detected title:{' '}
                    <span className="font-semibold text-ink">
                      {classified.detectedLectureTitle}
                    </span>
                  </p>
                )}
              </div>
            )}

            {isReferenceTarget && (
              <p className="text-xs text-ink-muted">
                Files will be stored in{' '}
                <strong className="text-ink">
                  {activeCollectionId === 'plan-z'
                    ? 'Plan Z References'
                    : 'Shared Course References'}
                </strong>{' '}
                separate from Lectures 01–18, with IndexedDB reload checks enabled.
              </p>
            )}
          </div>

          {/* Unsupported SRT / VTT Guidance */}
          {classified?.unsupportedSubtitleFiles &&
            classified.unsupportedSubtitleFiles.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-amber/50 bg-amber-soft/50 p-3.5 text-xs text-ink"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
                  <div className="space-y-1">
                    <p className="font-semibold text-ink">
                      Unsupported subtitle format (.srt / .vtt) rejected
                    </p>
                    <p className="text-ink-muted">
                      MS Study Desk does not parse <span className="font-mono">.srt</span> or{' '}
                      <span className="font-mono">.vtt</span> subtitle files directly. Use the matching{' '}
                      <span className="font-mono font-semibold text-ink">.txt</span> transcript file instead (for example{' '}
                      <span className="font-mono">English draft.txt</span> or{' '}
                      <span className="font-mono">Lecture 18 - Combined English transcript.txt</span>).
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px] text-ink">
                      {classified.unsupportedSubtitleFiles.map((sub) => (
                        <li key={sub.relativePath}>{sub.name}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

          {/* Explicit Transcript / Study Notes Role Selector when TXT files are present */}
          {classified &&
            !isReferenceTarget &&
            classified.candidateTextFiles &&
            classified.candidateTextFiles.length > 0 && (
              <div className="rounded-lg border border-ivory-line bg-ivory/70 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    Transcript &amp; Study Notes Assignment ({classified.candidateTextFiles.length} text file{classified.candidateTextFiles.length > 1 ? 's' : ''})
                  </span>
                  <span className="text-[11px] text-ink-muted">
                    Keep transcript and Detailed Study Notes in separate slots
                  </span>
                </div>
                <div className="mt-2.5 space-y-2">
                  {classified.candidateTextFiles.map((entry) => {
                    const key = entry.relativePath || entry.fileName;
                    return (
                      <div
                        key={key}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-ivory-line bg-surface px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-[11px] font-semibold text-ink">
                            {entry.fileName}
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            {entry.autoReason}
                          </p>
                        </div>
                        <select
                          aria-label={`Role for ${entry.fileName}`}
                          value={entry.assignedRole}
                          onChange={(e) =>
                            handleTextRoleChange(
                              key,
                              e.target.value as TextImportRoleChoice,
                            )
                          }
                          className="rounded border border-ivory-line bg-ivory px-2.5 py-1.5 text-xs font-semibold text-ink focus:border-teal focus:outline-none"
                        >
                          <option value="transcript">Primary Transcript (.txt)</option>
                          <option value="notes">Detailed Study Notes (.txt)</option>
                          <option value="skip">Skip extra text file</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          {/* Classified Summary + Per-File Import Receipt Preview */}
          {classified && (
            <div className="rounded-lg border border-teal/35 bg-teal-soft/25 p-4 text-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-teal">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Import Receipt Preview</span>
                </div>
                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {recognizedEntries.length} accepted · {skippedEntries.length} skipped · {rejectedEntries.length} rejected
                </span>
              </div>

              {!isReferenceTarget && (
                <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 rounded border border-ivory-line bg-surface p-3 text-ink sm:grid-cols-2">
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-muted">Primary Transcript:</dt>
                    <dd className="truncate font-mono font-medium">
                      {classified.translationDraftFile?.name ?? 'None selected'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-muted">Study Notes:</dt>
                    <dd className="truncate font-mono font-medium">
                      {classified.detailedNotesFile?.name ?? 'None selected'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-muted">Video (MP4/WebM):</dt>
                    <dd className="truncate font-mono font-medium">
                      {classified.videoFiles.length > 0
                        ? `${classified.videoFiles.length} file(s)`
                        : 'Optional — none'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-muted">Images (Topic / Fib):</dt>
                    <dd className="truncate font-mono font-medium">
                      {classified.topicImageFiles.length > 0
                        ? `${classified.topicImageFiles.length} image(s)`
                        : 'Optional — none'}
                    </dd>
                  </div>
                </dl>
              )}

              <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {classified.fileAudit.map((entry, idx) => (
                  <li
                    key={`${entry.relativePath}-${idx}`}
                    className="flex items-start gap-2 rounded border border-ivory-line bg-surface px-2.5 py-2"
                  >
                    {entry.disposition === 'recognized' ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                    ) : entry.disposition === 'skipped' ? (
                      <MinusCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] font-semibold text-ink">
                          {entry.fileName}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-semibold uppercase ${
                            entry.disposition === 'recognized'
                              ? 'text-teal'
                              : entry.disposition === 'skipped'
                                ? 'text-amber'
                                : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {entry.disposition} · {entry.assignedRole}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        {entry.reason}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-ivory-line px-5 py-3.5">
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded border border-ivory-line px-3.5 py-2 text-xs font-semibold text-ink-muted hover:bg-ivory-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!classified || importing}
            onClick={() => void handleApply()}
            className="rounded bg-teal px-4 py-2 text-xs font-semibold text-accent-fg hover:opacity-90 disabled:opacity-40"
          >
            {importing
              ? 'Saving to local device...'
              : activeCollectionId === 'plan-z'
                ? 'Load into Plan Z References'
                : activeCollectionId === 'shared-course'
                  ? 'Load into Shared Course References'
                  : `Load into Lecture ${String(targetLecture).padStart(2, '0')}`}
          </button>
        </div>
      </div>
    </div>
  );
}

