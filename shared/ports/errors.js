// @ts-check
/** Every adapter failure. `message` is plain words for the player. */
export class PortError extends Error {
  /** @param {string} message @param {{cause?: unknown, adapter?: string}} [o] */
  constructor(message, o = {}) {
    super(message, o.cause !== undefined ? { cause: o.cause } : undefined);
    this.name = 'PortError';
    this.adapter = o.adapter ?? null;
  }
}

/** Run a parser body; anything that isn't already a PortError becomes one (fuzz safety net). @template T @param {string} adapter @param {() => Promise<T>|T} fn @returns {Promise<T>} */
export async function guard(adapter, fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof PortError) { if (!e.adapter) e.adapter = adapter; throw e; }
    throw new PortError('This file could not be read as a ' + adapter + ' save.', { cause: e, adapter });
  }
}
