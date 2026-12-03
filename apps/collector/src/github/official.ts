import { fetchOfficialContributions, type NormalizedEvent } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, CollectResult, Collector } from '../types.js';

/**
 * Official calendar as one event per day with contributions (GitHub's own date semantics, kept
 * verbatim in `day`). Totals returned by a credential may include sources the credential can see
 * but that were never authorized for disclosure, so the account source must be explicitly
 * allowlisted for disclosure before these figures reach any public aggregate. Not summed with the
 * observed categories (they overlap).
 */
export function officialCollector(client: GithubClient, targetLogin: string): Collector {
  return {
    name: 'github-official',
    kind: 'official',
    kinds: ['contribution.official'],
    async collect(req: CollectRequest): Promise<CollectResult> {
      const col = await fetchOfficialContributions(client, req.window.from, req.window.to, {
        targetLogin,
      });
      req.budget.spend(col.windows.length);
      const byDay = new Map<string, number>();
      for (const w of col.windows)
        for (const d of w.days)
          if (d.date >= req.window.from.slice(0, 10) && d.date <= req.window.to.slice(0, 10))
            byDay.set(d.date, d.count);
      const events: NormalizedEvent[] = [];
      for (const [date, count] of byDay) {
        if (count === 0) continue;
        const at = `${date}T12:00:00Z`;
        events.push({
          id: `contribution.official:${req.sourceId}:${date}`,
          kind: 'contribution.official',
          occurredAt: at,
          updatedAt: at,
          sourceId: req.sourceId,
          day: date,
          count,
        });
      }
      return { events, remove: [], cursor: null, gaps: [] };
    },
  };
}
