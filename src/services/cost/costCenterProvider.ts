import type { CostCenterSnapshot } from '@/types/cost';
import {
  SqliteCostCenterRepository,
  type LoadCostCenterOptions,
} from './costCenterRepository';

/**
 * 成本中心运行时入口：与聊天/Provider 使用同一个 SQLite 单例，
 * 因此页面看到的就是 BudgetGuard 实际写入的流水与预算。
 * 本模块只读，不初始化也不修改预算周期。
 */

export interface CostCenterReader {
  loadSnapshot(options: LoadCostCenterOptions): Promise<CostCenterSnapshot>;
}

let reader: CostCenterReader | null = null;
let opening: Promise<CostCenterReader> | null = null;

/** 测试注入点；传 null 恢复使用真实数据库。 */
export function setCostCenterReader(next: CostCenterReader | null): void {
  reader = next;
  opening = null;
}

export async function getCostCenterReader(): Promise<CostCenterReader> {
  if (reader !== null) {
    return reader;
  }
  if (opening !== null) {
    return opening;
  }

  opening = (async () => {
    const [{ getDatabase }] = await Promise.all([
      import('@/services/database/connection'),
    ]);
    const database = await getDatabase();
    const repository = new SqliteCostCenterRepository(database);
    reader = repository;
    return repository;
  })();

  try {
    return await opening;
  } catch (error) {
    opening = null;
    throw error;
  }
}

export async function readCostCenterSnapshot(
  options: LoadCostCenterOptions,
): Promise<CostCenterSnapshot> {
  const current = await getCostCenterReader();
  return current.loadSnapshot(options);
}
