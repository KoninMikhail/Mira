/**
 * Plain mapping: object, not `null`, not an array.
 * A `Date` or a class instance still counts. Arrays do not.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
