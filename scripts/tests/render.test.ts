import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseRenderArgs, runRenderCli } from '../render/render-svg.js';

describe('render-svg CLI', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  it('parses preview and state options safely', () => {
    expect(parseRenderArgs(['--preview'])).toEqual({
      preview: true,
      outDir: 'generated/preview',
    });
    expect(parseRenderArgs(['--state', 'state-dir'])).toEqual({
      preview: false,
      stateDir: 'state-dir',
      outDir: 'generated/approved',
    });
    expect(() => parseRenderArgs(['--preview', '--state', 's'])).toThrow();
  });

  it('renders 24 preview SVGs selectively by hash', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'byetevinn-render-'));
    dirs.push(outDir);
    const first = await runRenderCli({ preview: true, outDir });
    expect(first.written).toBe(24);
    expect(first.unchanged).toBe(0);

    const second = await runRenderCli({ preview: true, outDir });
    expect(second.written).toBe(0);
    expect(second.unchanged).toBe(24);
  });
});
