import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { METRIC_IDS, type MetricId } from '@byetevinn/contracts';
import { z } from 'zod';
import type { Lang } from '../../shared/i18n/i18n.js';

export type AreaId = 'overview' | 'activity' | 'history' | 'code' | 'languages' | 'methodology';
export type ThemePref = 'light' | 'dark' | 'system';
export type RangePref = '30d' | '365d' | 'history' | 'year';
export type GranularityPref = 'day' | 'month' | 'year';
export type ChartPref = 'bar' | 'line';
export type ComparePref = 'none' | 'prev-month' | 'prev-year';

export interface UrlFilterState {
  area: AreaId;
  metric: MetricId;
  range: RangePref;
  granularity: GranularityPref;
  chart: ChartPref;
  compare: ComparePref;
  year: string;
  lang: Lang;
}

const AreaSchema = z.enum(['overview', 'activity', 'history', 'code', 'languages', 'methodology']);
const RangeSchema = z.enum(['30d', '365d', 'history', 'year']);
const GranularitySchema = z.enum(['day', 'month', 'year']);
const ChartSchema = z.enum(['bar', 'line']);
const CompareSchema = z.enum(['none', 'prev-month', 'prev-year']);
const LangSchema = z.enum(['en', 'pt-BR']);

const DEFAULTS: UrlFilterState = {
  area: 'overview',
  metric: 'commitsObserved',
  range: '30d',
  granularity: 'month',
  chart: 'bar',
  compare: 'none',
  year: '',
  lang: 'en',
};

export function parseUrlState(search: string, fallbackLang: Lang = 'en'): UrlFilterState {
  const p = new URLSearchParams(search);
  const a = AreaSchema.safeParse(p.get('area'));
  const rawMetric = p.get('metric');
  const validMetric =
    rawMetric !== null && (METRIC_IDS as readonly string[]).includes(rawMetric)
      ? (rawMetric as MetricId)
      : DEFAULTS.metric;
  const r = RangeSchema.safeParse(p.get('range'));
  const g = GranularitySchema.safeParse(p.get('granularity'));
  const c = ChartSchema.safeParse(p.get('chart'));
  const cmp = CompareSchema.safeParse(p.get('compare'));
  const l = LangSchema.safeParse(p.get('lang'));
  const y = p.get('year') ?? '';
  return {
    area: a.success ? a.data : DEFAULTS.area,
    metric: validMetric,
    range: r.success ? r.data : DEFAULTS.range,
    granularity: g.success ? g.data : DEFAULTS.granularity,
    chart: c.success ? c.data : DEFAULTS.chart,
    compare: cmp.success ? cmp.data : DEFAULTS.compare,
    year: /^\d{4}$/.test(y) ? y : '',
    lang: l.success ? l.data : fallbackLang,
  };
}

export function serializeUrlState(s: UrlFilterState): string {
  const p = new URLSearchParams();
  if (s.area !== DEFAULTS.area) p.set('area', s.area);
  if (s.metric !== DEFAULTS.metric) p.set('metric', s.metric);
  if (s.range !== DEFAULTS.range) p.set('range', s.range);
  if (s.granularity !== DEFAULTS.granularity) p.set('granularity', s.granularity);
  if (s.chart !== DEFAULTS.chart) p.set('chart', s.chart);
  if (s.compare !== DEFAULTS.compare) p.set('compare', s.compare);
  if (s.year) p.set('year', s.year);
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
