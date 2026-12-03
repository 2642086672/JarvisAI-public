import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

export type BannerVariant = 'info' | 'warning' | 'danger' | 'success';

type BannerProps = {
  variant?: BannerVariant;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

const GLYPHS: Record<BannerVariant, string> = {
  info: 'i',
  warning: '!',
  danger: '×',
  success: '✓',
};

export function Banner({
  variant = 'info',
  title,
  message,
  actionLabel,
  onAction,
}: BannerProps) {
  const theme = useColorTheme();
  const accent = {
    info: theme.colors.accent,
    warning: theme.colors.warning,
    danger: theme.colors.danger,
    success: theme.colors.success,
  }[variant];

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.bgSecondary,
          borderLeftColor: accent,
        },
      ]}
    >
      <Text
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.glyph, { color: accent }]}
      >
        {GLYPHS[variant]}
      </Text>
      <View style={styles.body}>
        {title !== undefined ? (
          <Text style={[styles.title, { color: theme.colors.text }]}>
            {title}
          </Text>
        ) : null}
        <Text style={[styles.message, { color: theme.colors.textSecondary }]}>
          {message}
        </Text>
        {actionLabel !== undefined && onAction !== undefined ? (
          <Pressable
            accessibilityRole="button"
            onPress={onAction}
            style={({ pressed }) => pressed && styles.pressed}
          >
            <Text
              maxFontSizeMultiplier={1.4}
              style={[styles.action, { color: accent }]}
            >
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderLeftWidth: 3,
    borderRadius: radii.small,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
  },
  glyph: {
    ...typography.body,
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
    width: 18,
  },
  body: {
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  message: {
    ...typography.subheadline,
  },
  action: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
});
