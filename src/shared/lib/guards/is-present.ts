/** Narrows `T | undefined` to `T`. `null` stays present: only `undefined` is missing. */
export function isPresent<T>(value: T | undefined): value is T {
  return value !== undefined;
}
