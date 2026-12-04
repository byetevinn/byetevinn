import { randomBytes } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

/** Minimal filesystem port (rooted, relative POSIX paths). Swappable for fault injection or a remote adapter. */
export interface StateFs {
  read(path: string): Promise<string | null>;
  /** Durable atomic replace: temp file + fsync + rename. */
  writeAtomic(path: string, data: string): Promise<void>;
  /** Creates only when absent; false when it already exists. */
  createExclusive(path: string, data: string): Promise<boolean>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /**
   * Compare-and-swap: replaces `path` with `data` only if it still holds exactly `expected`
   * (`null` = must be absent). Returns false when the content changed meanwhile. Backends without a
   * native primitive emulate it (see each adapter); remote stores use their conditional write.
   */
  swap(path: string, expected: string | null, data: string): Promise<boolean>;
  /** Entry names (not paths); empty when the directory does not exist. */
  list(dir: string): Promise<string[]>;
}

function inside(root: string, rel: string): string {
  const full = resolve(root, rel);
  if (full !== root && !full.startsWith(root + sep)) throw new Error('path escapes state root');
  return full;
}

export function createNodeFs(rootDir: string): StateFs {
  const root = resolve(rootDir);
  return {
    async read(path) {
      try {
        return await readFile(inside(root, path), 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async writeAtomic(path, data) {
      const target = inside(root, path);
      await mkdir(dirname(target), { recursive: true });
      const tmp = `${target}.${randomBytes(6).toString('hex')}.tmp`;
      const handle = await open(tmp, 'w');
      try {
        await handle.writeFile(data, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(tmp, target);
    },
    async createExclusive(path, data) {
      const target = inside(root, path);
      await mkdir(dirname(target), { recursive: true });
      try {
        await writeFile(target, data, { flag: 'wx' });
        return true;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
        throw e;
      }
    },
    async rename(from, to) {
      const target = inside(root, to);
      await mkdir(dirname(target), { recursive: true });
      await rename(inside(root, from), target);
    },
    async remove(path) {
      await rm(inside(root, path), { recursive: true, force: true });
    },
    async swap(path, expected, data) {
      if (expected === null) return this.createExclusive(path, data);
      // rename is atomic: only one contender can take the file away; it then verifies what it took.
      const parked = `${path}.swap-${randomBytes(6).toString('hex')}`;
      try {
        await rename(inside(root, path), inside(root, parked));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw e;
      }
      const taken = await readFile(inside(root, parked), 'utf8');
      await rm(inside(root, parked), { force: true });
      if (taken !== expected) {
        await this.createExclusive(path, taken); // put back what was not ours to replace
        return false;
      }
      return this.createExclusive(path, data);
    },
    async list(dir) {
      try {
        return await readdir(join(inside(root, dir)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw e;
      }
    },
  };
}

/** In-memory adapter for tests and dry-runs (the same contract as the disk one). */
export function createMemoryFs(): StateFs & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    read: async (p) => files.get(p) ?? null,
    writeAtomic: async (p, d) => void files.set(p, d),
    createExclusive: async (p, d) => (files.has(p) ? false : (files.set(p, d), true)),
    rename: async (a, b) => {
      const v = files.get(a);
      if (v === undefined) throw new Error('ENOENT');
      files.delete(a);
      files.set(b, v);
    },
    remove: async (p) => {
      for (const k of [...files.keys()]) if (k === p || k.startsWith(p + '/')) files.delete(k);
    },
    swap: async (p, expected, data) => {
      if ((files.get(p) ?? null) !== expected) return false;
      files.set(p, data);
      return true;
    },
    list: async (dir) => {
      const prefix = dir === '' ? '' : dir + '/';
      return [
        ...new Set(
          [...files.keys()]
            .filter((k) => k.startsWith(prefix))
            .map((k) => k.slice(prefix.length).split('/')[0]!),
        ),
      ];
    },
  };
}
