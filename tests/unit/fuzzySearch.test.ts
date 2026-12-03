import { describe, expect, it } from '@jest/globals';
import { fuzzySearch, normalizeSearchText } from '@/utils/fuzzySearch';

interface Item {
  name: string;
  fields: string[];
}

function search(query: string): Item[] {
  const items: Item[] = [
    { name: 'xiaomi-mimo', fields: ['小米 MiMo', 'xiaomi', '小米', 'mimo', 'mimo-v2-flash'] },
    { name: 'deepseek', fields: ['DeepSeek 官方', '深度求索', 'deepseek-chat'] },
    { name: 'openai', fields: ['OpenAI 官方', 'gpt-4o'] },
  ];
  return fuzzySearch(items, query, (item) => item.fields).map(
    (result) => result.item,
  );
}

describe('统一模糊搜索', () => {
  it('归一化大小写、全角与分隔符', () => {
    expect(normalizeSearchText('  XiaoMi　ＭｉＭｏ  ')).toBe('xiaomi mimo');
    expect(normalizeSearchText('deepseek-chat_v2.5')).toBe('deepseek chat v2 5');
  });

  it('中文、英文、别名、系列名都能命中小米 MiMo', () => {
    for (const query of ['小米', 'xiaomi', 'mimo', 'MiMo', '小米 mimo', 'xiaomi mimo']) {
      const results = search(query);
      expect(results[0]?.name).toBe('xiaomi-mimo');
    }
  });

  it('多关键词组合必须全部命中且顺序无关', () => {
    expect(search('mimo 小米')[0]?.name).toBe('xiaomi-mimo');
    expect(search('小米 xiaomi mimo')[0]?.name).toBe('xiaomi-mimo');
    expect(search('deepseek 深度求索')[0]?.name).toBe('deepseek');
    // 关键词跨越不同条目时不应命中任何结果
    expect(search('小米 openai')).toHaveLength(0);
  });

  it('支持子序列近似匹配（允许少量字符跳跃）', () => {
    expect(search('dpsk')[0]?.name).toBe('deepseek');
    // 单个词在单个字段内做有序子序列匹配（不做跨字段拼接）。
    expect(search('mimo')[0]?.name).toBe('xiaomi-mimo');
    expect(search('ds')[0]?.name).toBe('deepseek');
  });

  it('空查询返回全部条目，结果按得分稳定排序', () => {
    expect(search('')).toHaveLength(3);
    const exact = search('openai');
    expect(exact[0]?.name).toBe('openai');
  });
});
