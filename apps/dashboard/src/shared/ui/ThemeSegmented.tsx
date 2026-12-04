import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemePref } from '../../app/providers/AppContext.js';
import { tr, type Lang } from '../i18n/i18n.js';
import { SegmentedControl } from './SegmentedControl.js';

interface ThemeSegmentedProps {
  lang: Lang;
  theme: ThemePref;
  onChange: (theme: ThemePref) => void;
  compact?: boolean;
}

export function ThemeSegmented({ lang, theme, onChange, compact = false }: ThemeSegmentedProps) {
  return (
    <SegmentedControl<ThemePref>
      label={tr(lang, 'theme.label')}
      value={theme}
      onChange={onChange}
      compact={compact}
      options={[
        {
          value: 'light',
          label: tr(lang, 'theme.light'),
          title: tr(lang, 'theme.light'),
          icon: <Sun className="h-3.5 w-3.5" aria-hidden="true" />,
        },
        {
          value: 'dark',
          label: tr(lang, 'theme.dark'),
          title: tr(lang, 'theme.dark'),
          icon: <Moon className="h-3.5 w-3.5" aria-hidden="true" />,
        },
        {
          value: 'system',
          label: tr(lang, 'theme.system'),
          title: tr(lang, 'theme.system'),
          icon: <Monitor className="h-3.5 w-3.5" aria-hidden="true" />,
        },
      ]}
    />
  );
}
