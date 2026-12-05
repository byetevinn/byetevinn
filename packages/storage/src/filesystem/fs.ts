import { randomBytes } from 'node:crypto';
import { link, mkdir, open, readdir, readFile, rename, rm, unlink } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

/**
 * Check run by an adapter IMMEDIATELY before the one step that makes a mutation visible (after any
 * slow, invisible preparation such as the temp file + fsync). A fencing wrapper uses it to reject a
 * writer that lost its lease: the window between the last check and the visible step is a single
 * syscall (or conditional put), not the whole preparation. It throws to abort.
 */
export type Precommit = (() => Promise<void>) & {
  /** Optional synchronous fencing descriptor checked inside cross-key transactional adapters. */
  readonly fencing?: { epoch: () => number; token: string };
};

/**
 * Minimal filesystem port (rooted, relative POSIX paths). Swappable for fault injection or a remote
 * adapter. The ONLY compare-and-swap primitive is `createExclusive` (atomic and linearizable on every
 * adapter): a path is created by exactly one contender. Replace-if-equal is deliberately absent: it
 * cannot be made atomic on plain files, so nothing here pretends to offer it.
 */
export interface StateFs {
  /** True only when the backend atomically conditions every data mutation on the lock generation. */
  readonly atomicCrossKeyFencing?: boolean;
  read(path: string): Promise<string | null>;
  /** Durable atomic replace: temp file + fsync + rename. */
  writeAtomic(path: string, data: string, precommit?: Precommit): Promise<void>;
  /** Creates only when absent, with the complete content visible at once; false when it exists. */
  createExclusive(path: string, data: string, precommit?: Precommit): Promise<boolean>;
  rename(from: string, to: string, precommit?: Precommit): Promise<void>;
  remove(path: string, precommit?: Precommit): Promise<void>;
  /** Entry names (not paths); empty when the directory does not exist. */
  list(dir: string): Promise<string[]>;
  /** Optional cleanup hook for adapters holding open handles (e.g., SQLite). */
  close?(): Promise<void>;
}

/** Test seam: runs after the invisible preparation and before the precommit check. Never used in production. */
export interface NodeFsHooks {
  afterPrepare?: (op: 'writeAtomic' | 'createExclusive', path: string) => Promise<void>;
  /** Test seam: runs AFTER precommit passes and BEFORE the visible syscall. Never used in production. */
  afterPrecommit?: (
    op: 'writeAtomic' | 'createExclusive' | 'rename' | 'remove',
    path: string,
  ) => Promise<void>;
}

function inside(root: string, rel: string): string {
  const full = resolve(root, rel);
  if (full !== root && !full.startsWith(root + sep)) throw new Error('path escapes state root');
  return full;
}

export function createNodeFs(rootDir: string, hooks: NodeFsHooks = {}): StateFs {
  const root = resolve(rootDir);
  /** Temp file with the full content, fsynced: invisible until a rename/link publishes it. */
  async function stage(target: string, data: string): Promise<string> {
    await mkdir(dirname(target), { recursive: true });
    const tmp = `${target}.${randomBytes(6).toString('hex')}.tmp`;
    const handle = await open(tmp, 'w');
    try {
      await handle.writeFile(data, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    return tmp;
  }
  return {
    atomicCrossKeyFencing: false,
    async read(path) {
      try {
        return await readFile(inside(root, path), 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async writeAtomic(path, data, precommit) {
      const target = inside(root, path);
      const tmp = await stage(target, data);
      try {
        await hooks.afterPrepare?.('writeAtomic', path);
        await precommit?.();
        await hooks.afterPrecommit?.('writeAtomic', path);
        await rename(tmp, target);
      } catch (e) {
        await rm(tmp, { force: true });
        throw e;
      }
    },
    async createExclusive(path, data, precommit) {
      const target = inside(root, path);
      const tmp = await stage(target, data);
      try {
        await hooks.afterPrepare?.('createExclusive', path);
        await precommit?.();
        await hooks.afterPrecommit?.('createExclusive', path);
        // link() is atomic and fails when the target exists: one winner, content never partial.
        await link(tmp, target);
        return true;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'EEXIST') return false;
        if (code === 'EPERM' || code === 'ENOSYS' || code === 'EOPNOTSUPP')
          throw new Error('state filesystem lacks hard links: atomic exclusive create unavailable');
        throw e;
      } finally {
        await unlink(tmp).catch(() => undefined);
      }
    },
    async rename(from, to, precommit) {
      const target = inside(root, to);
      await mkdir(dirname(target), { recursive: true });
      await precommit?.();
      await hooks.afterPrecommit?.('rename', to);
      await rename(inside(root, from), target);
    },
    async remove(path, precommit) {
      await precommit?.();
      await hooks.afterPrecommit?.('remove', path);
      await rm(inside(root, path), { recursive: true, force: true });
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
    atomicCrossKeyFencing: false,
    files,
    read: async (p) => files.get(p) ?? null,
    writeAtomic: async (p, d, pre) => {
      await pre?.();
      files.set(p, d);
    },
    createExclusive: async (p, d, pre) => {
      await pre?.();
      return files.has(p) ? false : (files.set(p, d), true);
    },
    rename: async (a, b, pre) => {
      await pre?.();
      const v = files.get(a);
      if (v === undefined) throw new Error('ENOENT');
      files.delete(a);
      files.set(b, v);
    },
    remove: async (p, pre) => {
      await pre?.();
      for (const k of [...files.keys()]) if (k === p || k.startsWith(p + '/')) files.delete(k);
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
