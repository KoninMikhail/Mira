export class KeyReadError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    const cause = options?.cause;
    super(message, cause !== undefined
      ? { cause }
      : {});
    this.name = 'KeyReadError';
  }
}
