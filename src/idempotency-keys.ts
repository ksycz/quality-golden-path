// The Idempotency-Key of each transfer already decided, kept in memory for the demo service, like the day ledger.
// A real service would keep keys in its database, next to the transfer, for a set time (REQ-TL-9).

export interface IdempotencyKeys<T> {
  /** What was asked and answered the first time this key was used, if it was. */
  find(key: string): { request: string; answer: T } | undefined;
  /** Remembers the answer to a request, so a repeat with the same key gets the same answer. */
  keep(key: string, request: string, answer: T): void;
}

export function createIdempotencyKeys<T>(): IdempotencyKeys<T> {
  const seen = new Map<string, { request: string; answer: T }>();
  return {
    find: (key) => seen.get(key),
    keep: (key, request, answer) => {
      seen.set(key, { request, answer });
    },
  };
}
