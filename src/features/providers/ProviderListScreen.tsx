import { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import {
  Banner,
  Button,
  GroupedSection,
  LoadingState,
  ProgressBar,
  Row,
  Screen,
} from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { formatMicroCny } from '@/services/budget/budgetGuard';
import { serviceTypeLabel } from '@/services/providers/providerCatalog';
import { syncModelsWithDesktop } from '@/services/providers/modelSyncService';
import { useProviderStore } from '@/stores/providerStore';

function budgetTone(level: string): 'info' | 'warning' | 'danger' {
  if (level === 'exhausted' || level === 'warn90') {
    return 'danger';
  }
  if (level === 'warn80' || level === 'warn50') {
    return 'warning';
  }
  return 'info';
}

function budgetLevelText(level: string): string {
  switch (level) {
    case 'exhausted':
      return '开发预算已用尽，硬停开启时真实请求全部拒绝。';
    case 'warn90':
      return '已用 ≥90%，仅剩确认后请求。';
    case 'warn80':
      return '已用 ≥80%，请谨慎发起测试。';
    case 'warn50':
      return '已用 ≥50%，可继续受控测试。';
    default:
      return '预算充足。';
  }
}

export function ProviderListScreen() {
  const theme = useColorTheme();
  const providers = useProviderStore((state) => state.providers);
  const modelsByProvider = useProviderStore(
    (state) => state.modelsByProvider,
  );
  const defaultProviderId = useProviderStore((state) => state.defaultProviderId);
  const budget = useProviderStore((state) => state.budget);
  const isLoaded = useProviderStore((state) => state.isLoaded);
  const isLoading = useProviderStore((state) => state.isLoading);
  const error = useProviderStore((state) => state.error);
  const hydrate = useProviderStore((state) => state.hydrate);
  const setProviderEnabled = useProviderStore((state) => state.setProviderEnabled);
  const [syncingDesktop, setSyncingDesktop] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const handleSyncWithDesktop = async () => {
    setSyncingDesktop(true);
    setSyncNotice(null);
    const result = await syncModelsWithDesktop({ force: true });
    setSyncingDesktop(false);
    if (result.skipped && result.reason === 'not_paired') {
      setSyncNotice('当前未配对电脑端，请先在设置中配对后同步。');
    } else if (result.offline) {
      setSyncNotice('电脑端暂不可达，连接恢复后会自动同步。');
    } else if (result.ok) {
      setSyncNotice(`已与电脑端同步（${result.providerCount ?? 0} 个服务商 · ${result.modelCount ?? 0} 个模型）。`);
    } else {
      setSyncNotice('同步失败，请稍后重试。');
    }
  };

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const usedRatio =
    budget === null || budget.totalMicroCny === 0
      ? 0
      : (budget.usedMicroCny + budget.reservedMicroCny) / budget.totalMicroCny;

  return (
    <>
      <Stack.Screen options={{ title: 'Provider 管理' }} />
      <Screen title="Provider 管理" subtitle="多厂商官方 API 配置与连接测试。">
        {error !== null ? (
          <Banner
            onAction={() => void hydrate()}
            actionLabel="重试"
            message={error}
            title="本地数据库"
            variant="danger"
          />
        ) : null}

        {budget !== null ? (
          <Banner
            message={`${budgetLevelText(budget.level)} 已用 ${formatMicroCny(
              budget.usedMicroCny,
            )}（含在途预留 ${formatMicroCny(budget.reservedMicroCny)}），剩余 ${formatMicroCny(
              budget.remainingMicroCny,
            )} / 总预算 ${formatMicroCny(budget.totalMicroCny)}。所有 Provider 共用该预算，无法通过切换 Provider 绕过。`}
            title="开发预算"
            variant={budgetTone(budget.level)}
          />
        ) : null}

        {budget !== null ? (
          <View style={styles.budgetCard}>
            <ProgressBar
              label={`预算水位 ${Math.round(usedRatio * 100)}%（50% / 80% / 90% 预警，100% 硬停止）`}
              tone={
                usedRatio >= 0.9
                  ? 'danger'
                  : usedRatio >= 0.8
                    ? 'warning'
                    : 'accent'
              }
              value={usedRatio}
            />
          </View>
        ) : null}

        {!isLoaded && isLoading ? <LoadingState label="正在加载本地 Provider…" /> : null}

        {providers.length === 0 && isLoaded ? (
          <GroupedSection
            footer="点击服务商进入编辑页；API Key 保存在 iOS Keychain（SecureStore），本页不显示也不导出完整密钥。"
            title="服务商"
          >
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                还没有配置任何服务商。点击下方“添加服务商”，手动添加自定义 Provider。
              </Text>
            </View>
            <Row
              onPress={() => router.push('/providers/new')}
              title="添加服务商"
              value="＋"
            />
          </GroupedSection>
        ) : null}

        {(['subscription', 'pay_as_you_go', 'custom'] as const).map(
          (groupType) => {
            const groupProviders = providers.filter(
              (provider) => provider.serviceType === groupType,
            );
            if (groupProviders.length === 0) {
              return null;
            }
            return (
              <GroupedSection
                footer={
                  groupType === 'subscription'
                    ? '订阅服务按订阅计费；Token 用量仅作参考，不写入按量费用账本。'
                    : groupType === 'pay_as_you_go'
                      ? '按量付费共用开发预算与 Token 流水。'
                      : undefined
                }
                key={groupType}
                title={`${serviceTypeLabel(groupType)}（${groupProviders.length}）`}
              >
                {groupProviders.map((provider) => {
                  const modelCount =
                    modelsByProvider[provider.id]?.length ?? 0;
                  const suffix = [
                    `${modelCount} 个模型`,
                    defaultProviderId === provider.id ? '默认' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <Row
                      key={provider.id}
                      onPress={() => router.push(`/providers/${provider.id}`)}
                      right={
                        <View style={styles.rowRight}>
                          <Text
                            ellipsizeMode="tail"
                            maxFontSizeMultiplier={1.6}
                            numberOfLines={1}
                            style={[
                              styles.rowSuffix,
                              { color: theme.colors.textSecondary },
                            ]}
                          >
                            {suffix}
                          </Text>
                          <Switch
                            accessibilityLabel={`启用 ${provider.name}`}
                            onValueChange={(value) => {
                              void setProviderEnabled(provider.id, value);
                            }}
                            value={provider.enabled}
                          />
                        </View>
                      }
                      title={`${defaultProviderId === provider.id ? '★ ' : ''}${provider.name}${
                        provider.enabled ? '' : '（已停用）'
                      }`}
                    />
                  );
                })}
              </GroupedSection>
            );
          },
        )}

        <GroupedSection
          footer="连接测试每次只发起一个极短真实请求（最大输出 512 token），先预留预算，不自动重试。"
          title="连接测试"
        >
          <View style={styles.testHint}>
            <Text
              maxFontSizeMultiplier={1.6}
              style={[styles.testHintText, { color: theme.colors.textSecondary }]}
            >
              连接测试会调用厂商官方 API 并计入开发预算；供应商未返回 usage
              时按估算入账并单独标记，不会伪装成官方数据。
            </Text>
          </View>
        </GroupedSection>

        <View style={styles.addButton}>
          <Button
            onPress={() => router.push('/providers/new')}
            title="添加服务商"
            variant="secondary"
          />
          <View style={{ height: spacing.sm }} />
          <Button
            disabled={syncingDesktop}
            onPress={() => void handleSyncWithDesktop()}
            title={syncingDesktop ? '同步中…' : '立即同步'}
            variant="secondary"
          />
          {syncNotice !== null ? (
            <Text
              style={[
                styles.testHintText,
                { color: theme.colors.textSecondary, marginTop: spacing.xs },
              ]}
            >
              {syncNotice}
            </Text>
          ) : null}
        </View>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  rowRight: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: spacing.sm,
    minWidth: 0,
  },
  rowSuffix: {
    ...typography.subheadline,
    flexShrink: 1,
    minWidth: 0,
    textAlign: 'right',
  },
  budgetCard: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  empty: {
    padding: spacing.lg,
  },
  emptyText: {
    ...typography.body,
  },
  testHint: {
    padding: spacing.lg,
  },
  testHintText: {
    ...typography.footnote,
  },
  addButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
