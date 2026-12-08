import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DeriveError, deriveRemoteAuthorization } from './derive-authorization.js';

/**
 * Maintainer-run helper: derives the remote authorization from the local one into a private (0600) file and
 * prints COUNTS only. It never contacts GitHub and never sets a secret: the maintainer reviews the file and
 * pipes it to `gh secret set` via stdin (see docs/guides/runbook.md). Refuses to overwrite an existing file.
 */
function main(): number {
  const { values } = parseArgs({
    options: {
      in: { type: 'string' },
      out: { type: 'string' },
      'ack-official': { type: 'boolean', default: false },
      'account-aggregates': { type: 'boolean', default: false },
    },
  });
  if (!values.in || !values.out) {
    console.error(
      'usage: derive-remote-authorization --in <local authorization.json> --out <new private file> [--ack-official] [--account-aggregates]',
    );
    return 64;
  }
  if (existsSync(values.out)) {
    console.error('derive-remote-authorization: output exists; refusing to overwrite');
    return 64;
  }
  try {
    const { auth, summary } = deriveRemoteAuthorization(
      JSON.parse(readFileSync(values.in, 'utf8')),
      {
        acknowledgeOfficial: values['ack-official'] === true,
        allowAccountAggregates: values['account-aggregates'] === true,
      },
    );
    writeFileSync(values.out, `${JSON.stringify(auth)}\n`, { mode: 0o600, flag: 'wx' });
    console.log(JSON.stringify(summary));
    return 0;
  } catch (e) {
    console.error(
      `derive-remote-authorization: ${e instanceof DeriveError ? e.message : 'invalid input'}`,
    );
    return 3;
  }
}

process.exitCode = main();
