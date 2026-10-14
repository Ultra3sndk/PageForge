/** Deep clone without relying on a DOM lib ambient. */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
