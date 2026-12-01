import { useEffect, useState } from 'react';
import { Maximize2, Minimize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { CandleDiagramSpec, SideBySideComparisonSpec } from '../types/study';
import { CandlestickDiagram } from './CandlestickDiagram';
import { SideBySideComparison } from './SideBySideComparison';

interface ChartLightboxProps {
  open: boolean;
  onClose: () => void;
  title: string;
  timestamp: string;
  mode: 'diagram' | 'pdf';
  diagram?: CandleDiagramSpec;
  comparisonExamples?: SideBySideComparisonSpec;
  hasOriginalFrame?: boolean;
  originalFrameLabel?: string;
  personalNote?: string;
  customImageUrl?: string;
  customImageName?: string;
  pdfUrl?: string;
  quizMasked?: boolean;
  markingMode?: boolean;
  markingRevealed?: boolean;
  isDemoFixture?: boolean;
}

export function ChartLightbox({
  open,
  onClose,
  title,
  timestamp,
  mode,
  diagram,
  comparisonExamples,
  hasOriginalFrame = false,
  originalFrameLabel,
  personalNote,
  customImageUrl,
  customImageName,
  pdfUrl,
  quizMasked = false,
  markingMode = false,
  markingRevealed = false,
  isDemoFixture = false,
}: ChartLightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [pdfUnavailable, setPdfUnavailable] = useState(false);
  const hideSpoilers = quizMasked || (markingMode && !markingRevealed);

  useEffect(() => {
    if (!open || mode !== 'pdf' || !pdfUrl || pdfUrl.startsWith('blob:')) {
      setPdfUnavailable(false);
      return;
    }
    let cancelled = false;
    fetch(pdfUrl, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        const ct = res.headers.get('content-type')?.toLowerCase() ?? '';
        setPdfUnavailable(!res.ok || ct.includes('text/html'));
      })
      .catch(() => {
        if (!cancelled) setPdfUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, pdfUrl]);

  useEffect(() => {
    if (!open) return;
    setZoom(1);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-charcoal-deep/95 text-[#f4efe6]"
      role="dialog"
      aria-modal="true"
      aria-label={`Full-screen viewer: ${title}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 px-5 py-3">
        <div className="flex items-center gap-3">
          <Maximize2 className="h-4 w-4 text-[#57c2b3]" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-white">{title}</h2>
            <p className="font-mono text-xs text-[#9aa3ad] tabular-nums">
              Recording {timestamp} · Original Aspect Ratio
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {mode === 'diagram' && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                className="inline-flex items-center gap-1 rounded border border-white/20 px-2.5 py-1.5 text-xs font-medium text-[#e8eaed] hover:bg-white/10"
              >
                <ZoomOut className="h-3.5 w-3.5" />
                <span>Zoom out</span>
              </button>
              <span className="min-w-[48px] text-center font-mono text-xs tabular-nums text-[#cbd2d9]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                className="inline-flex items-center gap-1 rounded border border-white/20 px-2.5 py-1.5 text-xs font-medium text-[#e8eaed] hover:bg-white/10"
              >
                <ZoomIn className="h-3.5 w-3.5" />
                <span>Zoom in</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>Close</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {mode === 'pdf' && pdfUrl ? (
          pdfUnavailable ? (
            <div className="mx-auto flex h-[60vh] max-w-2xl flex-col items-center justify-center rounded border border-white/15 bg-charcoal px-6 text-center">
              <p className="text-sm font-semibold text-white">
                Local PDF guide is not attached in this browser
              </p>
              <p className="mt-1.5 text-xs text-[#9aa3ad]">
                Use “Import lecture folder” in the top bar to attach your local PDF guide. Files stay on your device.
              </p>
            </div>
          ) : (
            <div className="mx-auto flex h-full max-w-6xl flex-col gap-3">
              <iframe
                src={pdfUrl}
                title={title}
                className="h-[80vh] w-full rounded border border-white/15 bg-white"
              />
            </div>
          )
        ) : comparisonExamples && !hideSpoilers && !markingMode ? (
          <div className="mx-auto max-w-6xl overflow-hidden rounded border border-white/15">
            <SideBySideComparison
              comparison={comparisonExamples}
              hasOriginalFrame={hasOriginalFrame}
              originalFrameLabel={originalFrameLabel}
              originalImageUrl={customImageUrl}
              originalImageName={customImageName}
              personalNote={personalNote}
              zoomScale={zoom}
            />
          </div>
        ) : customImageUrl && !hideSpoilers ? (
          <div className="flex min-h-full items-center justify-center">
            <img
              src={customImageUrl}
              alt={customImageName ?? title}
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
              }}
              className="max-h-[82vh] w-auto max-w-full object-contain transition-transform duration-150"
            />
          </div>
        ) : diagram ? (
          <div className="mx-auto max-w-6xl overflow-hidden rounded border border-white/15">
            <CandlestickDiagram
              diagram={diagram}
              quizMasked={quizMasked}
              markingMode={markingMode}
              markingRevealed={markingRevealed}
              isDemoFixture={isDemoFixture}
              zoomScale={zoom}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
