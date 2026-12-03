// MCE-01B migration: 会话与 MCE 项目的可选绑定。
//
// project_id / project_name 均为 NULL = 通用模式（未绑定任何项目）。
// 纯增量、严格幂等：SQLite 不支持 `ADD COLUMN IF NOT EXISTS`，执行前先用
// PRAGMA table_info 逐列确认，只补缺失的那一列，最后写 user_version = 7。
// 因此 v006 旧库、以及“版本号落后但列已存在”的半成品库都能安全收敛。

/** 本次迁移新增的列，顺序与 V007_CONVERSATION_PROJECT_SQL 保持一致。 */
export const V007_CONVERSATION_PROJECT_COLUMNS = [
  'project_id',
  'project_name',
] as const;

/**
 * 与 v001-v006 同构的完整 SQL 文本，供审计与测试断言。
 * 运行时由 migrate.ts 的 applyConversationProjectStep 逐列执行，避免
 * 在“只有部分列存在”的中间态下重复 ALTER 报错。
 */
export const V007_CONVERSATION_PROJECT_SQL = String.raw`
ALTER TABLE conversations
  ADD COLUMN project_id TEXT NULL;

ALTER TABLE conversations
  ADD COLUMN project_name TEXT NULL;

PRAGMA user_version = 7;
`;

/** 单列表新增语句；按缺失列拼出，不重复执行已存在的列。 */
export function v007AddColumnSql(column: string): string {
  return `ALTER TABLE conversations ADD COLUMN ${column} TEXT NULL;`;
}
