import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  PROVIDER_CATALOG,
  serviceTypeLabel,
  type ProviderCatalogEntry,
} from '@/services/providers/providerCatalog';
import { fuzzySearch } from '@/utils/fuzzySearch';

/**
 * 厂商选择下拉（T1.7，P2）。
 * - 按订阅服务 / 按量付费 / 自定义分组；
 * - 中文、英文、品牌别名、模型系列统一模糊搜索；
 * - 选择后由调用方自动填充 Provider 配置。
 */

interface VendorPickerModalProps {
  visible: boolean;
  currentKey: string | null;
  onClose: () => void;
  onSelect: (entry: ProviderCatalogEntry) => void;
}

const GROUP_ORDER: Array<{
  serviceType: ProviderCatalogEntry['serviceType'];
  title: string;
}> = [
  { serviceType: 'subscription', title: '订阅服务' },
  { serviceType: 'pay_as_you_go', title: '按量付费' },
  { serviceType: 'custom', title: '自定义' },
];

function searchableFields(entry: ProviderCatalogEntry): string[] {
  return [
    entry.displayName,
    entry.vendorLabel,
    entry.key,
    ...entry.aliases,
    ...entry.models.flatMap((model) => [
      model.displayName,
      model.modelId,
      ...model.aliases,
    ]),
  ];
}

export function VendorPickerModal({
  visible,
  currentKey,
  onClose,
  onSelect,
}: VendorPickerModalProps) {
  const theme = useColorTheme();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    if (query.trim().length === 0) {
      return [...PROVIDER_CATALOG];
    }
    return fuzzySearch(PROVIDER_CATALOG, query, searchableFields).map(
      (result) => result.item,
    );
  }, [query]);

  const grouped = useMemo(
    () =>
      GROUP_ORDER.map((group) => ({
        ...group,
        entries: filtered.filter(
          (entry) => entry.serviceType === group.serviceType,
        ),
      })).filter((group) => group.entries.length > 0),
    [filtered],
  );

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <View style={[styles.sheet, { backgroundColor: theme.colors.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.colors.text }]}>选择厂商</Text>
          <Pressable accessibilityLabel="关闭厂商选择" onPress={onClose} style={styles.close}>
            <Text style={{ color: theme.colors.accent }}>完成</Text>
          </Pressable>
        </View>

        <TextInput
          accessibilityLabel="搜索厂商"
          autoCorrect={false}
          onChangeText={setQuery}
          placeholder="搜索厂商（小米 / xiaomi / mimo）"
          placeholderTextColor={theme.colors.textTertiary}
          style={[
            styles.search,
            { color: theme.colors.text, backgroundColor: theme.colors.controlBg },
          ]}
          value={query}
        />

        <FlatList
          data={grouped}
          keyExtractor={(group) => group.serviceType}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={[styles.empty, { color: theme.colors.textSecondary }]}>
              没有匹配的厂商，可使用“自定义 OpenAI-compatible”。
            </Text>
          }
          renderItem={({ item: group }) => (
            <View>
              <Text style={[styles.groupTitle, { color: theme.colors.textSecondary }]}>
                {group.title}
              </Text>
              {group.entries.map((entry) => {
                const selected = entry.key === currentKey;
                return (
                  <Pressable
                    accessibilityLabel={`选择厂商 ${entry.displayName}`}
                    key={entry.key}
                    onPress={() => {
                      onSelect(entry);
                      setQuery('');
                      onClose();
                    }}
                    style={({ pressed }) => [
                      styles.row,
                      { borderBottomColor: theme.colors.separator },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.rowMain}>
                      <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.colors.text }]}>
                        {selected ? '✓ ' : ''}{entry.displayName}
                      </Text>
                      <Text numberOfLines={1} style={[styles.rowDetail, { color: theme.colors.textSecondary }]}>
                        {entry.vendorLabel} · {serviceTypeLabel(entry.serviceType)}
                        {entry.verification === 'unverified' ? ' · 未验证' : ''}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[styles.rowDetail, { color: theme.colors.textTertiary }]}
                    >
                      {entry.models.length > 0 ? `${entry.models.length} 个模型` : '需手动配置'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          style={styles.list}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: spacing.page,
  },
  title: {
    ...typography.title2,
    fontWeight: '700',
  },
  close: {
    padding: spacing.xs,
    position: 'absolute',
    right: spacing.page,
  },
  search: {
    ...typography.body,
    borderRadius: 12,
    marginHorizontal: spacing.page,
    marginBottom: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  list: {
    flex: 1,
  },
  groupTitle: {
    ...typography.footnote,
    fontWeight: '600',
    paddingBottom: spacing.xs,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.md,
    textTransform: 'uppercase',
  },
  row: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 60,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  rowMain: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  rowTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  rowDetail: {
    ...typography.footnote,
  },
  empty: {
    ...typography.body,
    padding: spacing.xl,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.55,
  },
});
