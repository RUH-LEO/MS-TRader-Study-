import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { LiveTimeframe } from '../types/liveMarking';
import { DRAWING_TOOLS, parseDrawings, readDrawingPoint, reverseChanges, serializeDrawings, visibleDrawings,
  type DrawingAnchor, type DrawingAxes, type DrawingChange, type DrawingTool, type ManualDrawing } from '../utils/chartDrawings';
import { loadDrawings, saveDrawingChanges, watchDrawings } from '../utils/chartDrawingStore';
import { ManualDrawingShape } from './ManualDrawingShape';

type Mode = DrawingTool | 'cursor' | 'edit' | 'eraser';
interface Props extends DrawingAxes { symbol: string; timeframe: LiveTimeframe; plotWidth: number; toolsRequest?: number; replayTime?: number }
const button = 'rounded border border-ivory-line bg-surface/95 px-2 py-1 text-ink hover:border-teal disabled:opacity-40';
const current = 'rounded border border-teal bg-teal px-2 py-1 font-semibold text-accent-fg';
const hints: Partial<Record<Mode, readonly string[]>> = {
  extension: ['Wave A start', 'Wave A end', 'Wave B return'], retracement: ['Impulse origin', 'Impulse extreme'],
  long: ['Entry', 'Stop below entry', 'Target above entry'], short: ['Entry', 'Stop above entry', 'Target below entry'],
};
const explain = (error: unknown) => error instanceof Error ? error.message : 'Drawing storage is unavailable.';
const makeId = () => globalThis.crypto?.randomUUID?.() ?? 'draw-' + Date.now().toString(36) + Math.random().toString(36).slice(2);

export async function drawManualSvgOnCanvas(svg: SVGSVGElement, ctx: CanvasRenderingContext2D,
  x: number, y: number, width: number, height: number) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.removeAttribute('style');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    ctx.drawImage(image, x, y, width, height);
  } finally { URL.revokeObjectURL(url); }
}

