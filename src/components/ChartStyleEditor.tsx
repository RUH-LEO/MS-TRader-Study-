import { enabledFibKinds, FIB_KINDS } from '../utils/autoFibs';
import { useState } from 'react';
import { LIVE_TIMEFRAMES } from '../types/liveMarking';
import {
  DEFAULT_APPEARANCE,
  chartLayers,
  type ChartAppearance,
  type ChartLayer,
  type LayerAppearance,
} from './chartAppearance';

const names: Record<ChartLayer, string> = {
  parent: 'Parent structure',
  local: 'Local A–E',
  imports: 'Imported marks',
  bos: 'BOS',
  mss: 'MSS',
  choch: 'CHoCH',
  sweep: 'Sweep',
  qml: 'QML zone',
  breaker: 'Breaker zone',
  historical: 'Historical zones',
  fib: 'Auto Fib',
  fvg: 'Fair value gaps',
  doubleReturn: 'Post-MSS returns · Breaker / QML / Double',
  swingParent: 'Parent swings',
  swingLocal: 'Local swings',
  signals: 'Model entries',
  entry: 'Entry line',
  sl: 'Stop loss',
  tp1: 'TP1',
  tp2: 'TP2',
  mother: 'Mother candle',
};
type Preset = 'Clean chart' | 'Core structure' | 'Teacher marking' | 'Setup analysis' | 'Full research' | 'Parent only';
export type { Preset };

function mergeSaved<T>(defaults: T, stored: unknown): T {
  if (Array.isArray(defaults))
    return (
      Array.isArray(stored) ? stored.filter((x) => ['string', 'number'].includes(typeof x)) : defaults
    ) as T;
  if (defaults && typeof defaults === 'object') {
    const filtered = { ...defaults };
    if (stored && typeof stored === 'object')
      for (const key of Object.keys(defaults) as (keyof T)[]) {
        filtered[key] = mergeSaved(defaults[key], (stored as Partial<T>)[key]);
      }
    return filtered;
  }
  return (
    typeof defaults === typeof stored && (typeof stored !== 'number' || Number.isFinite(stored))
      ? stored
      : defaults
  ) as T;
}

export function readPanelPreference<T>(index: number, name: string, defaults: T): T {
  try {
    return mergeSaved(
      defaults,
      JSON.parse(localStorage.getItem('ms-study.chart.v1.' + index + '.' + name) || 'null'),
    );
  } catch {
    return defaults;
  }
}
export function savePanelPreference(index: number, name: string, value: unknown) {
  try {
    localStorage.setItem('ms-study.chart.v1.' + index + '.' + name, JSON.stringify(value));
  } catch {
    /* Storage is optional. */
  }
}

