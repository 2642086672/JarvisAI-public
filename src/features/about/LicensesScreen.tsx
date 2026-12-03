import { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Screen } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  MISSING_LICENSE_PACKAGES,
  THIRD_PARTY_LICENSES,
  type ThirdPartyLicense,
} from '@/constants/thirdPartyLicenses';

/**
 * 第三方开源许可清单。
 *
 * 数据由构建脚本从本机 node_modules 中读取：组件名、真实版本、包自身声明的
 * 许可证和随包附带的许可证全文。没有许可证文件的包会如实标注。
 */
export function LicensesScreen() {
  const theme = useColorTheme();
  const [selected, setSelected] = useState<ThirdPartyLicense | null>(null);
  const packages = useMemo(
    () => [...THIRD_PARTY_LICENSES].sort((a, b) => a.name.localeCompare(b.name)),
    [],
  );

  return (
    <Screen scroll subtitle="本机实际安装的直接依赖及其许可证。">
      {packages.map((item) => (
        <Card
          accessibilityLabel={`查看 ${item.name} 的许可证`}
          key={`${item.name}@${item.version}`}
          onPress={() => setSelected(item)}
          style={styles.card}
        >
          <View style={styles.row}>
            <View style={styles.titleBlock}>
              <Text
                numberOfLines={1}
                style={[styles.name, { color: theme.colors.text }]}
              >
                {item.name}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.version, { color: theme.colors.textSecondary }]}
              >
                {item.version.length > 0 ? item.version : '版本未提供'}
              </Text>
            </View>
            <View
              style={[styles.badge, { backgroundColor: theme.colors.controlBg }]}
            >
              <Text style={[styles.badgeText, { color: theme.colors.accent }]}>
                {item.license}
              </Text>
            </View>
          </View>
        </Card>
      ))}

      {MISSING_LICENSE_PACKAGES.length > 0 ? (
        <Card>
          <Text style={[styles.note, { color: theme.colors.warning }]}>
            以下依赖未在 node_modules 中解析到，未列入清单：
            {MISSING_LICENSE_PACKAGES.join('、')}
          </Text>
        </Card>
      ) : null}

      <Text style={[styles.footer, { color: theme.colors.textTertiary }]}>
        共 {packages.length} 个直接依赖。许可证文本来自各依赖包随附文件；
        未随包提供文本的组件会显示说明，不编造条款。
      </Text>

      <Modal
        animationType="slide"
        onRequestClose={() => setSelected(null)}
        presentationStyle="pageSheet"
        visible={selected !== null}
      >
        <SafeAreaView
          style={[styles.modalRoot, { backgroundColor: theme.colors.bgGrouped }]}
        >
          <View style={styles.modalHeader}>
            <Button
              onPress={() => setSelected(null)}
              style={styles.close}
              title="关闭"
              variant="secondary"
            />
            <Text
              numberOfLines={1}
              style={[styles.modalTitle, { color: theme.colors.text }]}
            >
              {selected?.name ?? ''}
            </Text>
            <View style={styles.headerSpacer} />
          </View>
          {selected !== null ? (
            <ScrollView
              contentContainerStyle={styles.modalContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={[styles.meta, { color: theme.colors.textSecondary }]}>
                版本 {selected.version.length > 0 ? selected.version : '未提供'} ·
                许可证 {selected.license}
              </Text>
              {selected.homepage.length > 0 ? (
                <Text
                  selectable
                  style={[styles.meta, { color: theme.colors.accent }]}
                >
                  {selected.homepage}
                </Text>
              ) : null}
              <View
                style={[styles.codeBox, { backgroundColor: theme.colors.codeBg }]}
              >
                <Text
                  selectable
                  style={[styles.licenseText, { color: theme.colors.text }]}
                >
                  {selected.licenseText.length > 0
                    ? selected.licenseText
                    : `该依赖包（${selected.name}@${selected.version}）未随包提供许可证全文。其 package.json 声明的许可证为 ${selected.license}。请以依赖发布方仓库中的许可证为准。`}
                </Text>
              </View>
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  name: {
    ...typography.body,
    fontWeight: '600',
  },
  version: {
    ...typography.footnote,
  },
  badge: {
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  badgeText: {
    ...typography.caption,
    fontWeight: '700',
  },
  note: {
    ...typography.footnote,
  },
  footer: {
    ...typography.footnote,
    marginHorizontal: spacing.lg,
  },
  modalRoot: {
    flex: 1,
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  modalTitle: {
    ...typography.title2,
    flex: 1,
    fontWeight: '600',
    textAlign: 'center',
  },
  close: {
    minHeight: 40,
    paddingVertical: spacing.sm,
  },
  headerSpacer: {
    width: 64,
  },
  modalContent: {
    gap: spacing.md,
    padding: spacing.page,
    paddingBottom: spacing.xxxl,
  },
  meta: {
    ...typography.footnote,
  },
  codeBox: {
    borderRadius: radii.small,
    padding: spacing.md,
  },
  licenseText: {
    ...typography.footnote,
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: undefined,
    }),
  },
});
