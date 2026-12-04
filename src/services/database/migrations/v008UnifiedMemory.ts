// V2-UNIFIED 模块 A migration: 本机离线记忆 + 待同步队列。
//
// 为什么是新表而不是复用 memories：
// `memories`（v001）是**聊天提取**用途的槽位记忆（normalized_key / slot_key /
// origin 三件套，content 上限 500 字符），语义与 JME 的 memory_records 不同。
// 把 JME 记录塞进去会同时破坏两套约束，且无法回传原 id。所以这里建一张与
// JME 对齐的独立表，`id` 就是 JME 的 id —— 这是跨端去重与幂等同步的唯一依据。
//
// 两处刻意的取舍：
// - `deleted` 是 0/1 软删除标记而不是真删行：离线期间的删除也要能同步给电脑端，
//   硬删会让同步队列失去对象；
// - `search_text` 是预先展开的分词文本（CJK 单字 + 相邻双字 + ASCII 单词），
//   与电脑端 `segment_text()` 的产出逐字一致，因此两端召回可以对齐。
//
// 纯增量：只 CREATE，不改任何既有表。v007 旧库、全新库都能收敛。

export const V008_UNIFIED_MEMORY_SQL = String.raw`
CREATE TABLE IF NOT EXISTS jme_memories (
  id           TEXT PRIMARY KEY,
  content      TEXT NOT NULL CHECK (length(trim(content)) > 0),
  summary      TEXT,
  search_text  TEXT NOT NULL DEFAULT '',
  memory_type  TEXT NOT NULL DEFAULT 'SEMANTIC'
               CHECK (memory_type IN
                 ('PROFILE','SEMANTIC','EPISODIC','PROJECT','WORKING','REFLECTION')),
  importance   REAL NOT NULL DEFAULT 5.0 CHECK (importance BETWEEN 0 AND 10),
  confidence   REAL NOT NULL DEFAULT 0.5 CHECK (confidence BETWEEN 0 AND 1),
  status       TEXT NOT NULL DEFAULT 'ACTIVE'
               CHECK (status IN ('ACTIVE','ARCHIVED','FORGOTTEN','MERGED')),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted      INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0,1)),
  sync_seq     INTEGER NOT NULL DEFAULT 0 CHECK (sync_seq >= 0)
);

CREATE INDEX IF NOT EXISTS idx_jme_memories_updated
  ON jme_memories(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_jme_memories_type
  ON jme_memories(memory_type);
CREATE INDEX IF NOT EXISTS idx_jme_memories_seq
  ON jme_memories(sync_seq);

CREATE TABLE IF NOT EXISTS jme_pending_sync (
  memory_id  TEXT PRIMARY KEY,
  operation  TEXT NOT NULL DEFAULT 'upsert'
             CHECK (operation IN ('upsert','delete')),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jme_pending_sync_updated
  ON jme_pending_sync(updated_at);

PRAGMA user_version = 8;
`;

/** 迁移后必须存在的表，供 migrate.ts 的结构校验使用。 */
export const V008_REQUIRED_TABLES = ['jme_memories', 'jme_pending_sync'] as const;
