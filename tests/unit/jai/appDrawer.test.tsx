import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react-native';
import { AppDrawer } from '@/components/AppDrawer';
import type { Conversation } from '@/types/chat';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      bgElevated: '#FFFFFF',
      bgSecondary: '#F2F2F7',
      separator: '#E5E5EA',
      text: '#111111',
      textSecondary: '#666666',
      textTertiary: '#999999',
      accent: '#007AFF',
    },
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('AppDrawer', () => {
  const conversations: Conversation[] = [
    {
      id: 'c1',
      title: 'TypeScript 架构讨论',
      modelId: null,
      createdAt: 100,
      updatedAt: 200,
      lastMessageAt: 200,
    },
    {
      id: 'c2',
      title: '今日成本与用量',
      modelId: null,
      createdAt: 100,
      updatedAt: 300,
      lastMessageAt: 300,
    },
  ];

  it('renders nav entries, pinned/recent sections, search filtering, pin toggle, and avatar settings navigation', async () => {
    const onClose = jest.fn();
    const onNavigate = jest.fn();
    const onTogglePin = jest.fn();
    const onNewConversation = jest.fn();
    const onSelectConversation = jest.fn();

    const { getByTestId, getByText, queryByText } = await render(
      <AppDrawer
        conversations={conversations}
        currentConversationId="c2"
        onClose={onClose}
        onNavigate={onNavigate}
        onNewConversation={onNewConversation}
        onSelectConversation={onSelectConversation}
        onTogglePin={onTogglePin}
        pinnedIds={['c1']}
        userInitial="A"
        visible
      />,
    );

    expect(getByText('JarvisAI')).toBeTruthy();
    expect(getByTestId('drawer-nav-remote')).toBeTruthy();
    expect(getByTestId('drawer-nav-memory')).toBeTruthy();
    expect(getByTestId('drawer-nav-jkg')).toBeTruthy();
    expect(getByTestId('drawer-nav-budget')).toBeTruthy();
    expect(getByTestId('drawer-pinned-section')).toBeTruthy();
    expect(getByTestId('drawer-recent-section')).toBeTruthy();

    // Search filter
    await fireEvent.press(getByTestId('drawer-search-button'));
    await fireEvent.changeText(getByTestId('drawer-search-input'), '成本');
    expect(getByText('今日成本与用量')).toBeTruthy();
    expect(queryByText('TypeScript 架构讨论')).toBeNull();

    // Clear search & long press pin toggle
    await fireEvent.changeText(getByTestId('drawer-search-input'), '');
    await fireEvent(getByTestId('drawer-conv-c2'), 'longPress');
    expect(onTogglePin).toHaveBeenCalledWith('c2');

    // Avatar -> settings
    await fireEvent.press(getByTestId('drawer-avatar-settings'));
    expect(onNavigate).toHaveBeenCalledWith('settings');
    expect(onClose).toHaveBeenCalled();

    // New chat pill
    await fireEvent.press(getByTestId('drawer-new-chat'));
    expect(onNewConversation).toHaveBeenCalled();
  });
});
