export function textOf(bytes: Buffer | string): string {
  return typeof bytes === 'string'
    ? bytes
    : bytes.toString('utf8');
}