export function ChartStyleEditor({
  value,
  onChange,
  onPreset,
}: {
  value: ChartAppearance;
  onChange: (v: ChartAppearance) => void;
  onPreset: (v: Preset) => void;
}) {
  const [layer, setLayer] = useState<ChartLayer>('parent');
  const current = value.layers[layer];
  const patch = (s: Partial<LayerAppearance>) =>
    onChange({ ...value, layers: { ...value.layers, [layer]: { ...current, ...s } } });
  const isZone = ['qml', 'breaker', 'historical', 'mother', 'fvg', 'doubleReturn'].includes(layer);
  const fields: [keyof LayerAppearance, string][] = [
    ['color', 'Line / mark'],
    ['textColor', 'Text'],
    ['badgeColor', 'Badge fill'],
    ['upColor', 'Up / buy'],
    ['downColor', 'Down / sell'],
    ['highColor', 'High'],
    ['lowColor', 'Low'],
    ...(isZone
      ? ([
          ['fill', 'Zone fill'],
          ['topColor', 'Top edge'],
          ['bottomColor', 'Bottom edge'],
        ] as [keyof LayerAppearance, string][])
      : []),
  ];
  return (
    <section className="style-editor">
      <div className="desk-bar">
        <strong>Overlay presets</strong>
        {(['Clean chart', 'Core structure', 'Teacher marking', 'Setup analysis', 'Full research', 'Parent only'] as Preset[]).map((p) => (
          <button key={p} type="button" onClick={() => onPreset(p)}>
            {p}
          </button>
        ))}
        <span className="ml-2 font-semibold">Canvas</span>
        <button
          type="button"
          aria-pressed={value.background.toLowerCase() === '#0c131d'}
          onClick={() =>
            onChange({
              ...value,
              background: '#0c131d',
              grid: '#172233',
              candleUp: '#2dd4bf',
              candleDown: '#fb7185',
            })
          }
        >
          Midnight Navy
        </button>
        <button
          type="button"
          aria-pressed={value.background.toLowerCase() === '#faf7f2'}
          onClick={() =>
            onChange({
              ...value,
              background: '#faf7f2',
              grid: '#e5ded0',
              candleUp: '#176961',
              candleDown: '#c2414b',
            })
          }
        >
          Warm Pearl
        </button>
      </div>
      <div className="desk-bar">
        <label>
          Style layer{' '}
          <select value={layer} onChange={(e) => setLayer(e.target.value as ChartLayer)}>
            {chartLayers.map((l) => (
              <option key={l} value={l}>
                {names[l]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={current.visible}
            onChange={(e) => patch({ visible: e.target.checked })}
          />
          Visible
        </label>
        <label>
          <input
            type="checkbox"
            checked={current.front}
            onChange={(e) => patch({ front: e.target.checked })}
          />
          In front of candles
        </label>
        <button onClick={() => patch(DEFAULT_APPEARANCE.layers[layer])}>Reset layer</button>
      </div>
      <div className="style-fields">
        {fields.map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type="color"
              value={String(current[key])}
              onChange={(e) => patch({ [key]: e.target.value })}
            />
          </label>
        ))}
        <label>
          Badge colors
          <select
            value={current.badgeMode}
            onChange={(e) => patch({ badgeMode: e.target.value as LayerAppearance['badgeMode'] })}
          >
            {['fixed', 'layer', 'extreme', 'direction', 'timeframe', 'status'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {(
          [
            ['badgeOpacity', 'Badge opacity', 0, 1, 0.05],
            ['textSize', 'Text size', 0, 24, 1],
            ['width', 'Line width', 0, 5, 0.5],
            ...(isZone ? [['fillOpacity', 'Zone opacity', 0, 1, 0.05]] : []),
          ] as [keyof LayerAppearance, string, number, number, number][]
        ).map(([key, label, min, max, step]) => (
          <label key={key}>
            {label}
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={Number(current[key])}
              onChange={(e) => patch({ [key]: Number(e.target.value) })}
            />
            <output>{String(current[key])}</output>
          </label>
        ))}
        {(
          [
            ['dash', 'Line pattern'],
            ...(isZone
              ? [
                  ['topDash', 'Top edge pattern'],
                  ['bottomDash', 'Bottom edge pattern'],
                ]
              : []),
          ] as [keyof LayerAppearance, string][]
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <select value={String(current[key])} onChange={(e) => patch({ [key]: e.target.value })}>
              {['solid', 'dashed', 'dotted'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="desk-bar">
        <label><input type="checkbox" checked={value.groupPivotLabels} onChange={event => onChange({...value, groupPivotLabels:event.target.checked})}/>Group pivot labels</label>
        <label>Zone length in bars (0 = extend)<input type="number" min={0} max={360} value={value.zoneBars}
          onChange={event => onChange({...value, zoneBars:Math.max(0, Math.min(360, Number(event.target.value)))})}/></label>
      </div>
      <details>
        <summary>Layer timeframes</summary>
        <div className="desk-bar">
          {LIVE_TIMEFRAMES.map((tf) => (
            <label key={tf}>
              <input
                type="checkbox"
                checked={current.sources.includes(tf)}
                onChange={(e) =>
                  patch({
                    sources: e.target.checked
                      ? [...current.sources, tf]
                      : current.sources.filter((t) => t !== tf),
                  })
                }
              />
              {tf}
            </label>
          ))}
        </div>
      </details>
      <details>
        <summary>Candle colors, swing labels and Fibonacci</summary>
        <div className="style-fields">
          {(
            [
              ['candleUp', 'Bull candle'],
              ['candleDown', 'Bear candle'],
              ['background', 'Plot background'],
              ['grid', 'Grid'],
              ['fibShallowColor', 'Shallow Fib band'],
              ['fibDeepColor', 'Deep Fib band'],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="color"
                value={value[key]}
                onChange={(e) => onChange({ ...value, [key]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Swing labels
            <select
              value={value.swingMode}
              onChange={(e) =>
                onChange({ ...value, swingMode: e.target.value as ChartAppearance['swingMode'] })
              }
            >
              <option value="off">Off</option>
              <option value="latest">Latest pair</option>
              <option value="detailed">Detailed</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.fibBands}
              onChange={(e) => onChange({ ...value, fibBands: e.target.checked })}
            />
            Fib bands
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.fibShallowBand}
              onChange={(e) => onChange({ ...value, fibShallowBand: e.target.checked })}
            />
            Shallow band
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.fibDeepBand}
              onChange={(e) => onChange({ ...value, fibDeepBand: e.target.checked })}
            />
            Deep band
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.fibExtend}
              onChange={(e) => onChange({ ...value, fibExtend: e.target.checked })}
            />
            Extend Fib right
          </label>
        </div>
        <div className="desk-bar">
          {FIB_KINDS.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={enabledFibKinds(value.fibKinds).includes(k)}
                onChange={(e) => {
                  const kinds = enabledFibKinds(value.fibKinds);
                  onChange({
                    ...value,
                    fibKinds: e.target.checked ? [...kinds, k] : kinds.filter((a) => a !== k),
                  });
                }}
              />
              {k === 'FIB-P3' ? 'Possible P3' : k === 'FIB-02' ? 'Deep post-MSS' : k === 'FIB-03' ? 'Shallow continuation' : 'Three-anchor extension'}
            </label>
          ))}
        </div>
        <div className="desk-bar">
          <strong>Fib levels</strong>
          {[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.414, 1.618, 2].map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={value.fibRatios.includes(n)}
                onChange={(e) =>
                  onChange({
                    ...value,
                    fibRatios: e.target.checked
                      ? [...value.fibRatios, n].sort((a, b) => a - b)
                      : value.fibRatios.filter((r) => r !== n),
                  })
                }
              />
              {n}
            </label>
          ))}
        </div>
      </details>
    </section>
  );
}
