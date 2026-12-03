import { createHash } from 'node:crypto';
import type { Identity } from '@byetevinn/collection';

export interface GithubRuntimeContext {
  who: Identity;
  /** Methodology version recorded with derived data (cache validity). */
  methodologyVersion: string;
  /** private source id -> `owner/name` for API routes (never logged or published). */
  nameOf(sourceId: string): string | undefined;
}

export function splitName(full: string | undefined): [string, string] | null {
  const m = /^([A-Za-z0-9-_.]+)\/([A-Za-z0-9-_.]+)$/.exec(full ?? '');
  return m ? [m[1]!, m[2]!] : null;
}

/** Stable positive integer for node ids that have no numeric database id (timeline events). */
export const stableNumber = (nodeId: string): number =>
  Number.parseInt(createHash('sha256').update(nodeId).digest('hex').slice(0, 12), 16);
