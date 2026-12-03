import { describe, expect, it } from '@jest/globals';
import { parseMarkdown } from '@/utils/markdown';

describe('markdown parser', () => {
  it('parses headings, bullet lists, and fenced code blocks', () => {
    const blocks = parseMarkdown(
      '# 标题\n\n- 第一项\n- 第二项\n\n```ts\nconst value = 1;\n```',
    );

    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'bullets',
      'code',
    ]);

    const codeBlock = blocks[2];
    expect(codeBlock?.type).toBe('code');
    if (codeBlock?.type === 'code') {
      expect(codeBlock.language).toBe('ts');
      expect(codeBlock.code).toBe('const value = 1;');
    }
  });

  it('parses inline bold and inline code segments', () => {
    const blocks = parseMarkdown('这是 **重点** 与 `code`。');
    const paragraph = blocks[0];

    expect(paragraph?.type).toBe('paragraph');
    if (paragraph?.type === 'paragraph') {
      expect(paragraph.inline.map((segment) => segment.type)).toContain('bold');
      expect(paragraph.inline.map((segment) => segment.type)).toContain('code');
    }
  });

  it('parses ordered lists and quotes', () => {
    const blocks = parseMarkdown('1. 第一步\n2. 第二步\n\n> 引用内容');

    expect(blocks[0]?.type).toBe('ordered');
    expect(blocks[1]?.type).toBe('quote');
  });
});
