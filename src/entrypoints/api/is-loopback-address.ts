export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address)
    return false;

  const host = address.replace(/^::ffff:/i, '');
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}
