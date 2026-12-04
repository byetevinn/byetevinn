import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { assertSafeStagingDir, createLocalViewHandler } from '../local-view/serve.js';

const root = mkdtempSync(join(tmpdir(), 'local-view-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('local-view read-only server', () => {
  it('refuses private state directories containing authorization or seal files', () => {
    const bad = join(root, 'private-state');
    mkdirSync(join(bad, 'data'), { recursive: true });
    writeFileSync(join(bad, 'authorization.json'), '{}');
    expect(() => assertSafeStagingDir(bad)).toThrow(/authorization\.json/);
  });

  it('serves only staged aggregate JSONs and dist assets, blocking traversal and non-GET', async () => {
    const dataDir = join(root, 'staged');
    const distDir = join(root, 'dist');
    mkdirSync(join(dataDir, 'data'), { recursive: true });
    mkdirSync(distDir, { recursive: true });
    writeFileSync(join(dataDir, 'data/approved.json'), '{"ok":true}');
    writeFileSync(join(dataDir, 'data/manifest.json'), '{"m":1}');
    writeFileSync(join(dataDir, 'data/status.json'), '{"s":"ok"}');
    writeFileSync(join(dataDir, 'data/secret.json'), '{"leak":true}');
    writeFileSync(join(distDir, 'index.html'), '<html>ok</html>');

    assertSafeStagingDir(dataDir);
    const server = createServer(createLocalViewHandler({ dataDir, distDir }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}/byetevinn`;

    try {
      expect((await fetch(`${base}/data/approved.json`)).status).toBe(200);
      expect((await fetch(`${base}/data/secret.json`)).status).toBe(403);
      expect((await fetch(`${base}/authorization.json`)).status).toBe(404);
      expect((await fetch(`${base}/data/approved.json`, { method: 'POST' })).status).toBe(405);
      expect(await (await fetch(`${base}/`)).text()).toBe('<html>ok</html>');
    } finally {
      server.close();
    }
  });
});
