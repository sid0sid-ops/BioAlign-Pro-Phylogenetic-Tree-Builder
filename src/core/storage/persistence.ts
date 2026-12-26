import { get, set, del } from 'idb-keyval';
import { file, write } from 'opfs-tools';
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';

/**
 * Lightweight IndexedDB key-value persistence for workspace metadata & tree snapshots.
 */
export async function saveSnapshot<T>(key: string, value: T): Promise<void> {
  await set(key, value);
}

export async function loadSnapshot<T>(key: string): Promise<T | undefined> {
  return get<T>(key);
}

export async function removeSnapshot(key: string): Promise<void> {
  await del(key);
}

/**
 * Origin Private File System (OPFS) binary checkpoint wrapper via `opfs-tools`.
 * Ideal for large Float64Array distance matrices and partial bootstrap replicates.
 */
export async function writeBinaryCheckpoint(path: string, data: Float64Array): Promise<void> {
  const bytes = new Uint8Array(data.byteLength);
  bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  await write(path, bytes);
}

export async function readBinaryCheckpoint(path: string): Promise<Float64Array | null> {
  const handle = file(path);
  if (!(await handle.exists())) return null;
  const buf = await handle.arrayBuffer();
  return new Float64Array(buf);
}

/**
 * Compact URL-hash state serialization via `lz-string` (no server required).
 */
export function encodeShareableHash<T>(payload: T): string {
  return compressToEncodedURIComponent(JSON.stringify(payload));
}

export function decodeShareableHash<T>(encoded: string): T | null {
  try {
    const json = decompressFromEncodedURIComponent(encoded);
    if (!json) return null;
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}
