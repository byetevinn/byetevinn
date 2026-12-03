import { createGithubClient, createOctokitTransport } from '@byetevinn/github-client';
import { z } from 'zod';

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const MIN_NODE = [22, 16];

export function checkNode(version: string): Check {
  const [major = 0, minor = 0] = version.replace(/^v/, '').split('.').map(Number);
  const ok = major > MIN_NODE[0]! || (major === MIN_NODE[0] && minor >= MIN_NODE[1]!);
  return { name: 'node', ok, detail: `${version} (requires >= ${MIN_NODE.join('.')})` };
}

/** Never prints the token value, only whether it is set. */
export function checkToken(env: NodeJS.ProcessEnv): Check {
  const set = Boolean(env['GITHUB_TOKEN'] ?? env['METRICS_READ_TOKEN']);
  return { name: 'token', ok: true, detail: set ? 'set (value hidden)' : 'not set (public mode)' };
}

async function checkApi(token: string | undefined): Promise<Check> {
  try {
    const client = createGithubClient({
      transport: createOctokitTransport(token),
      timeoutMs: 10_000,
    });
    const schema = z.object({ resources: z.object({ core: z.object({ remaining: z.number() }) }) });
    const res = await client.rest('/rate_limit', undefined, schema);
    return {
      name: 'github-api',
      ok: true,
      detail: `reachable, core remaining ${res.data.resources.core.remaining}`,
    };
  } catch (e) {
    return { name: 'github-api', ok: false, detail: e instanceof Error ? e.message : 'failed' };
  }
}

async function main(): Promise<void> {
  const checks = [checkNode(process.version), checkToken(process.env)];
  if (process.argv.includes('--online')) {
    checks.push(await checkApi(process.env['GITHUB_TOKEN'] ?? process.env['METRICS_READ_TOKEN']));
  }
  for (const c of checks) console.log(`${c.ok ? 'OK  ' : 'FAIL'} ${c.name}: ${c.detail}`);
  if (checks.some((c) => !c.ok)) process.exit(1);
}

if (process.argv[1]?.endsWith('doctor.ts')) await main();
