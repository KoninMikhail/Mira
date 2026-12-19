export function sessionNotFound(): Error {
  return Object.assign(new Error('Session not found'), {
    name: 'SessionNotFoundError',
    _tag: 'SessionNotFoundError',
  });
}
