export function fieldPath(path: string, key: string): string {
  return path === ''
    ? key
    : `${path}.${key}`;
}
