import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useChatStore } from '@/stores/chatStore';
import { useSettingsStore } from '@/stores/settingsStore';

export default function RootLayout() {
  const theme = useColorTheme();
  const hydrate = useChatStore((state) => state.hydrate);
  const hydrateSettings = useSettingsStore((state) => state.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // iOS-REMEDIATION-01 / T03：启动时恢复用户最后一次选择的主题。
  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  return (
    <SafeAreaProvider>
      <StatusBar style={theme.colorScheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.colors.bg },
          headerBackTitle: '返回',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: theme.colors.bgElevated },
          headerTintColor: theme.colors.accent,
          headerTitleStyle: { color: theme.colors.text },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="conversations"
          options={{ presentation: 'modal', title: '会话' }}
        />
        <Stack.Screen name="about" options={{ title: '关于 JarvisAI' }} />
        <Stack.Screen name="licenses" options={{ title: '开源许可' }} />
        <Stack.Screen name="jailbreak" options={{ title: '破甲模式' }} />
        <Stack.Screen name="account" options={{ title: '账户与安全' }} />
        <Stack.Screen name="register" options={{ title: '注册' }} />
        <Stack.Screen name="users" options={{ title: '用户管理' }} />
        <Stack.Screen name="pair" options={{ title: '扫码配对' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
