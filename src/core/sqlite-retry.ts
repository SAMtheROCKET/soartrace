const RETRY_DELAYS_MS = [50, 100, 200, 400, 800];

// Exclusive expo-sqlite transactions use another connection, which may briefly
// contend with foreground writes or a background location task.

function isBusy(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /database (?:table )?is locked|SQLITE_BUSY/i.test(message);
}

export async function retryBusy<T>(operation: () => Promise<T>): Promise<T> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await operation();
    } catch (error) {
      if (!isBusy(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return operation();
}
