import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import {
  Button,
  GradientCard,
  IconBadge,
  ProgressBar,
  SegmentedControl,
} from '@/components/ui';
import { lightTheme } from '@/constants/theme';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

beforeEach(() => {
  useSettingsStore.getState().reset();
});

afterEach(() => {
  cleanup();
});

describe('UI 底座组件（UI-POLISH-01）', () => {
  it('IconBadge 使用主题 iconTones 的柔和底色与图标色', async () => {
    await render(<IconBadge icon="person.fill" testID="badge" tone="blue" />);
    const badge = screen.getByTestId('badge');
    const style = StyleSheet.flatten(badge.props.style);

    expect(style.backgroundColor).toBe(lightTheme.colors.iconTones.blue.bg);
    expect(style.width).toBe(36);
    expect(style.height).toBe(36);
  });

  it('IconBadge 支持自定义尺寸并保持圆形', async () => {
    await render(
      <IconBadge icon="sparkles" size={32} testID="badge-sm" tone="teal" />,
    );
    const style = StyleSheet.flatten(screen.getByTestId('badge-sm').props.style);

    expect(style.width).toBe(32);
    expect(style.borderRadius).toBe(16);
    expect(style.backgroundColor).toBe(lightTheme.colors.iconTones.teal.bg);
  });

  it('GradientCard 渲染子元素并暴露 testID', async () => {
    await render(
      <GradientCard testID="hero">
        <Button title="预算" />
      </GradientCard>,
    );

    expect(screen.getByTestId('hero')).toBeTruthy();
    expect(screen.getByText('预算')).toBeTruthy();
  });

  it('Button 的 gradient 变体仍可点击并发起回调', async () => {
    const onPress = jest.fn();
    await render(
      <Button onPress={onPress} title="候选审批 / JMR 审核" variant="gradient" />,
    );

    await fireEvent.press(screen.getByText('候选审批 / JMR 审核'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('ProgressBar 支持 brand tone 并保留可访问性数值', async () => {
    await render(<ProgressBar testID="bar" tone="brand" value={0.5} />);

    const bar = screen.getByTestId('bar');
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 50 });
  });

  it('SegmentedControl underline 外观保留选中态与切换回调', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl
        appearance="underline"
        onChange={onChange}
        options={[
          { label: '全部', value: 'all' },
          { label: '知识', value: 'SEMANTIC' },
        ]}
        value="all"
      />,
    );

    expect(screen.getByText('全部').props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ color: lightTheme.colors.accent }),
      ]),
    );

    await fireEvent.press(screen.getByText('知识'));
    expect(onChange).toHaveBeenCalledWith('SEMANTIC');
  });
});