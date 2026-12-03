let sequence = 0;

/**
 * T1.3 的本地运行期 ID。只用于内存状态和 React key，不写入数据库。
 * P2 接入 SQLite 时改用契约约定的 UUID。
 */
export function createId(prefix: string): string {
  sequence += 1;
  return `${prefix}_${Date.now().toString(36)}_${sequence.toString(36)}`;
}