export function ChartDrawings(props: Props) {
  const { symbol, timeframe, candles, plotWidth, plotHeight, toolsRequest, replayTime } = props;
  const [records, setRecords] = useState<ManualDrawing[]>([]);
  const [ready, setReady] = useState(false);
  const [panel, setPanel] = useState(false);
  const [mode, setMode] = useState<Mode>('cursor');
  const [snap, setSnap] = useState(true);
  const [across, setAcross] = useState(false);
  const [color, setColor] = useState('#67e8f9');
  const [width, setWidth] = useState(2);
  const [dashed, setDashed] = useState(false);
  const [note, setNote] = useState('');
  const [selection, setSelection] = useState<string | null>(null);
  const [anchors, setAnchors] = useState<DrawingAnchor[]>([]);
  const [preview, setPreview] = useState<DrawingAnchor | null>(null);
  const [drag, setDrag] = useState<{ original: ManualDrawing; edited: ManualDrawing; index: number | null; origin: DrawingAnchor } | null>(null);
  const [status, setStatus] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [undo, setUndo] = useState<DrawingChange[][]>([]);
  const [redo, setRedo] = useState<DrawingChange[][]>([]);
  const busy = useRef(false);
  const generation = useRef(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previousRequest = useRef(toolsRequest);
  const selected = records.find(d => d.id === selection);
  const drawings = visibleDrawings(records, symbol, timeframe, across, replayTime);
  const isDrawing = mode !== 'cursor' && mode !== 'edit' && mode !== 'eraser';
  const isEditing = mode === 'edit' || mode === 'eraser';
  const resetDraft = () => { setAnchors([]); setPreview(null); setDrag(null); };
  const choose = (next: Mode) => {
    setMode(next); resetDraft(); setSelection(null); setConfirmClear(false); setStatus('');
    if (next !== 'note') {
      setPanel(false);
      if (next !== 'cursor') svgRef.current?.focus({ preventScroll: true });
    }
  };
  const stop = () => { choose('cursor'); setPanel(false); };
  useEffect(() => {
    if (toolsRequest !== previousRequest.current) {
      previousRequest.current = toolsRequest;
      setPanel(true);
    }
  }, [toolsRequest]);
  useEffect(() => {
    const revision = ++generation.current;
    let read = 0;
    setReady(false); setRecords([]); setUndo([]); setRedo([]); setMode('cursor'); setSelection(null);
    setAnchors([]); setPreview(null); setDrag(null); setStatus(''); setPanel(false); setConfirmClear(false);
    try { setAcross(localStorage.getItem('ms-study-draw-across:' + symbol) === '1'); } catch { setAcross(false); }
    const refresh = async () => {
      const version = ++read;
      try {
        const loaded = await loadDrawings(symbol);
        if (generation.current === revision && read === version) { setRecords(loaded); setReady(true); }
      } catch (error) {
        if (generation.current === revision) setStatus('Cannot open drawing storage. ' + explain(error));
      }
    };
    void refresh();
    const unwatch = watchDrawings(symbol, refresh);
    return () => { ++generation.current; unwatch(); };
  }, [symbol, timeframe]);

  const changeRecords = useCallback(async (changes: DrawingChange[], action: 'edit' | 'undo' | 'redo' = 'edit') => {
    if (!ready || busy.current || !changes.length) return;
    busy.current = true;
    const revision = generation.current;
    try {
      await saveDrawingChanges(symbol, changes);
      if (revision !== generation.current) return;
      if (action === 'undo') {
        setUndo(last => last.slice(0, -1)); setRedo(last => [...last, reverseChanges(changes)]);
      } else {
        setUndo(last => [...last.slice(-49), changes]);
        setRedo(last => action === 'redo' ? last.slice(0, -1) : []);
      }
      setStatus('');
    } catch (error) {
      if (revision !== generation.current) return;
      setStatus(explain(error));
      try { const latest = await loadDrawings(symbol); if (revision === generation.current) setRecords(latest); } catch { /* The error is already visible. */ }
    } finally { busy.current = false; }
  }, [symbol, ready]);
  const undoOne = () => { if (undo.length) void changeRecords(reverseChanges(undo[undo.length - 1]), 'undo'); };
  const redoOne = () => { if (redo.length) void changeRecords(redo[redo.length - 1], 'redo'); };
  const applySelection = (patch: Partial<ManualDrawing>) => {
    if (selected && (!selected.locked || 'locked' in patch))
      void changeRecords([{ before: selected, after: { ...selected, ...patch } }]);
  };
  const pointAt = (event: PointerEvent<SVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return readDrawingPoint((event.clientX - rect.left) * plotWidth / rect.width,
      (event.clientY - rect.top) * plotHeight / rect.height, props, snap);
  };
  function makeDrawing(tool: DrawingTool, points: DrawingAnchor[], id: string): ManualDrawing {
    return { id, symbol, timeframe, tool, points, text: tool === 'note' ? note.trim() : '', color, width, dashed, locked: false };
  }
  function addAnchor(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || !event.isPrimary || !ready || !isDrawing || busy.current) return;
    event.stopPropagation();
    const point = pointAt(event);
    if (!point) return;
    if (mode === 'note' && !note.trim()) { setStatus('Enter note text, then tap its position.'); setPanel(true); return; }
    const points = [...anchors, point];
    if (points.length < DRAWING_TOOLS[mode][1]) { setAnchors(points); setPreview(null); return; }
    const drawing = makeDrawing(mode, points, makeId());
    void changeRecords([{ before: null, after: drawing }]);
    choose('cursor');
  }
  function grab(event: PointerEvent<SVGElement>, drawing: ManualDrawing, index: number | null) {
    if (!event.isPrimary || event.button !== 0 || busy.current) return;
    setSelection(drawing.id);
    if (mode === 'eraser') {
      if (drawing.locked) setStatus('Unlock this drawing in Edit to erase it.');
      else void changeRecords([{ before: drawing, after: null }]);
      return;
    }
    const origin = pointAt(event);
    setPanel(true); setNote(drawing.text); setStatus('');
    if (drawing.locked || !origin) return;
    svgRef.current?.setPointerCapture(event.pointerId);
    setDrag({ original: drawing, edited: drawing, index, origin });
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    const point = pointAt(event);
    if (!point) return;
    if (drag) {
      const points = drag.original.points.map((p, index) => {
        if (drag.index !== null) return index === drag.index ? point : p;
        return { time: p.time + point.time - drag.origin.time, price: p.price + point.price - drag.origin.price };
      });
      setDrag({ ...drag, edited: { ...drag.original, points } });
    } else if (isDrawing && anchors.length) setPreview(point);
  }
  function endDrag(event: PointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const { original, edited } = drag;
    if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId);
    if (original.points.some((p, i) => p.time !== edited.points[i].time || p.price !== edited.points[i].price))
      void changeRecords([{ before: original, after: edited }]);
    setDrag(null);
  }
  function exportFile() {
    const url = URL.createObjectURL(new Blob([serializeDrawings(drawings, symbol)], { type: 'application/json' }));
    try {
      const link = document.createElement('a'); link.href = url;
      link.download = symbol.replace(/[^\w.-]/g, '_') + '-' + (across ? 'all' : timeframe) + '-drawings.json'; link.click();
    } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  async function importFile(file?: File) {
    if (!file) return;
    const revision = generation.current;
    try {
      if (file.size > 4_000_000) throw Error('Drawing file exceeds 4 MB.');
      const imported = parseDrawings(await file.text(), symbol);
      if (revision !== generation.current) return;
      const existing = new Set(records.map(d => d.id));
      const additions = imported.filter(d => !existing.has(d.id));
      if (!additions.length) { setStatus('These drawings are already stored or the file is empty.'); return; }
      await changeRecords(additions.map(after => ({ before: null, after })));
    } catch (error) { if (revision === generation.current) setStatus(explain(error)); }
  }
  const draft = isDrawing && anchors.length ? makeDrawing(mode, preview ? [...anchors, preview] : anchors, 'draft') : null;
  const instruction = isDrawing ? (hints[mode]?.[anchors.length] ?? ('Place point ' + (anchors.length + 1) + ' of ' + DRAWING_TOOLS[mode][1])) :
    mode === 'eraser' ? 'Tap a drawing to erase' : mode === 'edit' ? 'Select a drawing or drag an anchor' : '';
  return <>
    <svg ref={svgRef} tabIndex={-1} data-study-drawings="" data-drawing-active={mode !== 'cursor' || panel ? 'true' : undefined}
      data-chart-input={mode !== 'cursor' ? '' : undefined}
      width={plotWidth} height={plotHeight} viewBox={'0 0 ' + plotWidth + ' ' + plotHeight}
      style={{ position: 'absolute', top: 0, left: 0, overflow: 'hidden', pointerEvents: mode === 'cursor' ? 'none' : 'auto',
        touchAction: mode === 'cursor' ? 'auto' : 'none', cursor: isDrawing ? 'crosshair' : undefined }}
      onPointerDown={addAnchor} onPointerMove={move} onPointerUp={endDrag} onPointerCancel={() => setDrag(null)}
      onKeyDown={e => { if (e.key === 'Escape' && mode !== 'cursor') { e.stopPropagation(); stop(); } }}
      onDoubleClick={e => { if (mode !== 'cursor') e.stopPropagation(); }}>
      {drawings.map(d => <ManualDrawingShape key={d.id} drawing={drag?.original.id === d.id ? drag.edited : d} axes={props}
        plotWidth={plotWidth} selected={mode === 'edit' && d.id === selection} editing={isEditing}
        onGrab={(e, index) => grab(e, d, index)} />)}
      {draft && <ManualDrawingShape drawing={draft} axes={props} plotWidth={plotWidth} pending />}
    </svg>
    <div data-chart-input="" className="absolute left-2 top-2 z-20 max-w-[calc(100%-1rem)] text-[11px] text-ink"
      onDoubleClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); stop(); } }}>
      <div className="flex items-center gap-1">
        <button type="button" className={panel || mode !== 'cursor' ? current : button} data-study-drawing-toggle="" aria-expanded={panel}
          aria-label="Drawing tools" onClick={() => setPanel(!panel)}>Draw</button>
        {mode !== 'cursor' && <><span className="rounded border border-ivory-line bg-surface/95 px-2 py-1 text-ink">{instruction}</span>
          <button type="button" className={button} onClick={stop}>Done</button></>}
      </div>
      {panel && <section aria-label="Manual drawing settings" className="mt-1 grid max-h-[min(60vh,320px)] w-64 max-w-full gap-2 overflow-auto rounded border border-ivory-line bg-surface p-2 text-ink shadow-lg">
        <div className="grid grid-cols-2 gap-1">
          {Object.entries(DRAWING_TOOLS).map(([key, data]) => <button key={key} type="button" disabled={!ready || !candles.length}
            className={mode === key ? current : button} onClick={() => choose(key as DrawingTool)}>{data[0]}</button>)}
          <button type="button" className={button} onClick={stop}>Cursor</button>
        </div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={mode === 'edit' ? current : button} onClick={() => choose('edit')}>Edit / move</button>
          <button type="button" className={mode === 'eraser' ? current : button} onClick={() => choose('eraser')}>Eraser</button>
          <button type="button" className={button} disabled={!undo.length} onClick={undoOne}>Undo</button>
          <button type="button" className={button} disabled={!redo.length} onClick={redoOne}>Redo</button>
        </div>
        <label><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)} /> Snap to nearest OHLC</label>
        <label><input type="checkbox" checked={across} onChange={e => {
          setAcross(e.target.checked); setSelection(null); setConfirmClear(false);
          try { localStorage.setItem('ms-study-draw-across:' + symbol, e.target.checked ? '1' : '0'); } catch { /* Available in this view. */ }
        }} /> Show my drawings on all timeframes</label>
        <div className="flex flex-wrap items-center gap-2">
          <label>Color <input type="color" value={selected?.color ?? color} disabled={selected?.locked}
            onChange={e => { setColor(e.target.value); applySelection({ color: e.target.value }); }} /></label>
          <label>Width <select className="rounded border border-ivory-line bg-ivory px-1 text-ink" value={selected?.width ?? width} disabled={selected?.locked}
            onChange={e => { const value = Number(e.target.value); setWidth(value); applySelection({ width: value }); }}>
            {[1,2,3,4,5].map(w => <option key={w}>{w}</option>)}</select></label>
          <label><input type="checkbox" checked={selected?.dashed ?? dashed} disabled={selected?.locked}
            onChange={e => { setDashed(e.target.checked); applySelection({ dashed: e.target.checked }); }} /> Dashed</label>
        </div>
        {(mode === 'note' || selected?.tool === 'note') && <label>Note
          <input type="text" maxLength={300} value={note} disabled={selected?.locked} onChange={e => setNote(e.target.value)}
            className="w-full rounded border border-ivory-line bg-ivory p-1 text-ink" placeholder="Enter text" />
          <button type="button" disabled={!note.trim() || selected?.locked} className={button} onClick={() => {
            if (selected?.tool === 'note') applySelection({ text: note.trim() }); setPanel(false);
          }}>{selected?.tool === 'note' ? 'Save note' : 'Place note on chart'}</button>
        </label>}
        {selected && <div className="flex items-center gap-2"><span>{DRAWING_TOOLS[selected.tool][0]} · {selected.timeframe}</span>
          <button className={button} type="button" onClick={() => applySelection({ locked: !selected.locked })}>{selected.locked ? 'Unlock' : 'Lock'}</button></div>}
        <div className="flex flex-wrap gap-1">
          <button type="button" className={button} onClick={exportFile} disabled={!ready}>Export JSON</button>
          <button type="button" className={button} onClick={() => fileRef.current?.click()} disabled={!ready}>Import JSON</button>
          <input type="file" ref={fileRef} hidden accept=".json,application/json" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className={button} disabled={drawings.every(d => d.locked)} onClick={() => {
            if (!confirmClear) { setConfirmClear(true); return; }
            void changeRecords(drawings.filter(d => !d.locked).map(before => ({ before, after: null })));
            setConfirmClear(false); setSelection(null);
          }}>{confirmClear ? 'Confirm clear visible unlocked' : 'Clear all…'}</button>
        </div>
      </section>}
      {status && <p role="status" className="mt-1 max-w-64 rounded border border-amber/35 bg-amber-soft px-2 py-1 text-amber">{status}</p>}
    </div>
  </>;
}
