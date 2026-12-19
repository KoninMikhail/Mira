/** Build the finding fingerprint marker embedded in a discussion body. */
export function findingMarker(fingerprint: string): string {
  return `<!-- mira:finding:${fingerprint} -->`;
}
