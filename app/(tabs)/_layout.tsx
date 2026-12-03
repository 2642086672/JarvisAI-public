import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { StyleSheet } from 'react-native';
import { useColorTheme } from '@/hooks/useColorTheme';

export default function TabsLayout() {
  const theme = useColorTheme();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.accent,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: theme.colors.textSecondary,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '500',
        },
        tabBarStyle: {
          backgroundColor: theme.colors.bgElevated,
          borderTopColor: theme.colors.separator,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: '聊天',
          tabBarIcon: ({ color, size }) => (
            <SymbolView
              name="bubble.left.and.bubble.right"
              size={size}
              tintColor={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="memory"
        options={{
          title: '记忆',
          tabBarIcon: ({ color, size }) => (
            <SymbolView name="brain" size={size} tintColor={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="budget"
        options={{
          title: '成本控制',
          tabBarIcon: ({ color, size }) => (
            <SymbolView name="yensign.circle" size={size} tintColor={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: '设置',
          tabBarIcon: ({ color, size }) => (
            <SymbolView name="gearshape" size={size} tintColor={color} />
          ),
        }}
      />
    </Tabs>
  );
}
