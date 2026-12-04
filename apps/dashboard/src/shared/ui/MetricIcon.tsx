import type { MetricId } from '@byetevinn/contracts';
import { getMetricVisual, type MetricIconName } from '@byetevinn/design';
import {
  Activity,
  BarChart3,
  CalendarCheck,
  CheckCircle2,
  CircleDot,
  Clock,
  FileDiff,
  FileMinus2,
  FilePlus2,
  FilterX,
  Flame,
  Gauge,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  Layers,
  MessageSquareCode,
  Percent,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { useOptionalTheme } from '../../app/providers/AppContext.js';

const ICON_MAP: Record<MetricIconName, LucideIcon> = {
  Sparkles,
  GitCommitHorizontal,
  GitPullRequest,
  GitMerge,
  GitPullRequestClosed,
  CircleDot,
  CheckCircle2,
  MessageSquareCode,
  FilePlus2,
  FileMinus2,
  FileDiff,
  Scale,
  Layers,
  SlidersHorizontal,
  FilterX,
  CalendarCheck,
  Flame,
  Trophy,
  Activity,
  BarChart3,
  Gauge,
  Percent,
  Clock,
  Timer,
};

export function MetricIcon({
  id,
  className = 'h-3.5 w-3.5 shrink-0',
}: {
  id: MetricId;
  className?: string;
}) {
  const theme = useOptionalTheme();
  const visual = getMetricVisual(id);
  const Icon = ICON_MAP[visual.icon];
  return <Icon className={className} style={{ color: visual.color[theme] }} aria-hidden="true" />;
}
