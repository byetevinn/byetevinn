import { withStateLock } from '@byetevinn/storage';
import { effectivePrevious, requestInvalidation } from '../publication/disclosure.js';
import { MARKER } from '../publication/state.js';
import type { PipelineConfig, RunReport } from './pipeline.js';

export const blocked = (cfg: PipelineConfig, why: string): RunReport => ({
  mode: cfg.mode,
  dryRun: cfg.dryRun,
  exitCode: 3,
  requests: 0,
  changes: { added: 0, updated: 0, removed: 0 },
  byCollector: {},
  codes: [],
  gaps: 0,
  coverage: [],
  blocked: why,
});

/**
 * Authorization withdrawn: nothing is collected, and if anything may be public (disclosed or pending)
 * an invalidation is recorded so the publisher withdraws it. If that cannot be recorded the run says so.
 */
export async function revoked(cfg: PipelineConfig): Promise<RunReport> {
  if (cfg.dryRun) return blocked(cfg, 'disclosure-not-authorized');
  try {
    await withStateLock(cfg.fs, cfg.owner, cfg.now, async (fs) => {
      // Anything ever approved for publication may be public (a push can succeed without its private record).
      if ((await effectivePrevious(fs)) !== null || (await fs.read(MARKER)) !== null)
        await requestInvalidation(fs, 'authorization-revoked', new Date(cfg.now()).toISOString());
    });
  } catch {
    return blocked(cfg, 'disclosure-not-authorized:invalidation-not-recorded');
  }
  return blocked(cfg, 'disclosure-not-authorized');
}
