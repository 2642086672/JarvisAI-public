const { DatabaseSync } = require('node:sqlite');

/**
 * Node-only SQLite adapter used by Jest integration tests. The app runtime
 * uses expo-sqlite through src/services/database/expoSqlDb.ts instead.
 */
class NodeSqlDb {
  constructor(databasePath = ':memory:') {
    this.databasePath = databasePath;
    this.db = new DatabaseSync(databasePath);
    this.inTransaction = false;
  }

  async execAsync(sql) {
    this.db.exec(sql);
  }

  async runAsync(sql, params = []) {
    const statement = this.db.prepare(sql);
    const result = statement.run(...params);
    return {
      lastInsertRowId: Number(result.lastInsertRowid),
      changes: Number(result.changes),
    };
  }

  async getFirstAsync(sql, params = []) {
    return this.db.prepare(sql).get(...params) ?? null;
  }

  async getAllAsync(sql, params = []) {
    return this.db.prepare(sql).all(...params);
  }

  async withTransactionAsync(task) {
    if (this.inTransaction) {
      await task();
      return;
    }

    this.db.exec('BEGIN IMMEDIATE');
    this.inTransaction = true;
    try {
      await task();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  async withExclusiveTransactionAsync(task) {
    await this.withTransactionAsync(() => task(this));
  }

  async closeAsync() {
    this.db.close();
  }
}

module.exports = { NodeSqlDb };
