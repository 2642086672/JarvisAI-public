import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, GroupedSection, Row } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { usePcBridgeStore } from '@/stores/bridgeStore';
import { CONNECTION_LABEL } from './bridgeFormat';

/**
 * PC-BRIDGE-01：设置页内的「电脑工作台」区块。
 *
 * - 地址写 app_settings（pc_bridge.config）；令牌只写 SecureStore，输入框 secureTextEntry；
 * - 已保存的令牌只显示固定占位，不回显原文；
 * - 修改配置后，工具注册表需重启应用才会生效（pc_bridge_status）。
 */

export function PcBridgeSettingsSection() {
  const theme = useColorTheme();
  const config = usePcBridgeStore((state) => state.config);
  const hasToken = usePcBridgeStore((state) => state.hasToken);
  const connection = usePcBridgeStore((state) => state.connection);
  const hydrate = usePcBridgeStore((state) => state.hydrate);
  const saveConfig = usePcBridgeStore((state) => state.saveConfig);
  const saveToken = usePcBridgeStore((state) => state.saveToken);
  const clearToken = usePcBridgeStore((state) => state.clearToken);
  const testConnection = usePcBridgeStore((state) => state.testConnection);
  const [addressDraft, setAddressDraft] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    setAddressDraft(config?.baseUrl ?? '');
  }, [config?.baseUrl]);

  const report = (text: string) => setMessage(text);

  const handleSaveAddress = async () => {
    try {
      await saveConfig(addressDraft);
      report('地址已保存。重启应用后，电脑工作台工具才会生效。');
    } catch (error) {
      report(error instanceof Error ? error.message : '地址保存失败。');
    }
  };

  const handleSaveToken = async () => {
    try {
      await saveToken(tokenDraft);
      setTokenDraft('');
      report('令牌已保存到 iOS Keychain。');
    } catch (error) {
      report(error instanceof Error ? error.message : '令牌保存失败。');
    }
  };

  const handleTest = async () => {
    report('连接测试中…');
    const ok = await testConnection();
    report(ok ? '连接成功，电脑 Bridge 在线。' : usePcBridgeStore.getState().errorMessage ?? '连接失败。');
  };

  const handleClearToken = () => {
    Alert.alert('清除电脑工作台令牌？', '清除后将无法访问电脑 Bridge，需要重新填写令牌。', [
      { text: '取消', style: 'cancel' },
      {
        text: '清除',
        style: 'destructive',
        onPress: () => {
          setTokenDraft('');
          void clearToken().then(() => report('令牌已从 Keychain 清除。'));
        },
      },
    ]);
  };

  return (
    <GroupedSection
      footer="令牌只写入 iOS Keychain（SecureStore），不写入 SQLite、日志、错误信息或导出文件。地址保存在本机 app_settings。"
      title="电脑工作台"
    >
      <Row
        icon={{ name: 'desktopcomputer', tone: 'blue' }}
        onPress={() => router.push('/pc-bridge')}
        title="打开电脑工作台"
        value={CONNECTION_LABEL[connection]}
      />
      <View style={styles.field}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>地址</Text>
        <TextInput
          accessibilityLabel="电脑工作台地址"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={setAddressDraft}
          placeholder="http://192.168.1.10:8788"
          placeholderTextColor={theme.colors.textTertiary}
          style={[
            styles.input,
            { color: theme.colors.text, backgroundColor: theme.colors.controlBg },
          ]}
          value={addressDraft}
        />
        <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
          手机与电脑需在同一局域网；真机请使用电脑的局域网 IP，而不是 localhost。
        </Text>
        <View style={styles.actions}>
          <Button onPress={() => void handleSaveAddress()} style={styles.actionButton} testID="pc-bridge-save-address" title="保存地址" />
        </View>
      </View>
      <View style={styles.field}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>令牌</Text>
        <Text style={[styles.hint, { color: theme.colors.textTertiary }]} testID="pc-bridge-token-state">
          {hasToken ? '已保存 · ••••••••' : '未保存'}
        </Text>
        <TextInput
          accessibilityLabel="电脑工作台令牌"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setTokenDraft}
          placeholder="粘贴电脑端生成的令牌"
          placeholderTextColor={theme.colors.textTertiary}
          secureTextEntry
          style={[
            styles.input,
            { color: theme.colors.text, backgroundColor: theme.colors.controlBg },
          ]}
          value={tokenDraft}
        />
        <View style={styles.actions}>
          <Button onPress={() => void handleSaveToken()} style={styles.actionButton} testID="pc-bridge-save-token" title="保存令牌" />
          <Button
            onPress={handleClearToken}
            style={styles.actionButton}
            testID="pc-bridge-clear-token"
            title="清除令牌"
            variant="secondary"
          />
        </View>
      </View>
      <View style={styles.field}>
        <Button onPress={() => void handleTest()} testID="pc-bridge-test" title="连接测试" variant="secondary" />
        {message !== null ? (
          <Text style={[styles.hint, { color: theme.colors.textSecondary }]} testID="pc-bridge-message">
            {message}
          </Text>
        ) : null}
      </View>
    </GroupedSection>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  label: {
    ...typography.footnote,
    fontWeight: '600',
  },
  hint: {
    ...typography.footnote,
  },
  input: {
    ...typography.body,
    borderRadius: 10,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    minHeight: 40,
    paddingVertical: spacing.sm,
  },
});
