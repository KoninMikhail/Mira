export function serviceUnavailable(message: string): Error {
  return Object.assign(new Error(message), {
    name: 'ServiceUnavailableError',
    _tag: 'ServiceUnavailableError',
    service: 'session generation',
  });
}
