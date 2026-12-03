import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

describe('base components', () => {
  it('renders a button and dispatches presses', async () => {
    const onPress = jest.fn();
    await render(<Button onPress={onPress} title="新建对话" />);

    await fireEvent.press(screen.getByText('新建对话'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not dispatch presses when disabled', async () => {
    const onPress = jest.fn();
    await render(<Button disabled onPress={onPress} title="发送" />);

    await fireEvent.press(screen.getByText('发送'));

    expect(onPress).not.toHaveBeenCalled();
  });

  it('renders an empty state with its action', async () => {
    const onAction = jest.fn();
    await render(
      <EmptyState
        actionLabel="查看阶段说明"
        description="P5 再接入真实数据。"
        onAction={onAction}
        title="还没有记忆"
      />,
    );

    expect(screen.getByText('还没有记忆')).toBeTruthy();
    await fireEvent.press(screen.getByText('查看阶段说明'));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});
