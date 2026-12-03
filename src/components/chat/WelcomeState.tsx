import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { WELCOME_SUGGESTIONS } from '@/constants/welcome';
import { GradientCard, IconBadge, ProgressBar } from '@/components/ui';
import type { IconTone } from '@/components/ui';
import type { SymbolName } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * 空会话欢迎态。
 *
 * 只展示真实数据：JMR 待审条数、开发预算进度、当前绑定项目。
 * 拿不到的指标显示「—」，绝不填假数、假提醒或虚构称呼。
 */
export type WelcomeStateProps = {
  onSuggestion: (suggestion: string) => void;
  /** JMR 待审条数；null = 尚未读取到真实数据。 */
  jmrPending: number | null;
  /** 开发预算已用比例（0-1）；null = 未配置或尚未读取。 */
  budgetRatio: number | null;
  /** 开发预算展示文案，例如「¥0.00 / ¥20.00」；null = 未配置。 */
  budgetLabel: string | null;
  /** 当前绑定项目名；null = 通用模式。 */
  projectName: string | null;
};

/** 按设备本地时间给出问候语，不写死人名或虚构称呼。 */
export function greetingByLocalTime(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) {
    return '上午好';
  }
  if (hour >= 12 && hour < 18) {
    return '下午好';
  }
  return '晚上好';
}

export function WelcomeState({
  onSuggestion,
  jmrPending,
  budgetRatio,
  budgetLabel,
  projectName,
}: WelcomeStateProps) {
  const theme = useColorTheme();

  return (
    <View style={styles.container}>
      <View style={styles.hero}>
        <GradientCard
          padding={spacing.lg}
          style={styles.logoBadge}
          testID="welcome-logo"
        >
          <SymbolView
            fallback={
              <Text style={[styles.fallbackIcon, { color: theme.colors.brandText }]}>
                ✦
              </Text>
            }
            name="sparkles"
            size={30}
            tintColor={theme.colors.brandText}
          />
        </GradientCard>
        <Text style={[styles.title, { color: theme.colors.text }]}>
          {`${greetingByLocalTime()}，我是 Jarvis。`}
        </Text>
        <Text
          style={[styles.description, { color: theme.colors.textSecondary }]}
        >
          有什么事情需要我协助处理？
        </Text>
      </View>

      <View style={styles.suggestions}>
        <Text
          style={[styles.suggestionTitle, { color: theme.colors.textSecondary }]}
        >
          可以试试
        </Text>
        {WELCOME_SUGGESTIONS.map((suggestion) => (
          <Pressable
            accessibilityRole="button"
            key={suggestion}
            onPress={() => onSuggestion(suggestion)}
            style={({ pressed }) => [
              styles.suggestion,
              { backgroundColor: theme.colors.bgElevated },
              pressed && styles.pressed,
            ]}
          >
            <Text
              style={[styles.suggestionText, { color: theme.colors.text }]}
            >
              {suggestion}
            </Text>
            <Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.suggestionChevron,
                { color: theme.colors.textTertiary },
              ]}
            >
              ›
            </Text>
          </Pressable>
        ))}
      </View>

      <View
        style={[
          styles.statusCard,
          { backgroundColor: theme.colors.bgElevated },
        ]}
        testID="welcome-status-card"
      >
        <Text style={[styles.statusTitle, { color: theme.colors.text }]}>
          当前状态
        </Text>
        <StatusRow
          icon="tray.2.fill"
          label="JMR 待审"
          tone="blue"
          value={jmrPending === null ? '—' : `${jmrPending} 条`}
        />
        <StatusRow
          icon="chart.pie.fill"
          label="开发预算"
          tone="purple"
          value={budgetLabel ?? '—'}
        />
        {budgetRatio !== null ? (
          <ProgressBar
            label={`已用 ${Math.round(budgetRatio * 100)}%`}
            tone="brand"
            value={budgetRatio}
          />
        ) : null}
        <StatusRow
          icon="folder.fill"
          label="当前项目"
          tone="teal"
          value={projectName ?? '通用模式'}
        />
      </View>
    </View>
  );
}

function StatusRow({
  icon,
  label,
  tone,
  value,
}: {
  icon: SymbolName;
  label: string;
  tone: IconTone;
  value: string;
}) {
  const theme = useColorTheme();
  return (
    <View style={styles.statusRow}>
      <IconBadge icon={icon} size={28} tone={tone} />
      <Text
        style={[styles.statusLabel, { color: theme.colors.textSecondary }]}
      >
        {label}
      </Text>
      <Text
        numberOfLines={1}
        style={[styles.statusValue, { color: theme.colors.text }]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    gap: spacing.xxl,
    justifyContent: 'center',
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.xl,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  logoBadge: {
    alignItems: 'center',
    borderRadius: 32,
    height: 64,
    justifyContent: 'center',
    marginBottom: spacing.xs,
    width: 64,
  },
  fallbackIcon: {
    fontSize: 26,
    lineHeight: 32,
  },
  title: {
    ...typography.title1,
    fontWeight: '700',
    textAlign: 'center',
  },
  description: {
    ...typography.body,
    textAlign: 'center',
  },
  suggestions: {
    gap: spacing.sm,
  },
  suggestionTitle: {
    ...typography.footnote,
    marginLeft: spacing.xs,
  },
  suggestion: {
    alignItems: 'center',
    borderRadius: 16,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  suggestionText: {
    ...typography.body,
    flex: 1,
  },
  suggestionChevron: {
    ...typography.title2,
    fontWeight: '300',
  },
  statusCard: {
    borderRadius: 18,
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  statusTitle: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  statusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
  },
  statusLabel: {
    ...typography.subheadline,
    flexShrink: 1,
  },
  statusValue: {
    ...typography.subheadline,
    fontWeight: '600',
    marginLeft: 'auto',
    maxWidth: '58%',
    textAlign: 'right',
  },
  pressed: {
    opacity: 0.7,
  },
});
