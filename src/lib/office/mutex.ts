/**
 * Lightweight in-process async mutex (promise chain) for SQLite single-container
 * write serialization. Prevents deferred-transaction read-before-write races
 * (e.g., concurrent facility double-booking or optimistic-lock collisions).
 */
let writeQueue: Promise<unknown> = Promise.resolve();

export async function withOfficeWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = writeQueue;
  let release!: () => void;
  writeQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
  }
}
