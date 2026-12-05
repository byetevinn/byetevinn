import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { type MetricId } from '@byetevinn/contracts';
import { z } from 'zod';
import type { Lang } from '../../shared/i18n/i18n.js';
import { isRealDate } from '../../shared/data/range-selection.js';
import type { GroupMode } from '../../shared/data/metric-groups.js';
import { parseMulti, serializeMulti } from './url-multi.js';

export type AreaId = 'overview' | 'activity' | 'history' | 'code' | 'languages' | 'methodology';
export type ThemePref = 'light' | 'dark' | 'system';
export type RangePref = '30d' | '365d' | 'history' | 'year' | 'month' | 'custom';
export type GranularityPref = 'day' | 'month' | 'year';
export type ChartPref = 'bar' | 'line';
export type ComparePref =
  'none' | 'prev-month' | 'prev-year' | 'years' | 'periods' | 'today' | 'last7' | 'last30';

export interface UrlFilterState {
  area: AreaId;
  metric: MetricId;
  /** Multi-selection (>= 2 ids, first = `metric`); empty for the single-metric default. */
  metrics: MetricId[];
  /** Grouped (sum of compatible events) or separate series; grouped only applies when eligible. */
  cmode: GroupMode;
  /** True when the user cleared every metric (explicit empty state). */
  noMetric: boolean;
  range: RangePref;
  granularity: GranularityPref;
  chart: ChartPref;
  compare: ComparePref;
  /** Explicit comparison: two years (`ya`, `yb`) or two date intervals (`af`..`at` vs `bf`..`bt`). */
  ya: string;
  yb: string;
  af: string;
  at: string;
  bf: string;
  bt: string;
  /** Overview period: `30d`, `365d`, `year:YYYY` or `month:YYYY-MM` (default 30 days). */
  ovp: string;
  year: string;
  month: string;
  from: string;
  to: string;
  lang: Lang;
}

const AreaSchema = z.enum(['overview', 'activity', 'history', 'code', 'languages', 'methodology']);
const RangeSchema = z.enum(['30d', '365d', 'history', 'year', 'month', 'custom']);
const GranularitySchema = z.enum(['day', 'month', 'year']);
const ChartSchema = z.enum(['bar', 'line']);
const CompareSchema = z.enum([
  'none',
  'prev-month',
  'prev-year',
  'years',
  'periods',
  'today',
  'last7',
  'last30',
]);
const LangSchema = z.enum(['en', 'pt-BR']);

const DEFAULTS: UrlFilterState = {
  area: 'overview',
  metric: 'commitsObserved',
  metrics: [],
  cmode: 'grouped',
  noMetric: false,
  // Monthly cells never fit inside a 30-day window: the default must show data, not an empty chart.
  range: 'history',
  granularity: 'month',
  chart: 'line',
  compare: 'none',
  ya: '',
  yb: '',
  af: '',
  at: '',
  bf: '',
  bt: '',
  ovp: '30d',
  year: '',
  month: '',
  from: '',
  to: '',
  lang: 'en',
};

const YEAR = /^\d{4}$/;

/** Comparison parameters: an explicit mode without valid parameters falls back to none (never a wrong period). */
function parseCompare(p: URLSearchParams) {
  const yr = (k: string): string => (YEAR.test(p.get(k) ?? '') ? p.get(k)! : '');
  const dt = (k: string): string => (isRealDate(p.get(k) ?? '') ? p.get(k)! : '');
  const [ya, yb, af, at, bf, bt] = [yr('ya'), yr('yb'), dt('af'), dt('at'), dt('bf'), dt('bt')];
  return (mode: ComparePref) => {
    const okYears = mode === 'years' && ya !== '' && yb !== '' && ya !== yb;
    const okPeriods =
      mode === 'periods' &&
      af !== '' &&
      at !== '' &&
      bf !== '' &&
      bt !== '' &&
      af <= at &&
      bf <= bt;
    const keep =
      okYears || okPeriods ? mode : mode === 'years' || mode === 'periods' ? 'none' : mode;
    return {
      compare: keep,
      ya: keep === 'years' ? ya : '',
      yb: keep === 'years' ? yb : '',
      af: keep === 'periods' ? af : '',
      at: keep === 'periods' ? at : '',
      bf: keep === 'periods' ? bf : '',
      bt: keep === 'periods' ? bt : '',
    } satisfies Pick<UrlFilterState, 'compare' | 'ya' | 'yb' | 'af' | 'at' | 'bf' | 'bt'>;
  };
}

function parseOvp(raw: string): string {
  if (
    /^(7d|30d|90d|365d|this-month|this-year|prev-year|history|year:\d{4}|month:\d{4}-(0[1-9]|1[0-2]))$/.test(
      raw,
    )
  ) {
    return raw;
  }
  if (raw.startsWith('custom:')) {
    const [from = '', to = ''] = raw.slice(7).split('..');
    if (isRealDate(from) && isRealDate(to) && from <= to) return raw;
  }
  return '30d';
}

