/**
 * Base64 helpers without Node Buffer (model / I/O stay portable).
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decodes a base64 string to bytes. */
export function decodeBase64(value: string): Uint8Array {
  const cleaned = value.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(cleaned);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    const c1 = ALPHABET.indexOf(cleaned[i] ?? '');
    const c2 = ALPHABET.indexOf(cleaned[i + 1] ?? '');
    if (c1 < 0 || c2 < 0) throw new Error('Invalid base64 input');
    const pad3 = cleaned[i + 2] === '=' || cleaned[i + 2] === undefined;
    const pad4 = cleaned[i + 3] === '=' || cleaned[i + 3] === undefined;
    const c3 = pad3 ? -1 : ALPHABET.indexOf(cleaned[i + 2]!);
    const c4 = pad4 ? -1 : ALPHABET.indexOf(cleaned[i + 3]!);
    if ((!pad3 && c3 < 0) || (!pad4 && c4 < 0)) throw new Error('Invalid base64 input');
    const n = (c1 << 18) | (c2 << 12) | ((c3 < 0 ? 0 : c3) << 6) | (c4 < 0 ? 0 : c4);
    bytes.push((n >> 16) & 255);
    if (c3 >= 0) bytes.push((n >> 8) & 255);
    if (c4 >= 0) bytes.push(n & 255);
  }
  return new Uint8Array(bytes);
}

/** Encodes bytes to base64 (chunked to avoid O(n^2) string concatenation). */
export function encodeBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    const chunks: string[] = [];
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      chunks.push(String.fromCharCode(...slice));
    }
    return btoa(chunks.join(''));
  }
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    parts.push(
      ALPHABET[(n >> 18) & 63]!,
      ALPHABET[(n >> 12) & 63]!,
      b === undefined ? '=' : ALPHABET[(n >> 6) & 63]!,
      c === undefined ? '=' : ALPHABET[n & 63]!,
    );
  }
  return parts.join('');
}
