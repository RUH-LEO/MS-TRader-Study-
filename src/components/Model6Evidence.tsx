import type { Model6HtfContext } from '../utils/signalsAndOverlays';
import { describeBlock } from '../utils/model6Evidence';

export function Model6Evidence({context}:{context:Model6HtfContext}) {
  const evidence=context.blocks;
  if (!evidence) return null;
  return <details data-testid="ms-model6-evidence" className="text-ink-muted break-words">
    <summary className="cursor-pointer">Model 6 · Daily and weekly blocks · {evidence.watches.length} examples · context only</summary>
    <div className="mt-1 space-y-1 border-l-2 border-ivory-line pl-2">
      <p>Latest example per state and timeframe. Candidate bounds use the opposite candle immediately before the gap displacement. A gap touch alone cannot confirm a block return.</p>
      {evidence.watches.map(w=><p key={w.id} data-source-record={w.id}
        title={'Source candle '+new Date(w.source).toISOString()+' · '+w.id}>{describeBlock(w)}</p>)}
      {evidence.notes.map(note=><p key={note}>{note}</p>)}
      <p>Check for a later H1 shift in the block direction. Review four H1 closes beyond the block without a change of character. The course leaves consecutiveness open. No entry, stop or R is generated.</p>
    </div>
  </details>;
}