export function parseUrlState(search: string, fallbackLang: Lang = 'en'): UrlFilterState {
  const p = new URLSearchParams(search);
  const a = AreaSchema.safeParse(p.get('area'));
  const multi = parseMulti(p, DEFAULTS.metric);
  const r = RangeSchema.safeParse(p.get('range'));
  const g = GranularitySchema.safeParse(p.get('granularity'));
  const c = ChartSchema.safeParse(p.get('chart'));
  const cmp = CompareSchema.safeParse(p.get('compare'));
  const l = LangSchema.safeParse(p.get('lang'));
  const y = p.get('year') ?? '';
  const mo = p.get('month') ?? '';
  const fr = p.get('from') ?? '';
  const to = p.get('to') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(mo) ? mo : '';
  const from = isRealDate(fr) ? fr : '';
  const toD = isRealDate(to) ? to : '';
  const year = /^\d{4}$/.test(y) ? y : '';
  const cmpState = parseCompare(p);
  const ovp = parseOvp(p.get('ovp') ?? '');
  // Range kinds that lack their parameters fall back to the default instead of showing a wrong period.
  let range = r.success ? r.data : DEFAULTS.range;
  if ((range === 'year' && !year) || (range === 'month' && !month)) range = DEFAULTS.range;
  if (range === 'custom' && (!from || !toD || from > toD)) range = DEFAULTS.range;
  return {
    area: a.success ? a.data : DEFAULTS.area,
    ...multi,
    range,
    granularity: g.success ? g.data : DEFAULTS.granularity,
    chart: c.success ? c.data : DEFAULTS.chart,
    ...cmpState(cmp.success ? cmp.data : DEFAULTS.compare),
    ovp,
    year,
    month,
    from: range === 'custom' ? from : '',
    to: range === 'custom' ? toD : '',
    lang: l.success ? l.data : fallbackLang,
  };
}

export function serializeUrlState(s: UrlFilterState): string {
  const p = new URLSearchParams();
  if (s.area !== DEFAULTS.area) p.set('area', s.area);
  serializeMulti(s, DEFAULTS.metric, p);
  if (s.range !== DEFAULTS.range) p.set('range', s.range);
  if (s.granularity !== DEFAULTS.granularity) p.set('granularity', s.granularity);
  if (s.chart !== DEFAULTS.chart) p.set('chart', s.chart);
  if (s.compare !== DEFAULTS.compare) p.set('compare', s.compare);
  for (const k of ['ya', 'yb', 'af', 'at', 'bf', 'bt'] as const) if (s[k]) p.set(k, s[k]);
  if (s.ovp !== DEFAULTS.ovp) p.set('ovp', s.ovp);
  if (s.year) p.set('year', s.year);
  if (s.month) p.set('month', s.month);
  if (s.from) p.set('from', s.from);
  if (s.to) p.set('to', s.to);
  if (s.lang !== DEFAULTS.lang) p.set('lang', s.lang);
  const str = p.toString();
  return str ? `?${str}` : '';
}

interface AppContextValue {
  filters: UrlFilterState;
  updateFilters: (patch: Partial<UrlFilterState>) => void;
  theme: ThemePref;
  resolvedTheme: 'light' | 'dark';
  setTheme: (t: ThemePref) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function readStored<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v && valid.includes(v as T) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePref>(() =>
    readStored('byetevinn.theme', ['light', 'dark', 'system'], 'system'),
  );
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  );
  const [filters, setFilters] = useState<UrlFilterState>(() => {
    const storedLang = readStored('byetevinn.lang', ['en', 'pt-BR'], 'en');
    return typeof window !== 'undefined'
      ? parseUrlState(window.location.search, storedLang)
      : { ...DEFAULTS, lang: storedLang };
  });

  const resolvedTheme: 'light' | 'dark' =
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    document.documentElement.lang = filters.lang;
  }, [resolvedTheme, filters.lang]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onPop = () => {
      const storedLang = readStored('byetevinn.lang', ['en', 'pt-BR'], 'en');
      setFilters(parseUrlState(window.location.search, storedLang));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const setTheme = useCallback((next: ThemePref) => {
    setThemeState(next);
    try {
      localStorage.setItem('byetevinn.theme', next);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const updateFilters = useCallback((patch: Partial<UrlFilterState>) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch };
      if (patch.lang) {
        try {
          localStorage.setItem('byetevinn.lang', patch.lang);
        } catch {
          /* ignore */
        }
      }
      const nextSearch = serializeUrlState(next);
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.pushState(null, '', nextUrl);
      return next;
    });
  }, []);

  return (
    <AppContext.Provider value={{ filters, updateFilters, theme, resolvedTheme, setTheme }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function useOptionalTheme(): 'light' | 'dark' {
  return useContext(AppContext)?.resolvedTheme ?? 'light';
}
