import type { Id } from '@/types/jarvis-contracts';
import type { SqlDb } from '@/services/database/sqlDb';
import {
  readBudgetConfig,
  saveBudgetConfig,
  type BudgetConfig,
} from './budgetSettings';

/**
 * 预算账本数据访问（dev 账本 = 全局 20 元测试预算，period 固定 'once'）。
 * 表结构为 v1 冻结的 budget_periods / budget_reservations / api_usage_logs，
 * 不新建表。
 */

export const DEV_LEDGER_PERIOD_ID = 'bp_dev_once';
/** 预留 TTL：真实请求（含网络延迟上限）不应超过该窗口。 */
export const RESERVATION_TTL_MS = 10 * 60 * 1000;

export type BudgetPeriodRow = {
  id: string;
  ledger: string;
  period_key: string;
  total_micro_cny: number;
};

export type ReservedRow = {
  id: string;
  period_id: string;
  ledger: string;
  provider_id: string | null;
  provider_name: string;
  model_id: string | null;
  model_name: string;
  api_model_id: string;
  conversation_id: string | null;
  price_id: string | null;
  time_band: string;
  price_currency: string;
  input_price_per_mtok: number;
  cache_hit_price_per_mtok: number;
  output_price_per_mtok: number;
  fx_usd_cny: number | null;
  reserved_micro_cny: number;
  input_tokens_estimated: number;
  max_output_tokens: number;
  attempt_no: number;
  created_at: number;
  expires_at: number;
};

export type UsageLogInsert = {
  id: string;
  period_id: string;
  ledger: 'dev' | 'runtime';
  request_status: 'success' | 'failed' | 'aborted' | 'interrupted';
  usage_source: 'provider' | 'estimated' | 'reserved' | 'none';
  provider_id: string | null;
  provider_name: string;
  model_id: string | null;
  model_name: string;
  api_model_id: string;
  conversation_id: string | null;
  message_id: string | null;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  original_currency: 'CNY' | 'USD';
  original_amount_micro: number;
  fx_usd_cny: number | null;
  cost_micro_cny: number;
  reserved_micro_cny: number;
  input_price_snapshot: number | null;
  cache_price_snapshot: number | null;
  output_price_snapshot: number | null;
  provider_request_id: string | null;
  latency_ms: number | null;
  note: string | null;
};

export class SqliteBudgetLedger {
  constructor(private readonly db: SqlDb) {}

  async getDevPeriod(): Promise<BudgetPeriodRow | null> {
    return this.db.getFirstAsync<BudgetPeriodRow>(
      'SELECT id, ledger, period_key, total_micro_cny FROM budget_periods WHERE id = ?',
      [DEV_LEDGER_PERIOD_ID],
    );
  }

  async readBudgetConfig(): Promise<BudgetConfig> {
    return readBudgetConfig(this.db);
  }

  async saveBudgetConfig(config: BudgetConfig): Promise<void> {
    await saveBudgetConfig(this.db, config);
  }

  async ensureDevPeriod(totalMicroCny: number): Promise<BudgetPeriodRow> {
    const existing = await this.getDevPeriod();
    if (existing !== null) {
      return existing;
    }
    await this.db.runAsync(
      `INSERT INTO budget_periods
        (id, ledger, period_key, period_start_at, period_end_at,
         total_micro_cny, created_at, updated_at)
       VALUES (?, 'dev', 'once', 0, NULL, ?, ?, ?)`,
      [DEV_LEDGER_PERIOD_ID, totalMicroCny, Date.now(), Date.now()],
    );
    const created = await this.getDevPeriod();
    if (created === null) {
      throw new Error('预算周期写入失败。');
    }
    return created;
  }

  async getUsedMicroCny(): Promise<number> {
    const row = await this.db.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(cost_micro_cny), 0) AS total
       FROM api_usage_logs
       WHERE period_id = ? AND voided_at IS NULL`,
      [DEV_LEDGER_PERIOD_ID],
    );
    return Number(row?.total ?? 0);
  }

  async getReservedMicroCny(nowMs: number): Promise<number> {
    const row = await this.db.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(reserved_micro_cny), 0) AS total
       FROM budget_reservations
       WHERE period_id = ? AND expires_at > ?`,
      [DEV_LEDGER_PERIOD_ID, nowMs],
    );
    return Number(row?.total ?? 0);
  }

  async getReservation(id: Id): Promise<ReservedRow | null> {
    return this.db.getFirstAsync<ReservedRow>(
      'SELECT * FROM budget_reservations WHERE id = ?',
      [id],
    );
  }

  async insertReservation(row: ReservedRow): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO budget_reservations
        (id, period_id, ledger, provider_id, provider_name, model_id,
         model_name, api_model_id, conversation_id, price_id, time_band,
         price_currency, input_price_per_mtok, cache_hit_price_per_mtok,
         output_price_per_mtok, fx_usd_cny, reserved_micro_cny,
         input_tokens_estimated, max_output_tokens, attempt_no,
         created_at, expires_at)
       VALUES (?, ?, 'dev', ?, ?, ?, ?, ?, ?, ?, 'all_day', ?, ?, ?, ?, ?,
               ?, ?, ?, 1, ?, ?)`,
      [
        row.id,
        row.period_id,
        row.provider_id,
        row.provider_name,
        row.model_id,
        row.model_name,
        row.api_model_id,
        row.conversation_id,
        row.price_id,
        row.price_currency,
        row.input_price_per_mtok,
        row.cache_hit_price_per_mtok,
        row.output_price_per_mtok,
        row.fx_usd_cny,
        row.reserved_micro_cny,
        row.input_tokens_estimated,
        row.max_output_tokens,
        row.created_at,
        row.expires_at,
      ],
    );
  }

  async listExpiredReservations(nowMs: number): Promise<ReservedRow[]> {
    return this.db.getAllAsync<ReservedRow>(
      'SELECT * FROM budget_reservations WHERE period_id = ? AND expires_at <= ?',
      [DEV_LEDGER_PERIOD_ID, nowMs],
    );
  }

  async deleteReservation(id: Id): Promise<void> {
    await this.db.runAsync(
      'DELETE FROM budget_reservations WHERE id = ?',
      [id],
    );
  }

  async insertUsageLog(row: UsageLogInsert): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO api_usage_logs
        (id, created_at, period_id, ledger, entry_source, request_status,
         usage_source, provider_id, provider_name, model_id, model_name,
         api_model_id, conversation_id, message_id, attempt_no,
         input_tokens, cached_input_tokens, output_tokens, reasoning_tokens,
         original_currency, original_amount_micro, fx_usd_cny, cost_micro_cny,
         reserved_micro_cny, input_price_per_mtok_snapshot,
         cache_hit_price_per_mtok_snapshot, output_price_per_mtok_snapshot,
         provider_request_id, latency_ms, note)
       VALUES (?, ?, ?, 'dev', 'app', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1,
               ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        Date.now(),
        row.period_id,
        row.request_status,
        row.usage_source,
        row.provider_id,
        row.provider_name,
        row.model_id,
        row.model_name,
        row.api_model_id,
        row.conversation_id,
        row.message_id,
        row.input_tokens,
        row.cached_input_tokens,
        row.output_tokens,
        row.reasoning_tokens,
        row.original_currency,
        row.original_amount_micro,
        row.fx_usd_cny,
        row.cost_micro_cny,
        row.reserved_micro_cny,
        row.input_price_snapshot,
        row.cache_price_snapshot,
        row.output_price_snapshot,
        row.provider_request_id,
        row.latency_ms,
        row.note,
      ],
    );
  }
}
