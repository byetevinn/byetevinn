import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';

const Hex = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * Durable reference of the last publication, kept OUTSIDE the state directory it protects (another
 * private location). It lets the publisher tell "never published" from "state lost or rolled back".
 * Private: never written to the public repository or branches.
 */
export const AnchorSchema = z
  .object({
    version: z.literal(1),
    /** Random identifier of this installation (not derived from any source or account). */
    installationId: z.string().regex(/^[0-9a-f]{32}$/),
    sequence: z.number().int().min(1),
    snapshotHash: Hex,
    authorizationHash: Hex,
    methodologyVersion: z.string().min(1),
    publishedAt: z.iso.datetime(),
  })
  .strict();
export type Anchor = z.infer<typeof AnchorSchema>;

export interface AnchorStore {
  /** `null` only when no anchor was ever written; unreadable/invalid anchors must throw. */
  read(): Promise<Anchor | null>;
  write(anchor: Anchor): Promise<void>;
}

export class AnchorError extends Error {
  constructor() {
    super('publication anchor unreadable or invalid');
    this.name = 'AnchorError';
  }
}

export function createMemoryAnchor(initial: Anchor | null = null): AnchorStore & {
  current: () => Anchor | null;
} {
  let value = initial;
  return {
    read: async () => value,
    write: async (a) => {
      value = AnchorSchema.parse(a);
    },
    current: () => value,
  };
}

/** Local adapter: one JSON file, replaced atomically. Point it outside the state directory. */
export function createFileAnchor(path: string): AnchorStore {
  return {
    async read() {
      let raw: string;
      try {
        raw = await readFile(path, 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw new AnchorError();
      }
      try {
        return AnchorSchema.parse(JSON.parse(raw));
      } catch {
        throw new AnchorError();
      }
    },
    async write(a) {
      await mkdir(dirname(path), { recursive: true });
      const tmp = `${path}.tmp`;
      await writeFile(tmp, JSON.stringify(AnchorSchema.parse(a), null, 2) + '\n', 'utf8');
      await rename(tmp, path);
    },
  };
}
