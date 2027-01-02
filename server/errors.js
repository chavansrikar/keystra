export class HttpError extends Error {
  constructor(status, message, code = 'error', options = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.headers = options.headers ?? null;
  }
}

export function methodNotAllowed(allowed) {
  return new HttpError(405, 'Method not allowed.', 'method_not_allowed', {
    headers: { Allow: allowed.join(', ') },
  });
}
