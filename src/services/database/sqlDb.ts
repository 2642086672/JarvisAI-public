export type SqlParam = string | number | boolean | null;

export interface SqlRunResult {
  lastInsertRowId: number;
  changes: number;
}

/**
 * Minimal database boundary shared by the Expo runtime adapter and the
 * Node-only test adapter. UI and stores never execute SQL directly.
 */
export interface SqlDb {
  readonly databasePath: string;
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: SqlParam[]): Promise<SqlRunResult>;
  getFirstAsync<T>(sql: string, params?: SqlParam[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: SqlParam[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  withExclusiveTransactionAsync(task: (txn: SqlDb) => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}
