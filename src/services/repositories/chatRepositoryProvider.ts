import type { ChatRepository } from './contracts';

let repository: ChatRepository | null = null;
let initialization: Promise<ChatRepository> | null = null;

export function getChatRepository(): ChatRepository | null {
  return repository;
}

/** Injection point for Node SQLite integration tests. */
export function setChatRepository(next: ChatRepository | null): void {
  repository = next;
  initialization = null;
}

export async function initializeChatRepository(): Promise<ChatRepository> {
  if (repository !== null) {
    return repository;
  }

  if (initialization !== null) {
    return initialization;
  }

  initialization = (async () => {
    const [{ getDatabase }, { SqliteChatRepository }] = await Promise.all([
      import('@/services/database/connection'),
      import('./sqliteChatRepository'),
    ]);
    const database = await getDatabase();
    const sqliteRepository = new SqliteChatRepository(database);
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
