import type { MetricId } from '@byetevinn/contracts';
import { metricLabel, type Lang } from '../i18n/i18n.js';
import { ListboxSelect } from './ListboxSelect.js';
import { MetricIcon } from './MetricIcon.js';

interface MetricSelectProps {
  lang: Lang;
  value: MetricId;
  options: readonly MetricId[];
  onChange: (metric: MetricId) => void;
}

/** Metric picker: semantic icon + color from the metric catalog on every option and the trigger. */
export function MetricSelect({ lang, value, options, onChange }: MetricSelectProps) {
  return (
    <ListboxSelect<MetricId>
      value={value}
      onChange={onChange}
      listLabel={metricLabel(lang, value)}
      options={options.map((id) => ({
        value: id,
        label: metricLabel(lang, id),
        icon: <MetricIcon id={id} className="h-4 w-4 shrink-0" />,
      }))}
    />
  );
}
