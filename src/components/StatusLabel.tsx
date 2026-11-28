import { AlertCircle, CheckCircle2, Clock, FileCheck, Sparkles } from 'lucide-react';
import type { EvidenceStatus } from '../types/study';
import { evidenceStatusLabel } from '../utils/studyLogic';

export type StatusBadgeKind =
  | EvidenceStatus
  | 'approved'
  | 'in-review'
  | 'pending'
  | 'imported'
  | 'resolved'
  | 'draft'
  | 'translated-paraphrase'
  | 'verified-quote';

interface StatusLabelProps {
  status: StatusBadgeKind;
  customText?: string;
}

export function StatusLabel({ status, customText }: StatusLabelProps) {
  if (
    status === 'teacher-stated' ||
    status === 'approved' ||
    status === 'imported' ||
    status === 'resolved' ||
    status === 'verified-quote'
  ) {
    const label =
      customText ??
      (status === 'approved'
        ? 'Approved for codebook'
        : status === 'imported'
          ? 'Imported'
          : status === 'resolved'
            ? 'Resolved'
            : status === 'verified-quote'
              ? 'Verified quotation'
              : evidenceStatusLabel('teacher-stated'));
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-teal">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (
    status === 'unresolved' ||
    status === 'draft' ||
    status === 'in-review' ||
    status === 'translated-paraphrase'
  ) {
    const label =
      customText ??
      (status === 'draft'
        ? 'Draft'
        : status === 'in-review'
          ? 'In review'
          : status === 'translated-paraphrase'
            ? 'Translated paraphrase'
            : evidenceStatusLabel('unresolved'));
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-amber">
        {status === 'in-review' ? (
          <FileCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{label}</span>
      </span>
    );
  }

  if (status === 'our-interpretation') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal" aria-hidden="true" />
        <span>{customText ?? evidenceStatusLabel('our-interpretation')}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{customText ?? 'Pending'}</span>
    </span>
  );
}
