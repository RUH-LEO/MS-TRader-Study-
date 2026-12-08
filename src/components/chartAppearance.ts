import type { LiveTimeframe } from '../types/liveMarking';
import { LIVE_TIMEFRAMES } from '../types/liveMarking';

export const chartLayers = [
  'parent',
  'local',
  'imports',
  'bos',
  'mss',
  'choch',
  'sweep',
  'qml',
  'breaker',
  'historical',
  'fib',
  'swingParent',
  'swingLocal',
  'signals',
  'entry',
  'sl',
  'tp1',
  'tp2',
  'mother',
  'fvg',
  'doubleReturn',
] as const;
export type ChartLayer = (typeof chartLayers)[number];
export type LinePattern = 'solid' | 'dashed' | 'dotted';
export interface LayerAppearance {
  visible: boolean;
  color: string;
  textColor: string;
  textSize: number;
  badgeColor: string;
  badgeOpacity: number;
  badgeMode: 'fixed' | 'layer' | 'extreme' | 'direction' | 'timeframe' | 'status';
  width: number;
  dash: LinePattern;
  front: boolean;
  fill: string;
  fillOpacity: number;
  topColor: string;
  bottomColor: string;
  topDash: LinePattern;
  bottomDash: LinePattern;
  upColor: string;
  downColor: string;
  highColor: string;
  lowColor: string;
  sources: LiveTimeframe[];
}
export interface ChartAppearance {
  layers: Record<ChartLayer, LayerAppearance>;
  groupPivotLabels: boolean;
  zoneBars: number;
  swingMode: 'off' | 'latest' | 'detailed';
  fibRatios: number[];
  fibBands: boolean;
  fibShallowBand: boolean;
  fibDeepBand: boolean;
  fibShallowColor: string;
  fibDeepColor: string;
  fibExtend: boolean;
  fibKinds?: ('FIB-02' | 'FIB-03' | 'FIB-06')[];
  candleUp: string;
  candleDown: string;
  background: string;
  grid: string;
}

const palette: Record<ChartLayer, string> = {
  parent: '#4dd4be',
  local: '#c49af9',
  imports: '#6cc5db',
  bos: '#38bdf8',
  mss: '#55d6a1',
  choch: '#ffc16a',
  sweep: '#f4be57',
  qml: '#49c6d6',
  breaker: '#e9b65a',
  historical: '#8996a9',
  fib: '#94bce9',
  swingParent: '#15bd97',
  swingLocal: '#7fa7ec',
  signals: '#caeadd',
  entry: '#76c9f1',
  sl: '#fa758c',
  tp1: '#55dca7',
  tp2: '#9ac1ff',
  fvg: '#8faeff',
  doubleReturn: '#e5a165',
  mother: '#caa6ff',
};
export const DEFAULT_APPEARANCE: ChartAppearance = {
  layers: Object.fromEntries(
    chartLayers.map((key) => {
      const color = palette[key];
      return [
        key,
        {
          visible: true,
          color,
          textColor: color,
          textSize: 11,
          badgeColor: '#182331',
          badgeMode: 'fixed',
          badgeOpacity: key === 'historical' ? 0.6 : 0.88,
          width: 1,
          dash: 'dashed',
          front: !['qml', 'breaker', 'historical', 'mother', 'fib', 'imports'].includes(key),
          fill: color,
          fillOpacity: key === 'historical' ? 0.06 : 0.12,
          topColor: color,
          bottomColor: color,
          topDash: 'solid',
          bottomDash: 'solid',
          upColor: key === 'swingLocal' ? '#85a8ff' : '#48dfac',
          downColor: key === 'swingLocal' ? '#f5bc65' : '#ff818f',
          highColor: '#a35564',
          lowColor: '#267b72',
          sources: [...LIVE_TIMEFRAMES],
        } satisfies LayerAppearance,
      ];
    }),
  ) as Record<ChartLayer, LayerAppearance>,
  groupPivotLabels: false,
  zoneBars: 40,
  swingMode: 'off',
  fibKinds: ['FIB-02', 'FIB-03', 'FIB-06'],
  fibRatios: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.414, 1.618, 2],
  fibBands: true,
  fibShallowBand: true,
  fibDeepBand: true,
  fibShallowColor: '#42b8d6',
  fibDeepColor: '#daa34b',
  fibExtend: true,
  candleUp: '#22b59b',
  candleDown: '#e05863',
  background: '#0f1318',
  grid: '#1a2029',
};
