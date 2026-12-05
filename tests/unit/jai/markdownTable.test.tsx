import { describe, expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { MarkdownText } from '@/components/chat/MarkdownText';
import { parseMarkdown } from '@/utils/markdown';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      separator: '#E5E5EA',
      codeBg: '#F2F2F7',
      text: '#111111',
      textSecondary: '#666666',
      aiBubbleText: '#111111',
    },
  }),
}));

describe('Markdown table parsing and rendering', () => {
  it('parses standard pipe tables into table blocks', () => {
    const md = [
      '统计如下：',
      '',
      '| 端 | 请求数 | 花费 |',
      '| --- | --- | --- |',
      '| 手机端 | 4 | ¥0.25 |',
      '| 电脑端 | 18 | $0.42 |',
    ].join('\n');

    const blocks = parseMarkdown(md);
    const tableBlock = blocks.find((b) => b.type === 'table');
    expect(tableBlock).toBeDefined();
    if (tableBlock?.type === 'table') {
      expect(tableBlock.headers).toHaveLength(3);
      expect(tableBlock.rows).toHaveLength(2);
      expect(tableBlock.rows[0]?.[0]?.[0]?.text).toBe('手机端');
    }
  });

  it('renders native table view inside MarkdownText', async () => {
    const md = [
      '| 工具 | 状态 |',
      '| --- | --- |',
      '| cost_summary | **完成** |',
    ].join('\n');

    const { getByTestId, getByText } = await render(<MarkdownText content={md} />);
    expect(getByTestId('markdown-table')).toBeTruthy();
    expect(getByText('工具')).toBeTruthy();
    expect(getByText('cost_summary')).toBeTruthy();
    expect(getByText('完成')).toBeTruthy();
  });
});
