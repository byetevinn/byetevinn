import { tr, type Lang } from '../i18n/i18n.js';
import { InfoTip } from './InfoTip.js';

interface HelpTipProps {
  lang: Lang;
  /** Topic id: texts come from `help.<topic>.{t,s,l}` (title, short, long) in both languages. */
  topic: string;
}

/** Contextual help: static bilingual texts on top of the shared accessible disclosure. */
export function HelpTip({ lang, topic }: HelpTipProps) {
  return (
    <InfoTip
      lang={lang}
      id={topic}
      title={tr(lang, `help.${topic}.t`)}
      short={tr(lang, `help.${topic}.s`)}
      body={<p style={{ color: 'var(--text-muted)' }}>{tr(lang, `help.${topic}.l`)}</p>}
    />
  );
}
