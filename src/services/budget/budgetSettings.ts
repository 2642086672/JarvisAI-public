import type { SqlDb } from '@/services/database/sqlDb';

/**
 * 用户可自定义的开发预算配置（UI-POLISH-02）。
 *
 * - 持久化沿用 app_settings 键值表（与主题偏好同一机制），不新增表、列或迁移；
 * - 预算上限的权威值仍是 budget_periods 中 dev/once 那一行的 total_micro_cny，
 *   保存时同步更新它，保证 BudgetGuard 与成本页口径一致；
 * - 预警阈值按槽位对应 warn50 / warn80 / warn90 三个等级名（等级名保持不变，
 *   阈值可由用户调整，界面文案必须读取实际阈值）。
 */

export const BUDGET_CONFIG_KEY = 'budget.config.v1';

export const DEFAULT_BUDGET_LIMIT_MICRO_CNY = 20_000_000; // 20 CNY
export const MAX_BUDGET_LIMIT_CNY = 100_000;

export type BudgetThresholds = readonly [number, number, number];

export interface BudgetConfig {
  limitMicroCny: number;
  thresholds: BudgetThresholds;
  hardStopEnabled: boolean;
}

export const DEFAULT_BUDGET_THRESHOLDS: BudgetThresholds = [50, 80, 90];

export const DEFAULT_BUDGET_CONFIG: BudgetConfig = {
  limitMicroCny: DEFAULT_BUDGET_LIMIT_MICRO_CNY,
  thresholds: DEFAULT_BUDGET_THRESHOLDS,
  hardStopEnabled: true,
};

export interface BudgetConfigInput {
  limitCny: number;
  thresholds: readonly number[];
  hardStopEnabled: boolean;
}

export type BudgetConfigValidation =
  | { ok: true; config: BudgetConfig }
  | { ok: false; message: string };

export function validateBudgetConfig(
  input: BudgetConfigInput,
): BudgetConfigValidation {
  const limit = input.limitCny;
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
    return { ok: false, message: '预算上限必须是大于 0 的数字。' };
  }
  if (limit > MAX_BUDGET_LIMIT_CNY) {
    return {
      ok: false,
      message: `预算上限不能超过 ${MAX_BUDGET_LIMIT_CNY} 元。`,
    };
  }
  const limitMicroCny = Math.round(limit * 1_000_000);
  if (limitMicroCny <= 0) {
    return { ok: false, message: '预算上限必须是大于 0 的数字。' };
  }

  const thresholds = input.thresholds;
  const valid =
    thresholds.length === 3 &&
    thresholds.every(
      (value) => Number.isInteger(value) && value >= 1 && value <= 99,
    ) &&
    thresholds[0]! < thresholds[1]! &&
    thresholds[1]! < thresholds[2]!;
  if (!valid) {
    return {
      ok: false,
      message: '预警阈值需为 1–99 的整数，且从小到大递增，不能重复。',
    };
  }

  return {
    ok: true,
    config: {
      limitMicroCny,
      thresholds: [thresholds[0]!, thresholds[1]!, thresholds[2]!],
      hardStopEnabled: input.hardStopEnabled === true,
    },
  };
}

/** 解析存储值；无效或损坏时回落到默认配置（默认值本身即为 20 元硬停）。 */
export function parseBudgetConfig(raw: string | null): BudgetConfig {
  if (raw === null || raw.trim().length === 0) {
    return DEFAULT_BUDGET_CONFIG;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<BudgetConfig>;
    const limit = parsed.limitMicroCny;
    const thresholds = parsed.thresholds;
    if (
      typeof limit !== 'number' ||
      !Number.isInteger(limit) ||
      limit <= 0 ||
      !Array.isArray(thresholds) ||
      thresholds.length !== 3
    ) {
      return DEFAULT_BUDGET_CONFIG;
    }
    const checked = validateBudgetConfig({
      limitCny: limit / 1_000_000,
      thresholds,
      hardStopEnabled: parsed.hardStopEnabled !== false,
    });
    return checked.ok ? checked.config : DEFAULT_BUDGET_CONFIG;
  } catch {
    return DEFAULT_BUDGET_CONFIG;
  }
}

export async function readBudgetConfig(db: SqlDb): Promise<BudgetConfig> {
  const row = await db.getFirstAsync<{ setting_value: string }>(
    'SELECT setting_value FROM app_settings WHERE setting_key = ?',
    [BUDGET_CONFIG_KEY],
  );
  return parseBudgetConfig(row?.setting_value ?? null);
}

/**
 * 保存配置：同一事务内同步 budget_periods 上限（数据更新，非 DDL）与 app_settings。
 * 调用方必须先通过 validateBudgetConfig。
 */
export async function saveBudgetConfig(
  db: SqlDb,
  config: BudgetConfig,
): Promise<void> {
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE budget_periods
          SET total_micro_cny = ?, updated_at = ?
        WHERE ledger = 'dev' AND period_key = 'once'`,
      [config.limitMicroCny, now],
    );
    await db.runAsync(
      `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
       VALUES (?, ?, 'json', ?)
       ON CONFLICT(setting_key) DO UPDATE
         SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`,
      [BUDGET_CONFIG_KEY, JSON.stringify(config), now],
    );
  });
}
