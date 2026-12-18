import { FIB_KINDS } from '../utils/autoFibs';
import type { AutoFib, LiveTimeframe } from '../types/liveMarking';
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
  fibKinds?: AutoFib['kind'][];
  fibSelection?: AutoFib['kind'] | 'auto';
  fibPreferenceVersion?: number;
  candleUp: string;
  candleDown: string;
  background: string;
  grid: string;
}

export const MIDNIGHT_NAVY_CANVAS = {
  background: '#0c131d',
  grid: '#172233',
  candleUp: '#2dd4bf',
  candleDown: '#fb7185',
} as const;

export const WARM_PEARL_CANVAS = {
  background: '#faf7f2',
  grid: '#e5ded0',
  candleUp: '#176961',
  candleDown: '#c2414b',
} as const;

const palette: Record<ChartLayer, string> = {
  parent: '#2dd4bf',
  local: '#c49af9',
  imports: '#6cc5db',
  bos: '#38bdf8',
  mss: '#34d399',
  choch: '#f59e0b',
  sweep: '#e879f9',
  qml: '#a78bfa',
  breaker: '#34d399',
  historical: '#8996a9',
  fib: '#93c5fd',
  swingParent: '#14b8a6',
  swingLocal: '#7fa7ec',
  signals: '#cbd5e1',
  entry: '#7dd3fc',
  sl: '#fb7185',
  tp1: '#2dd4bf',
  tp2: '#93c5fd',
  fvg: '#60a5fa',
  doubleReturn: '#38bdf8',
  mother: '#cbd5e1',
};

const defaultDash = (key: ChartLayer): LinePattern => {
  if (key === 'mss' || key === 'entry') return 'solid';
  if (key === 'sweep' || key === 'tp1' || key === 'tp2') return 'dotted';
  return 'dashed';
};

export const DEFAULT_APPEARANCE: ChartAppearance = {
  layers: Object.fromEntries(
    chartLayers.map((key) => {
      const color = palette[key];
      const dash = defaultDash(key);
      const isBreaker = key === 'breaker';
      return [
        key,
        {
          visible: true,
          color,
          textColor: color,
          textSize: 11,
          badgeColor: '#131d2b',
          badgeMode: 'fixed',
          badgeOpacity: key === 'historical' ? 0.56 : 0.9,
          width: key === 'mss' ? 1.5 : 1.15,
          dash,
          front: !['qml', 'breaker', 'historical', 'mother', 'fib', 'imports', 'fvg', 'doubleReturn'].includes(key),
          fill: color,
          fillOpacity: key === 'historical' ? 0.05 : key === 'fvg' ? 0.09 : 0.11,
          topColor: color,
          bottomColor: color,
          topDash: isBreaker ? 'dashed' : 'solid',
          bottomDash: isBreaker ? 'dashed' : 'solid',
          upColor: key === 'breaker' ? '#34d399' : key === 'swingLocal' ? '#85a8ff' : '#34d399',
          downColor: key === 'breaker' ? '#fb7185' : key === 'swingLocal' ? '#f5bc65' : '#fb7185',
          highColor: '#b94a5f',
          lowColor: '#1f7a70',
          sources: [...LIVE_TIMEFRAMES],
        } satisfies LayerAppearance,
      ];
    }),
  ) as Record<ChartLayer, LayerAppearance>,
  groupPivotLabels: false,
  zoneBars: 40,
  swingMode: 'off',
  fibKinds: [...FIB_KINDS],
  fibSelection: 'auto',
  fibPreferenceVersion: 1,
  fibRatios: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.414, 1.618, 2],
  fibBands: true,
  fibShallowBand: true,
  fibDeepBand: true,
  fibShallowColor: '#38bdf8',
  fibDeepColor: '#d6b273',
  fibExtend: true,
  candleUp: MIDNIGHT_NAVY_CANVAS.candleUp,
  candleDown: MIDNIGHT_NAVY_CANVAS.candleDown,
  background: MIDNIGHT_NAVY_CANVAS.background,
  grid: MIDNIGHT_NAVY_CANVAS.grid,
};
