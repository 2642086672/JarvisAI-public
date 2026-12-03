import { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { GroupedSection, Row, Button } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useJmeStore, type JmeHealthState } from '@/stores/jmeStore';

/**
 * 设置页内的 JME（长期记忆）区块（JME-6）。
 *
 * 复用现有 Settings / Persona 的 Apple 原生风格，不重做整个设置页。
 * 所有开关直接写 SQLite app_settings；Token 只写 SecureStore。
 */

const HEALTH_LABELS: Record<JmeHealthState, string> = {
  unknown: '检测中…',
  ok: '已连接',
  unreachable: '无法连接',
  unauthorized: '鉴权失败',
  missing_token: '缺少 Token',
  disabled: '已关闭',
};

export function JmeSettingsSection() {
  const theme = useColorTheme();
  const settings = useJmeStore((state) => state.settings);
  const health = useJmeStore((state) => state.health);
  const hydrate = useJmeStore((state) => state.hydrate);
  const updateSettings = useJmeStore((state) => state.updateSettings);
  const saveToken = useJmeStore((state) => state.saveToken);
  const clearToken = useJmeStore((state) => state.clearToken);
  const refreshHealth = useJmeStore((state) => state.refreshHealth);
  const [tokenDraft, setTokenDraft] = useState('');

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  return (
    <GroupedSection
      footer="JME 是本机独立记忆服务。Token 只写入 iOS Keychain（SecureStore），不写入 SQLite、日志或导出文件。记忆检索只发送当前消息与少量命中片段，不会把完整记忆库发送给 AI Provider。"
      title="长期记忆 · JME"
    >
      <Row
        onPress={() => void refreshHealth()}
        title="连接状态"
        value={HEALTH_LABELS[health]}
      />
      <View style={styles.field}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
          服务地址
        </Text>
        <TextInput
          accessibilityLabel="JME 服务地址"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={(value) => void updateSettings({ baseUrl: value.trim() })}
          placeholder="http://127.0.0.1:8777"
          placeholderTextColor={theme.colors.textTertiary}
          style={[
            styles.input,
            { color: theme.colors.text, backgroundColor: theme.colors.controlBg },
          ]}
          value={settings.baseUrl}
        />
        <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
          iPhone 与 Windows 的 localhost 不同，真机通常使用局域网 IP。
        </Text>
      </View>
      <View style={styles.field}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
          API Token
        </Text>
        <TextInput
          accessibilityLabel="JME API Token"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setTokenDraft}
          placeholder="粘贴 JME Token"
          placeholderTextColor={theme.colors.textTertiary}
          secureTextEntry
          style={[
            styles.input,
            { color: theme.colors.text, backgroundColor: theme.colors.controlBg },
          ]}
          value={tokenDraft}
        />
        <View style={styles.tokenActions}>
          <Button
            onPress={() => {
              void saveToken(tokenDraft).then(() => setTokenDraft(''));
            }}
            style={styles.tokenButton}
            title="保存 Token"
          />
          <Button
            onPress={() => {
              setTokenDraft('');
              void clearToken();
            }}
            style={styles.tokenButton}
            title="清除 Token"
          />
        </View>
      </View>
      <Row
        right={
          <Switch
            accessibilityLabel="启用 JME"
            onValueChange={(value) => void updateSettings({ enabled: value })}
            value={settings.enabled}
          />
        }
        title="启用 JME"
      />
      <Row
        right={
          <Switch
            accessibilityLabel="聊天前检索记忆"
            onValueChange={(value) =>
              void updateSettings({ memorySearchEnabled: value })
            }
            value={settings.enabled && settings.memorySearchEnabled}
          />
        }
        title="聊天前检索记忆"
      />
      <Row
        right={
          <Switch
            accessibilityLabel="显示本次使用的记忆"
            onValueChange={(value) =>
              void updateSettings({ showMemorySources: value })
            }
            value={settings.enabled && settings.showMemorySources}
          />
        }
        title="显示本次使用的记忆"
      />
      <Row
        right={
          <Switch
            accessibilityLabel="聊天后自动提取"
            onValueChange={(value) =>
              void updateSettings({ autoExtractionEnabled: value })
            }
            value={settings.enabled && settings.autoExtractionEnabled}
          />
        }
        title="聊天后自动提取"
      />
      <Row
        right={
          <Switch
            accessibilityLabel="用本地模型整理记忆汇总"
            onValueChange={(value) =>
              void updateSettings({ overviewAiEnabled: value })
            }
            value={settings.enabled && settings.overviewAiEnabled}
          />
        }
        title="用本地模型整理记忆汇总"
      />
      <Row
        onPress={() => router.push('/jme')}
        title="候选审批"
        value="查看"
      />
      <Row
        onPress={() => router.push('/jme')}
        title="记忆管理"
        value="查看"
      />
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
  tokenActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  tokenButton: {
    minHeight: 40,
    paddingVertical: spacing.sm,
  },
});
