import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { MarkdownText } from '@/components/chat/MarkdownText';

describe('chat markdown rendering', () => {
  it('renders headings, emphasis, and fenced code blocks', async () => {
    await render(
      <MarkdownText
        content={'## 示例\n\n这是 **重点**。\n\n```ts\nconst value = 1;\n```'}
      />,
    );

    expect(screen.getByText('示例')).toBeTruthy();
    expect(screen.getByText('重点')).toBeTruthy();
    expect(screen.getByText('ts')).toBeTruthy();
    expect(screen.getByText('const value = 1;')).toBeTruthy();
  });
});
