import type { ProviderRepository } from './contracts';

let repository: ProviderRepository | null = null;
let initialization: Promise<ProviderRepository> | null = null;

export function getProviderRepository(): ProviderRepository | null {
  return repository;
}

/** Injection point for tests. */
export function setProviderRepository(next: ProviderRepository | null): void {
  repository = next;
  initialization = null;
}

/**
 * Lazily creates the SQLite-backed provider repository. The database opens
 * through the shared connection singleton, so chat and provider features
 * use one pool of write connections.
 */
export async function initializeProviderRepository(): Promise<ProviderRepository> {
  if (repository !== null) {
    return repository;
  }

  if (initialization !== null) {
    return initialization;
  }

  initialization = (async () => {
    const [{ getDatabase }, { SqliteProviderRepository }] = await Promise.all([
      import('@/services/database/connection'),
      import('./sqliteProviderRepository'),
    ]);
    const database = await getDatabase();
    const sqliteRepository = new SqliteProviderRepository(database);
    repository = sqliteRepository;
    return sqliteRepository;
  })();

  try {
    return await initialization;
  } catch (error) {
    initialization = null;
    throw error;
  }
}
