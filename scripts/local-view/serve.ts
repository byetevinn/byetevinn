import { createReadStream, existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { createGzip } from 'node:zlib';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const ALLOWED_DATA_FILES = new Set(['approved.json', 'manifest.json', 'status.json']);
const FORBIDDEN_STATE_MARKERS = ['authorization.json', 'published/seal.json', 'lock'];
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const host = hostHeader.startsWith('[')
    ? hostHeader.slice(0, hostHeader.indexOf(']') + 1)
    : hostHeader.split(':')[0]!;
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

function isSafeNonSymlinkInside(rootReal: string, candidate: string): boolean {
  if (!candidate.startsWith(rootReal + sep)) return false;
  if (!existsSync(candidate)) return false;
  if (lstatSync(candidate).isSymbolicLink()) return false;
  const real = realpathSync(candidate);
  return real.startsWith(rootReal + sep) && statSync(real).isFile();
}

export function assertSafeStagingDir(dataDir: string): void {
  const root = resolve(dataDir);
  for (const marker of FORBIDDEN_STATE_MARKERS) {
    if (existsSync(join(root, marker))) {
      throw new Error(`Refusing to serve private state directory (found ${marker})`);
    }
  }
  for (const reqFile of ALLOWED_DATA_FILES) {
    if (!existsSync(join(root, 'data', reqFile))) {
      throw new Error(`Missing staged aggregate file: data/${reqFile}`);
    }
  }
}

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg']);

function sendFile(req: IncomingMessage, res: ServerResponse, filePath: string): void {
  const ext = extname(filePath);
  const accept = String(req.headers['accept-encoding'] ?? '');
  const gzip = req.method === 'GET' && COMPRESSIBLE.has(ext) && /\bgzip\b/i.test(accept);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(gzip && { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }),
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  if (gzip) stream.pipe(createGzip()).pipe(res);
  else stream.pipe(res);
}

export function createLocalViewHandler(opts: {
  dataDir: string;
  distDir: string;
  basePath?: string;
}): (req: IncomingMessage, res: ServerResponse) => void {
  const dataRoot = realpathSync(resolve(opts.dataDir, 'data'));
  const distRoot = realpathSync(resolve(opts.distDir));
  const base = opts.basePath ?? '/byetevinn/';

  return (req, res) => {
    if (!isAllowedHost(req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    const urlPath = (req.url ?? '/').split('?')[0] ?? '/';
    if (!urlPath.startsWith(base)) {
      res.writeHead(404).end();
      return;
    }
    if (urlPath.includes('..')) {
      res.writeHead(403).end();
      return;
    }
    const rel = normalize(urlPath.slice(base.length)).replace(/^(\.\.[/\\])+/, '');
    if (rel.startsWith('data/')) {
      const name = rel.slice('data/'.length);
      if (!ALLOWED_DATA_FILES.has(name)) {
        res.writeHead(403).end();
        return;
      }
      const target = resolve(dataRoot, name);
      if (!isSafeNonSymlinkInside(dataRoot, target)) {
        res.writeHead(403).end();
        return;
      }
      sendFile(req, res, target);
      return;
    }
    const candidate = resolve(distRoot, rel === '' || rel === '.' ? 'index.html' : rel);
    if (isSafeNonSymlinkInside(distRoot, candidate)) {
      sendFile(req, res, candidate);
      return;
    }
    if (extname(rel) !== '') {
      res.writeHead(404).end();
      return;
    }
    const fallback = join(distRoot, 'index.html');
    if (isSafeNonSymlinkInside(distRoot, fallback)) sendFile(req, res, fallback);
    else res.writeHead(404).end();
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      'data-dir': { type: 'string' },
      'dist-dir': { type: 'string', default: 'apps/dashboard/dist' },
      port: { type: 'string', default: '5189' },
    },
  });
  const dataDir = values['data-dir'];
  if (!dataDir) {
    console.error('Usage: tsx scripts/local-view/serve.ts --data-dir <staging-dir> [--port 5189]');
    process.exit(64);
  }
  assertSafeStagingDir(dataDir);
  const port = Number(values.port);
  const handler = createLocalViewHandler({ dataDir, distDir: values['dist-dir'] });
  const server = createServer(handler);
  server.listen(port, '127.0.0.1', () => {
    console.log(`Local real view listening on http://127.0.0.1:${port}/byetevinn/`);
  });
}
