// Stand-in for `pnpm metrics:<mode>` in the workflow simulation: the REAL collector CLI against a
// fake GitHub API. Never imported by production code.
import { readFileSync } from 'node:fs';
import { main } from '../../../apps/collector/src/cli/cli.js';
import { fakeGithub } from '../../../apps/collector/tests/helpers/fake-github.js';

if (process.env['SIM_CRASH'] === '1') throw new Error('simulated collector crash');
const [mode, ...args] = process.argv.slice(2) as [string, ...string[]];
const env = process.env;
const world = JSON.parse(readFileSync(env['SIM_WORLD']!, 'utf8'));
const now = Number(env['SIM_NOW']);
const transport =
  env['SIM_FATAL'] === '1'
    ? async () => ({ status: 401, headers: {}, data: { message: 'Bad credentials' } })
    : fakeGithub(world);
process.exit(await main([mode, ...args], env, { transport, now: () => now }));
