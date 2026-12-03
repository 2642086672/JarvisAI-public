import {
  BudgetGuard,
  TEST_BUDGET_TOTAL_MICRO_CNY,
} from './budgetGuard';
import { SqliteBudgetLedger } from './sqliteBudgetLedger';

let guard: BudgetGuard | null = null;
let initialization: Promise<BudgetGuard> | null = null;

export function getBudgetGuard(): BudgetGuard | null {
  return guard;
}

/** Injection point for tests. */
export function setBudgetGuard(next: BudgetGuard | null): void {
  guard = next;
  initialization = null;
}

/**
 * 共享连接上的 dev 账本守护。与 Provider / 聊天使用同一个数据库单例，
 * 因此全局 20 元预算天然跨 Provider 生效。
 */
export async function initializeBudgetGuard(): Promise<BudgetGuard> {
  if (guard !== null) {
    return guard;
  }
  if (initialization !== null) {
    return initialization;
  }

  initialization = (async () => {
    const [{ getDatabase }] = await Promise.all([
      import('@/services/database/connection'),
    ]);
    const database = await getDatabase();
    const ledger = new SqliteBudgetLedger(database);
    await ledger.ensureDevPeriod(TEST_BUDGET_TOTAL_MICRO_CNY);
    guard = new BudgetGuard(ledger);
    return guard;
  })();

  try {
    return await initialization;
  } catch (error) {
    initialization = null;
    throw error;
  }
}
