import { parseArgs } from 'node:util';
import { openStateFs } from '../../packages/storage/src/index.js';
import { consumeOpaqueSignal } from '../../apps/collector/src/pipeline/signal.js';

/**
 * Private receptor verification CLI: validates required HMAC, freshness, and durable anti-replay
 * inside `state.sqlite` under the F49 state lock. Fails closed on missing secret or invalid signal.
 */
async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      'state-dir': { type: 'string' },
      'require-hmac': { type: 'boolean', default: true },
    },
  });
  if (!values['state-dir']) {
    console.error('verify-signal: --state-dir is required');
    return 64;
  }
  const rawPayload = process.env['BYETEVINN_SIGNAL_PAYLOAD'];
  if (!rawPayload) {
    console.error('verify-signal: BYETEVINN_SIGNAL_PAYLOAD is missing');
    return 3;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    console.error('verify-signal: invalid JSON payload');
    return 3;
  }
  const secret = process.env['PUBLIC_SIGNAL_SECRET'] ?? process.env['BYETEVINN_SIGNAL_SECRET'];
  const fs = openStateFs(values['state-dir'], { BYETEVINN_STATE_BACKEND: 'sqlite' });
  try {
    const res = await consumeOpaqueSignal(fs, parsed, {
      ...(secret !== undefined && { secret }),
      requireHmac: values['require-hmac'] !== false,
      enforceQuota: true,
    });
    if (!res.ok) {
      console.error(`verify-signal: rejected (${res.reason})`);
      return 3;
    }
    console.log(
      JSON.stringify({
        ok: true,
        signalId: res.signal.signalId,
        ...(res.dispatchesToday !== undefined && { dispatchesToday: res.dispatchesToday }),
      }),
    );
    return 0;
  } finally {
    await fs.close?.();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(await main());
}
