import { METRIC_IDS } from '@byetevinn/contracts';

/**
 * Property names that are part of the public contract. Any other key (which may be arbitrary,
 * attacker- or data-controlled input) is replaced by `*` before reaching an error message.
 */
const CONTRACT_FIELDS = new Set<string>([
  'schemaVersion',
  'generatedAt',
  'displayTimezone',
  'sync',
  'coverage',
  'periods',
  'records',
  'languages',
  'period',
  'state',
  'metrics',
  'status',
  'value',
  'granularity',
  'date',
  'month',
  'year',
  'days',
  'asOf',
  'from',
  'to',
  'metric',
  'scope',
  'source',
  'language',
  'percent',
  'lastSuccessfulSyncAt',
  'lastChangeAt',
  'lastReconcileAt',
  ...METRIC_IDS,
]);

export function safeSegment(seg: PropertyKey): string {
  if (typeof seg === 'number') return `[${seg}]`;
  if (typeof seg === 'symbol') return '*';
  return CONTRACT_FIELDS.has(seg) ? seg : '*';
}

export function safePath(path: ReadonlyArray<PropertyKey>): string {
  return path.reduce<string>((acc, seg) => {
    const s = safeSegment(seg);
    return s.startsWith('[') ? `${acc}${s}` : `${acc}.${s}`;
  }, '$');
}
