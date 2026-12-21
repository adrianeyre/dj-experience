/**
 * A Track's identity (ADR-0018, PRD §5): the SHA-256 of the file's raw bytes,
 * as 64 lower-case hex characters. A renamed or moved copy is the same Track;
 * a re-encoded file is a different one. The analysis Worker computes it with
 * `crypto.subtle.digest`, so hashing a large file never holds up the page.
 */

/** A TrackId: the hex SHA-256 of a Track's file. */
export type TrackId = string;

/** True for a well-formed TrackId. */
export function isTrackId(value: unknown): value is TrackId {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

/**
 * Hashes a file's bytes into its TrackId. Needs Web Crypto, which browsers
 * only give secure pages (https and localhost) and Workers.
 */
export async function computeTrackId(bytes: ArrayBuffer | Uint8Array, subtle: SubtleCrypto | null | undefined = globalThis.crypto?.subtle): Promise<TrackId> {
  if (!subtle) throw new Error('Web Crypto is unavailable, so the Track cannot be identified');
  const digest = await subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
