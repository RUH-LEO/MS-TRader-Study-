import type { PointerEvent } from 'react';
import { manualFibLevels, measuredRR, projectDrawingPoint, type DrawingAxes, type ManualDrawing } from '../utils/chartDrawings';

const price = (value: number) => value.toLocaleString(undefined, { maximumSignificantDigits: 8 });
function elapsed(ms: number) {
  const minutes = Math.round(Math.abs(ms) / 60000);
  if (minutes < 60) return minutes + 'm';
  return Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm';
}

export function ManualDrawingShape({ drawing, axes, plotWidth, selected, editing, pending, onGrab }: {
  drawing: ManualDrawing; axes: DrawingAxes; plotWidth: number;
  selected?: boolean; editing?: boolean; pending?: boolean;
  onGrab?: (event: PointerEvent<SVGElement>, index: number | null) => void;
}) {
  const { tool, points, color, width, dashed } = drawing;
  const xy = points.map(p => projectDrawingPoint(p, axes));
  const [a, b, c] = xy;
  if (!a) return null;
  const text = (x: number, y: number, content: string, tint = color) => (
    <text x={x} y={y} fontFamily="monospace" fontSize="11" stroke="#10161d" strokeWidth="3"
      paintOrder="stroke" fill={tint} strokeDasharray="none" strokeLinejoin="round">{content}</text>);
  const line = (x1: number, y1: number, x2: number, y2: number, tint = color) =>
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={tint} />;
  let shape;
  const left = Math.min(a.x, b?.x ?? a.x);
  const right = Math.max(a.x, b?.x ?? a.x);
  switch (tool) {
    case 'level':
    case 'ray':
      if (tool === 'level' || a.x <= plotWidth) shape = <>{line(tool === 'ray' ? a.x : 0, a.y, plotWidth, a.y)}
        {text(tool === 'ray' ? Math.max(4, a.x + 4) : 5, a.y - 4, 'Manual ' + price(points[0].price))}</>;
      break;
    case 'vertical':
      shape = line(a.x, 0, a.x, axes.plotHeight); break;
    case 'note':
      shape = text(a.x, a.y, drawing.text || 'Manual note'); break;
    case 'trend':
      if (b) shape = line(a.x, a.y, b.x, b.y); break;
    case 'rectangle':
      if (b) shape = <rect x={left} y={Math.min(a.y, b.y)} width={right - left} height={Math.abs(a.y - b.y)} fill={color} fillOpacity=".14" />;
      break;
    case 'measure':
      if (b) {
        const change = points[1].price - points[0].price;
        const percent = points[0].price ? ' (' + (100 * change / points[0].price).toFixed(2) + '%)' : '';
        shape = <>{line(a.x, a.y, b.x, b.y)}
          {text(left + 3, Math.min(a.y, b.y) - 6, 'Manual Δ ' + price(change) + percent + ' · ' + elapsed(points[1].time - points[0].time))}</>;
      }
      break;
    case 'long':
    case 'short':
      if (b) {
        const end = Math.max(a.x + 25, b.x, c?.x ?? a.x);
        const start = Math.min(a.x, b.x, c?.x ?? a.x);
        const ratio = measuredRR(tool, points);
        shape = <>
          <rect x={start} y={Math.min(a.y, b.y)} width={end - start} height={Math.abs(b.y - a.y)} fill="#fb7185" fillOpacity=".14" stroke="none" />
          {c && <rect x={start} y={Math.min(a.y, c.y)} width={end - start} height={Math.abs(c.y - a.y)} fill="#34d399" fillOpacity=".14" stroke="none" />}
          {line(start, a.y, end, a.y)}{line(start, b.y, end, b.y, '#fb7185')}{c && line(start, c.y, end, c.y, '#34d399')}
          {text(start, a.y - 4, 'Manual ' + tool + (ratio !== null ? ' · ' + ratio.toFixed(2) + 'R' : c ? ' · Check stop/target' : ''))}
        </>;
      }
      break;
    case 'retracement':
    case 'extension':
      if (b) {
        const start = tool === 'extension' && c ? c.x : left;
        const end = plotWidth;
        const levels = manualFibLevels(tool, points);
        shape = <>{line(a.x, a.y, b.x, b.y)}{c && line(b.x, b.y, c.x, c.y)}
          {start <= end && levels.map(level => {
            const y = projectDrawingPoint({ ...points[0], price: level.price }, axes).y;
            return <g key={level.ratio}>{line(start, y, end, y)}{text(Math.max(4, start + 4), y - 3, 'Manual ' + level.ratio + ' · ' + price(level.price))}</g>;
          })}</>;
      }
      break;
  }
  const handle = (event: PointerEvent<SVGElement>, index: number | null) => {
    if (!editing) return;
    event.stopPropagation();
    onGrab?.(event, index);
  };
  return <g stroke={color} strokeWidth={width} strokeDasharray={pending || dashed ? '5 3' : undefined}
    fill="none" opacity={pending ? .72 : 1} style={{ pointerEvents: editing ? 'visiblePainted' : 'none', cursor: editing ? 'pointer' : undefined }}
    onPointerDown={event => handle(event, null)}>
    <title>{'Manual ' + tool + ' · ' + drawing.timeframe}</title>
    {shape}
    {(selected || pending || editing) && xy.map((p, index) =>
      <circle key={index} cx={p.x} cy={p.y} r={selected ? 5 : 3.5} fill={color} stroke="#132029" strokeWidth={1} strokeDasharray="none"
        onPointerDown={event => handle(event, index)} />)}
  </g>;
}
