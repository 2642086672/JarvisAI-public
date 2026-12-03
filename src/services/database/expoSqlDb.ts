import * as SQLite from 'expo-sqlite';
import type { SqlDb, SqlParam, SqlRunResult } from './sqlDb';

class ExpoSqlDb implements SqlDb {
  constructor(private readonly db: SQLite.SQLiteDatabase) {}

  get databasePath(): string {
    return this.db.databasePath;
  }

  async execAsync(sql: string): Promise<void> {
    await this.db.execAsync(sql);
  }

  async runAsync(sql: string, params: SqlParam[] = []): Promise<SqlRunResult> {
    return this.db.runAsync(sql, params);
  }

  async getFirstAsync<T>(
    sql: string,
    params: SqlParam[] = [],
  ): Promise<T | null> {
    return this.db.getFirstAsync<T>(sql, params);
  }

  async getAllAsync<T>(
    sql: string,
    params: SqlParam[] = [],
  ): Promise<T[]> {
    return this.db.getAllAsync<T>(sql, params);
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    await this.db.withTransactionAsync(task);
  }

  async withExclusiveTransactionAsync(
    task: (txn: SqlDb) => Promise<void>,
  ): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      await task(new ExpoSqlDb(txn));
    });
  }

  async closeAsync(): Promise<void> {
    await this.db.closeAsync();
  }
}

export async function openExpoDatabase(
  databaseName = 'jarvisai.db',
): Promise<SqlDb> {
  const database = await SQLite.openDatabaseAsync(databaseName);
  return new ExpoSqlDb(database);
}
