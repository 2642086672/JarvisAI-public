import type { SqlDb } from './sqlDb';
import { migrate } from './migrate';

let databasePromise: Promise<SqlDb> | null = null;

/**
 * Lazily opens the private Expo SQLite database and runs migrations once.
 * The expo-sqlite module is imported only at runtime so Node test adapters
 * can exercise repositories without loading native modules.
 */
export async function getDatabase(): Promise<SqlDb> {
  if (databasePromise === null) {
    databasePromise = (async () => {
      const { openExpoDatabase } = await import('./expoSqlDb');
      const database = await openExpoDatabase();
      try {
        await migrate(database);
        return database;
      } catch (error) {
        await database.closeAsync().catch(() => undefined);
        throw error;
      }
    })();
  }

  try {
    return await databasePromise;
  } catch (error) {
    databasePromise = null;
    throw error;
  }
}

export async function closeDatabase(): Promise<void> {
  if (databasePromise === null) {
    return;
  }

  const pending = databasePromise;
  databasePromise = null;
  const database = await pending;
  await database.closeAsync();
}
