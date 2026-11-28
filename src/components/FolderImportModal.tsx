import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileUp, FolderInput, HardDrive, X } from 'lucide-react';
import type { ClassifiedFolderImport } from '../types/study';
import { classifyImportedFiles, parseStudyIndexJson } from '../utils/studyLogic';

interface FolderImportModalProps {
  open: boolean;
  onClose: () => void;
  defaultLectureNumber: number;
  onConfirmImport: (
    targetLectureNumber: number,
    classified: ClassifiedFolderImport,
  ) => Promise<void>;
}

export function FolderImportModal({
  open,
  onClose,
  defaultLectureNumber,
  onConfirmImport,
}: FolderImportModalProps) {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [classified, setClassified] = useState<ClassifiedFolderImport | null>(
    null,
  );
  const [targetLecture, setTargetLecture] = useState<number>(defaultLectureNumber);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (open && !classified) {
      setTargetLecture(defaultLectureNumber);
    }
  }, [open, defaultLectureNumber, classified]);

  if (!open) return null;

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    let result = classifyImportedFiles(files);
    if (result.studyIndexFile) {
      try {
        const indexDoc = parseStudyIndexJson(await result.studyIndexFile.text());
        if (indexDoc) {
          result = {
            ...result,
            detectedLectureNumber:
              result.detectedLectureNumber ?? indexDoc.lectureNumber ?? null,
            detectedLectureTitle:
              indexDoc.title ?? result.detectedLectureTitle,
          };
        }
      } catch {
        // Ignore malformed index.json preview detection
      }
    }
    setClassified(result);
    if (result.detectedLectureNumber) {
      setTargetLecture(result.detectedLectureNumber);
    }
  };

  const handleApply = async () => {
    if (!classified) return;
    setImporting(true);
    try {
      await onConfirmImport(targetLecture, classified);
      setClassified(null);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal-deep/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import Lecture Folder"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-ivory-line bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-ivory-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-teal">
              <HardDrive className="h-4 w-4" />
              <span>Local Device Only · Saved Offline in Browser</span>
            </div>
            <h2 className="mt-1 font-display text-xl font-semibold text-ink">
              Import Lecture Folder or Files
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-ivory-line p-1.5 text-ink-muted hover:bg-ivory-muted hover:text-ink"
            aria-label="Close import modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <p className="text-sm leading-relaxed text-ink-muted">
            Select a lecture folder (including nested <span className="font-mono text-xs text-ink">Topic pictures/</span> JPGs) or individual files. An MP4 plus study notes or translation draft is enough to open a lecture immediately — topic JPGs and PDFs are optional.
          </p>

          {/* Hidden native inputs */}
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            data-testid="import-folder-input"
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />
          <input
            ref={filesInputRef}
            type="file"
            multiple
            accept=".mp4,.webm,.mov,.m4v,.pdf,.jpg,.jpeg,.png,.webp,.txt,.md,.json"
            data-testid="import-files-input"
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-teal bg-teal-soft/35 p-5 text-center transition-colors hover:bg-teal-soft/60"
            >
              <FolderInput className="h-6 w-6 text-teal" />
              <span className="text-sm font-semibold text-ink">
                Choose Lecture Folder
              </span>
              <span className="text-xs text-ink-muted">
                Reads MP4, notes, draft &amp; nested Topic pictures JPGs
              </span>
            </button>

            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-ivory-line bg-ivory p-5 text-center transition-colors hover:bg-ivory-muted"
            >
              <FileUp className="h-6 w-6 text-ink" />
              <span className="text-sm font-semibold text-ink">
                Select Individual Files
              </span>
              <span className="text-xs text-ink-muted">
                Works with MP4 + TXT only (no JPGs required)
              </span>
            </button>
          </div>

          {/* Target Lecture selector */}
          <div className="rounded border border-ivory-line bg-ivory p-3.5">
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
              className="mt-1.5 w-full rounded border border-ivory-line bg-white px-3 py-2 text-sm text-ink focus:border-teal focus:outline-none"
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

          {/* Classified Preview */}
          {classified && (
            <div className="rounded-lg border border-teal/35 bg-teal-soft/30 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-teal">
                <CheckCircle2 className="h-4 w-4" />
                <span>File Recognition Summary</span>
              </div>
              <dl className="mt-3 space-y-1.5 text-ink">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Video (MP4/WebM):</dt>
                  <dd className="text-right font-mono font-medium">
                    {classified.videoFiles.length > 1
                      ? `${classified.videoFiles.length} recordings (${classified.videoFiles.map((v) => v.name).join(', ')})`
                      : (classified.videoFile?.name ?? 'Missing')}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Detailed English notes:</dt>
                  <dd className="font-mono font-medium">
                    {classified.detailedNotesFile?.name ?? 'Missing'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Translation working draft:</dt>
                  <dd className="font-mono font-medium">
                    {classified.translationDraftFile?.name ?? 'Missing'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">
                    Topic JPG/PNG images (optional):
                  </dt>
                  <dd className="font-mono font-medium">
                    {classified.topicImageFiles.length > 0
                      ? `${classified.topicImageFiles.length} image(s)`
                      : 'Optional — none selected'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Study index (index.json):</dt>
                  <dd className="font-mono font-medium">
                    {classified.studyIndexFile?.name ?? 'Optional — none selected'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Illustrated PDF (optional):</dt>
                  <dd className="font-mono font-medium">
                    {classified.pdfFile?.name ?? 'Optional — none selected'}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-ivory-line px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-ivory-line px-3.5 py-2 text-xs font-semibold text-ink-muted hover:bg-ivory-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!classified || importing}
            onClick={handleApply}
            className="rounded bg-teal px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e8379] disabled:opacity-40"
          >
            {importing
              ? 'Saving to local device...'
              : `Load into Lecture ${String(targetLecture).padStart(2, '0')}`}
          </button>
        </div>
      </div>
    </div>
  );
}
