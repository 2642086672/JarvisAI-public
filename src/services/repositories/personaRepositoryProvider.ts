import type { PersonaRepository } from './contracts';

let repository: PersonaRepository | null = null;
let initialization: Promise<PersonaRepository> | null = null;

export function getPersonaRepository(): PersonaRepository | null {
  return repository;
}

/** Injection point for tests. */
export function setPersonaRepository(next: PersonaRepository | null): void {
  repository = next;
  initialization = null;
}

/**
 * Lazily creates the SQLite-backed Persona repository. It shares the same
 * database connection as Provider / Chat repositories.
 */
export async function initializePersonaRepository(): Promise<PersonaRepository> {
  if (repository !== null) {
    return repository;
  }

  if (initialization !== null) {
    return initialization;
  }

  initialization = (async () => {
    const [{ getDatabase }, { SqlitePersonaRepository }] = await Promise.all([
      import('@/services/database/connection'),
      import('./sqlitePersonaRepository'),
    ]);
    const database = await getDatabase();
    const sqliteRepository = new SqlitePersonaRepository(database);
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
