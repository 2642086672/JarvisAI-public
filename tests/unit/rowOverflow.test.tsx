import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react-native';
import { Row } from '@/components/ui';

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

const LONG_NAME =
  'a-very-long-model-identifier-that-would-otherwise-wrap-char-by-char-in-a-row';
const LONG_VALUE = 'DeepSeek 官方 · 按量付费 · 未配置价格 · 128K 上下文';

afterEach(() => {
  cleanup();
});

describe('Row 长文本布局（T1.8 P0）', () => {
  it('标题与值默认单行 + 尾部省略，并允许真正收缩（minWidth 0）', async () => {
    const view = await render(
      <Row title={LONG_NAME} value={LONG_VALUE} onPress={() => undefined} />,
    );
    const title = view.getByText(LONG_NAME);
    const value = view.getByText(LONG_VALUE);

    expect(title.props.numberOfLines).toBe(1);
    expect(title.props.ellipsizeMode).toBe('tail');
    expect(value.props.numberOfLines).toBe(1);
    expect(value.props.ellipsizeMode).toBe('tail');

    const titleStyle = Array.isArray(title.props.style)
      ? Object.assign({}, ...title.props.style.filter(Boolean))
      : title.props.style;
    const valueStyle = Array.isArray(value.props.style)
      ? Object.assign({}, ...value.props.style.filter(Boolean))
      : value.props.style;
    expect(titleStyle.minWidth).toBe(0);
    expect(titleStyle.flexShrink).toBe(1);
    expect(valueStyle.minWidth).toBe(0);
  });

  it('副行（API ID/价格/能力）同样单行省略，不挤压主标题', async () => {
    const view = await render(
      <Row
        onPress={() => undefined}
        subtitle={LONG_VALUE + ' · 再长一些的说明文字'}
        title={LONG_NAME}
      />,
    );
    const subtitle = view.getByText(new RegExp(LONG_VALUE));
    expect(subtitle.props.numberOfLines).toBe(1);
    expect(subtitle.props.ellipsizeMode).toBe('tail');
  });

  it('允许调用方显式允许多行（避免一刀切）', async () => {
    const view = await render(
      <Row title={LONG_NAME} titleLines={3} value={LONG_VALUE} />,
    );
    expect(view.getByText(LONG_NAME).props.numberOfLines).toBe(3);
  });
});
